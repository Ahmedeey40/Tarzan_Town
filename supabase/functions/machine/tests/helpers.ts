import { aggregate } from "../engine/aggregate.ts";
import { DEFAULT_TRADE, TF_MS, type Candles, type EngineSettings, type TF } from "../engine/types.ts";

export function loadCsv(path: string, tf: TF = "M5"): Candles {
  const text = Deno.readTextFileSync(path);
  const c: Candles = { tf, ms: TF_MS[tf], t: [], o: [], h: [], l: [], c: [], v: [], sp: [] };
  for (const line of text.split("\n").slice(1)) {
    if (!line.trim()) continue;
    const [ts, o, h, l, cl, v, sp] = line.split(",");
    const iso = `${ts.slice(0, 4)}-${ts.slice(5, 7)}-${ts.slice(8, 10)}T${ts.slice(11, 19)}Z`;
    c.t.push(Date.parse(iso));
    c.o.push(+o); c.h.push(+h); c.l.push(+l); c.c.push(+cl); c.v.push(+v); c.sp.push(+sp * 0.001);
  }
  return c;
}

export const slice = (c: Candles, from: number, to: number): Candles => {
  let a = 0;
  while (a < c.t.length && c.t[a] < from) a++;
  let b = a;
  while (b < c.t.length && c.t[b] < to) b++;
  return { ...c, t: c.t.slice(a, b), o: c.o.slice(a, b), h: c.h.slice(a, b), l: c.l.slice(a, b), c: c.c.slice(a, b), v: c.v.slice(a, b), sp: c.sp.slice(a, b) };
};

export const prefix = (c: Candles, n: number): Candles => ({ ...c, t: c.t.slice(0, n), o: c.o.slice(0, n), h: c.h.slice(0, n), l: c.l.slice(0, n), c: c.c.slice(0, n), v: c.v.slice(0, n), sp: c.sp.slice(0, n) });

export const SETTINGS: EngineSettings = {
  trade: { ...DEFAULT_TRADE, tp1_close_pct: 100 / 3, tp2_close_pct: 100 / 3 },
  consensus: { mode: "min", min_agree: 3 },
  risk: { min_rr: 2, max_signals_per_day: 3, atr_period: 14, sl_atr_min: 0.5, sl_atr_max: 3, max_spread_points: null, late_entry_atr: 0.5, stale_data_seconds: 120 },
  news: { mode: "protection", impacts: ["high"], before_minutes: 30, after_minutes: 30 },
  sessions: { list: [
    { key: "asia", name: "Asian (Tokyo)", tz: "Asia/Tokyo", start: "09:00", end: "18:00" },
    { key: "london", name: "London", tz: "Europe/London", start: "08:00", end: "17:00" },
    { key: "newyork", name: "New York", tz: "America/New_York", start: "08:00", end: "17:00" },
  ] },
  market_hours: { tz: "America/New_York", open_day: 0, open_time: "18:00", close_day: 5, close_time: "17:00", break_start: "17:00", break_end: "18:00" },
};

export function frames(m5: Candles) {
  return { M5: m5, M15: aggregate(m5, "M15"), H1: aggregate(m5, "H1"), H4: aggregate(m5, "H4"), D1: aggregate(m5, "D1") };
}
