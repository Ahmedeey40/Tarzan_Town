// Rulebook backtest runner (local): reads candles exported from the database (epoch ms, bid OHLC, spread in USD),
// runs every configuration of a JSON file through the same engine the Edge Function uses, writes all trades.
// deno run --allow-read --allow-write tests/bt_rulebook.ts <data dir> <configs.json> <out.json>
import { newState, runSegment } from "../engine/backtest.ts";
import { maxHoldHours } from "../engine/trade.ts";
import { LADDER, TF_MS, type Candles, type EngineSettings, type Params, type TF } from "../engine/types.ts";
import { SETTINGS } from "./helpers.ts";

const [dir, configPath, outPath] = Deno.args;

function load(tf: TF): Candles {
  const c: Candles = { tf, ms: TF_MS[tf], t: [], o: [], h: [], l: [], c: [], v: [], sp: [] };
  for (const line of Deno.readTextFileSync(`${dir}/${tf}.csv`).split("\n").slice(1)) {
    if (!line.trim()) continue;
    const [t, o, h, l, cl, sp] = line.split(",").map(Number);
    c.t.push(t); c.o.push(o); c.h.push(h); c.l.push(l); c.c.push(cl); c.v.push(0); c.sp.push(sp || 0);
  }
  return c;
}

interface Config {
  id: string;
  tf: TF;
  strategies: string[];
  params?: Record<string, Params>;
  risk?: Partial<EngineSettings["risk"]>;
  trade?: Partial<EngineSettings["trade"]>;
  consensus?: EngineSettings["consensus"];
  from?: string;
  to?: string;
}

const data: Partial<Record<TF, Candles>> = {};
const get = (tf: TF) => (data[tf] ??= load(tf));
const configs: Config[] = JSON.parse(Deno.readTextFileSync(configPath));
const out: unknown[] = [];
for (const cfg of configs) {
  const settings: EngineSettings = {
    ...SETTINGS,
    risk: { ...SETTINGS.risk, ...(cfg.risk ?? {}) },
    trade: { ...SETTINGS.trade, tp1_close_pct: 33, tp2_close_pct: 33, ...(cfg.trade ?? {}) },
    consensus: cfg.consensus ?? { mode: "strict", min_agree: 3 },
  };
  const ladder = LADDER[cfg.tf];
  const started = performance.now();
  const res = runSegment({
    entry: get(cfg.tf), setup: get(ladder.setup), context: get(ladder.context),
    from: Date.parse(cfg.from ?? "2026-01-01T00:00:00Z"), to: Date.parse(cfg.to ?? "2026-10-31T00:00:00Z"),
    strategies: cfg.strategies, params: cfg.params ?? {}, settings, news: [],
    costs: { spread: null, minSpread: settings.trade.min_spread, slippage: settings.trade.slippage, commission: settings.trade.commission },
    maxHoldHours: maxHoldHours(settings.trade, cfg.tf), final: true, state: newState(),
  });
  out.push({
    id: cfg.id, tf: cfg.tf, ms: Math.round(performance.now() - started), counts: res.state.counts,
    trades: res.trades.map((t) => ({
      s: t.position.stream, d: t.position.dir, c: t.position.createdAt, f: t.position.filledAt, x: t.closedAt,
      e: +t.position.fill.toFixed(3), en: +t.position.entry.toFixed(3), sl: +t.position.sl0.toFixed(3), tp1: +t.position.tp1.toFixed(3), tp2: +t.position.tp2.toFixed(3),
      tp3: t.position.tp3 === null ? null : +t.position.tp3.toFixed(3), o: t.outcome, r: t.r, ses: t.position.session, amb: !!t.position.ambiguous,
      why: t.position.reasons.join(" · "),
    })),
  });
}
Deno.writeTextFileSync(outPath, JSON.stringify(out));
console.log(`${configs.length} configs, ${out.reduce((n, o) => n + (o as { trades: unknown[] }).trades.length, 0)} trades`);
