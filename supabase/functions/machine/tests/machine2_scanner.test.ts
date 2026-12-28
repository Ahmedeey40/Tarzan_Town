// The live Machine 2 scanner (SMC-HTF-1 SCALP, XAUUSD M5), replayed candle by candle on stored candles through a fake
// database, must send exactly the setups the backtest engine finds (same time, direction, entry, stop, target), each once.
// Uses the production XAUUSD export (PROD_DIR, default /home/claude/prod: M5/H1/H4 CSV with t,o,h,l,c,sp).
import { assert, assertEquals } from "./assert.ts";
import { newState, runSegment } from "../engine/backtest.ts";
import { maxHoldHours } from "../engine/trade.ts";
import { TF_MS, type Candles, type TF } from "../engine/types.ts";
import { MACHINE2_STREAMS, scanStream, streamSettings } from "../lib/trend_scanner.ts";
import { SETTINGS, slice } from "./helpers.ts";

const DIR = Deno.env.get("PROD_DIR") ?? "/home/claude/prod";
const exists = (() => { try { Deno.statSync(`${DIR}/M5.csv`); return true; } catch { return false; } })();

function load(tf: TF, from: number, to: number): Candles {
  const c: Candles = { tf, ms: TF_MS[tf], t: [], o: [], h: [], l: [], c: [], v: [], sp: [] };
  for (const line of Deno.readTextFileSync(`${DIR}/${tf}.csv`).split("\n").slice(1)) {
    if (!line) continue;
    const [t, o, h, l, cl, sp] = line.split(",").map(Number);
    if (t < from || t >= to) continue;
    c.t.push(t); c.o.push(o); c.h.push(h); c.l.push(l); c.c.push(cl); c.v.push(0); c.sp.push(sp || 0);
  }
  return c;
}

Deno.test({ name: "live Machine 2 scanner = backtest: XAUUSD M5 SMC-HTF-1 SCALP, one signal per setup, at the setup close", ignore: !exists, fn: async () => {
  const stream = MACHINE2_STREAMS[0];
  const start = Date.parse("2025-02-04T00:00:00Z"), end = Date.parse("2025-02-20T00:00:00Z");
  const frames: Record<string, Candles> = {
    M5: load("M5", Date.parse("2025-01-01T00:00:00Z"), end), H1: load("H1", Date.parse("2024-10-01T00:00:00Z"), end), H4: load("H4", Date.parse("2024-06-01T00:00:00Z"), end),
  };
  const clock = { now: 0 };
  const signals: Record<string, unknown>[] = [];
  const closed = (tf: string) => { const c = frames[tf]; if (!c) return 0; let n = 0; while (n < c.t.length && c.t[n] + c.ms <= clock.now) n++; return n; };
  const query = (table: string) => {
    const filters: Record<string, unknown> = {};
    let insertRow: Record<string, unknown> | null = null;
    const q = {
      select: () => q, order: () => q, limit: () => q,
      eq: (k: string, v: unknown) => { filters[k] = v; return q; },
      insert: (row: Record<string, unknown>) => { insertRow = row; return q; },
      upsert: () => Promise.resolve({ error: null }),
      maybeSingle: () => {
        const tf = String(filters.tf); const n = closed(tf);
        return Promise.resolve({ data: n ? { t: new Date(frames[tf].t[n - 1]).toISOString(), c: frames[tf].c[n - 1] } : null, error: null });
      },
      single: () => {
        if (table !== "trading_signals" || !insertRow) throw new Error("unexpected single()");
        if (signals.some((s) => s.dedupe_key === insertRow!.dedupe_key)) return Promise.resolve({ data: null, error: { code: "23505", message: "duplicate" } });
        const row = { ...insertRow, id: crypto.randomUUID() };
        signals.push(row);
        return Promise.resolve({ data: { id: row.id }, error: null });
      },
    };
    return q;
  };
  const rpc = (_name: string, p: { p_tf: TF; p_from: string; p_to: string }) => {
    const c = frames[p.p_tf];
    const part = slice(c, Date.parse(p.p_from), Math.min(Date.parse(p.p_to), clock.now - c.ms + 1));
    return Promise.resolve({ data: { t: part.t, o: part.o, h: part.h, l: part.l, c: part.c, v: part.v, sp: part.sp }, error: null });
  };
  const db = { from: query, rpc } as never;
  const admin = { ...SETTINGS, risk: { ...SETTINGS.risk, review_mode: "auto" as const } };
  let previous: Record<string, unknown> = {};
  for (const t of frames.M5.t) {
    if (t < start || t >= end) continue;
    clock.now = t + TF_MS.M5 + 60_000;
    const out = await scanStream(db, clock.now, stream, { admin, news: [], telegram: false, secret: "", previous });
    if (out.status !== "idle" && out.last_bar) previous = { last_bar: out.last_bar };
  }
  const settings = streamSettings(admin, stream);
  const run = runSegment({
    entry: frames.M5, setup: frames.H1, context: frames.H4, from: frames.M5.t[0], to: end,
    strategies: ["smc_htf"], params: stream.params!, settings, news: [],
    costs: { spread: null, minSpread: settings.trade.min_spread, slippage: settings.trade.slippage, commission: 0 },
    maxHoldHours: maxHoldHours(settings.trade, "M5"), final: true, state: newState(),
  });
  const expected = run.trades.map((t) => t.position).filter((p) => p.createdAt >= start + TF_MS.M5 && p.createdAt < end)
    .map((p) => `${new Date(p.createdAt).toISOString()}|${p.dir === 1 ? "buy" : "sell"}|${p.entry.toFixed(3)}|${p.sl0.toFixed(3)}|${p.tp1.toFixed(3)}`);
  const live = signals.map((s) => `${s.created_at}|${s.direction}|${Number(s.entry).toFixed(3)}|${Number(s.sl).toFixed(3)}|${Number(s.tp1).toFixed(3)}`);
  console.log(`M5 Machine 2: live ${live.length} signals, backtest ${expected.length} setups`, live);
  assert(expected.length > 0, "no setups in the window");
  assertEquals(live, expected);
  assert(signals.every((s) => s.tp2 === null && s.machine_key === "structure"));
} });
