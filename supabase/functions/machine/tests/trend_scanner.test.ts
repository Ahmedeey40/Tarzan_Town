// The live Machine 1 scanner, replayed minute by minute on stored candles through a fake database, must send exactly
// the setups the backtest engine finds (same time, direction, entry, stop, target), each once.
import { assert, assertEquals } from "./assert.ts";
import { aggregate } from "../engine/aggregate.ts";
import { newState, runSegment } from "../engine/backtest.ts";
import { maxHoldHours } from "../engine/trade.ts";
import { TF_MS, type Candles, type TF } from "../engine/types.ts";
import { dailyFromHourly, scanStream, streamSettings, STREAMS } from "../lib/trend_scanner.ts";
import { loadCsv, SETTINGS, slice } from "./helpers.ts";

const DATA = Deno.env.get("XAU_CSV") ?? "/home/claude/enginework/xau_2017_m5.csv";
const m5 = loadCsv(DATA);
const frames: Record<string, Candles> = { M5: m5, M30: aggregate(m5, "M30"), H1: aggregate(m5, "H1"), H4: aggregate(m5, "H4") };

/** Just enough of the Supabase client for scanStream: candles stored once closed, signal inserts. */
function fakeDb(clock: { now: number }) {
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
  return { db: { from: query, rpc } as never, signals };
}

for (const stream of STREAMS.filter((s) => s.symbol === "XAUUSD")) {
  Deno.test(`live scanner = backtest: XAUUSD ${stream.tf} ${stream.rr}R, one signal per setup, at the setup close`, async () => {
    const clock = { now: 0 };
    const { db, signals } = fakeDb(clock);
    const admin = { ...SETTINGS, risk: { ...SETTINGS.risk, review_mode: "auto" as const } };
    const start = Date.parse("2017-04-01T00:00:00Z"), end = Date.parse("2018-01-01T00:00:00Z");
    const entry = frames[stream.tf];
    let previous: Record<string, unknown> = {};
    for (const t of entry.t) {
      if (t < start || t >= end) continue;
      for (const delay of [60_000, 120_000]) { // the cron runs every minute; the candle is there 1-2 minutes after its close
        clock.now = t + entry.ms + delay;
        const out = await scanStream(db, clock.now, stream, { admin, news: [], telegram: false, secret: "", previous });
        if (out.status !== "idle" && out.last_bar) previous = { last_bar: out.last_bar };
      }
    }
    // the backtest engine on the same candles
    const settings = streamSettings(admin, stream);
    const run = runSegment({
      entry, setup: frames.H4, context: dailyFromHourly(frames.H1, Infinity), from: entry.t[0], to: end,
      strategies: ["trend_pullback"], params: { trend_pullback: { rr_scalp: stream.rr, rr_normal: stream.rr } }, settings, news: [],
      costs: { spread: null, minSpread: settings.trade.min_spread, slippage: settings.trade.slippage, commission: 0 },
      maxHoldHours: maxHoldHours(settings.trade, stream.tf), final: true, state: newState(),
    });
    const expected = run.trades.map((t) => t.position).filter((p) => p.createdAt >= start + entry.ms && p.createdAt < end)
      .map((p) => `${new Date(p.createdAt).toISOString()}|${p.dir === 1 ? "buy" : "sell"}|${p.entry.toFixed(3)}|${p.sl0.toFixed(3)}|${p.tp1.toFixed(3)}`);
    const live = signals.map((s) => `${s.created_at}|${s.direction}|${Number(s.entry).toFixed(3)}|${Number(s.sl).toFixed(3)}|${Number(s.tp1).toFixed(3)}`);
    console.log(`${stream.tf}: live ${live.length} signals, backtest ${expected.length} setups`);
    assert(expected.length > 0, "no setups in 2017");
    assertEquals(live, expected);
    assert(signals.every((s) => s.tp2 === null && s.machine_key === "trend"));
  });
}
