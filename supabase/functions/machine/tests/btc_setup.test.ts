import { evaluateDayTrade, evaluateScalp, isFreshBar, type DayInput, type Result, type ScalpInput } from "../lib/btc_rules.ts";
import { resolveBtcTradeExit } from "../lib/crypto_scanner.ts";
import { assert } from "./assert.ts";

// Buy examples: ATR 100. Day: breakout at 50000, retest to 50010, close 50060.
const day: DayInput = { h4Trend: 1, h1Trend: 1, atr: 100, bar: { o: 50020, h: 50080, l: 50010, c: 50060 }, breakout: { dir: 1, level: 50000 }, extreme: 50000, opposing: 50300 };
// Scalp: sweeps 50000, reclaims, closes strong near the level.
const scalp: ScalpInput = { m15Trend: 1, atr: 100, bar: { o: 50010, h: 50065, l: 49970, c: 50055 }, sweptLevel: 50000, opposing: 50300 };

const passed = (r: Result) => r.checks.map((c) => c.ok);
function fails(r: Result, index: number, label: string) {
  assert(r.checks.length === 7, `${label}: not seven checks`);
  assert(!passed(r)[index], `${label}: check ${index + 1} should fail (${r.checks[index].detail})`);
  assert(r.levels === null, `${label}: a trade was produced`);
}

Deno.test("day trade: complete setup, seven checks, capped at 3R", () => {
  const r = evaluateDayTrade(day);
  assert(r.checks.length === 7 && passed(r).every(Boolean), JSON.stringify(r.checks));
  assert(r.levels!.direction === "buy" && r.levels!.sl < 50060 && r.levels!.rr <= 3 && r.levels!.rr >= 1.5, JSON.stringify(r.levels));
  assert(evaluateDayTrade({ ...day, opposing: 60000 }).levels!.rr === 3, "3R cap");
});

Deno.test("day trade: each condition blocks the trade on its own", () => {
  fails(evaluateDayTrade({ ...day, h4Trend: 0 }), 0, "no H4 trend");
  fails(evaluateDayTrade({ ...day, h1Trend: -1 }), 1, "H1 against H4");
  fails(evaluateDayTrade({ ...day, breakout: undefined }), 2, "no breakout");
  fails(evaluateDayTrade({ ...day, bar: { o: 50120, h: 50180, l: 50110, c: 50160 } }), 3, "breakout without retest");
  fails(evaluateDayTrade({ ...day, bar: { o: 50070, h: 50080, l: 50010, c: 50060 } }), 4, "retest without confirmation");
  fails(evaluateDayTrade({ ...day, extreme: 49700 }), 5, "stop too wide");
  fails(evaluateDayTrade({ ...day, opposing: undefined }), 6, "missing opposing structure");
  fails(evaluateDayTrade({ ...day, opposing: 50100 }), 6, "unrealistic risk/reward");
});

Deno.test("scalp: complete setup, seven checks, capped at 1.5R", () => {
  const r = evaluateScalp(scalp);
  assert(r.checks.length === 7 && passed(r).every(Boolean), JSON.stringify(r.checks));
  assert(r.levels!.sl < scalp.bar.l && r.levels!.rr <= 1.5 && r.levels!.rr >= 1, JSON.stringify(r.levels));
});

Deno.test("scalp: each condition blocks the trade on its own", () => {
  fails(evaluateScalp({ ...scalp, m15Trend: 0 }), 0, "no M15 bias");
  fails(evaluateScalp({ ...scalp, sweptLevel: undefined }), 1, "no sweep");
  fails(evaluateScalp({ ...scalp, bar: { o: 49980, h: 49999, l: 49970, c: 49995 } }), 2, "sweep without reclaim");
  fails(evaluateScalp({ ...scalp, bar: { o: 50060, h: 50065, l: 49970, c: 50055 } }), 3, "no directional close");
  fails(evaluateScalp({ ...scalp, bar: { o: 50010, h: 50300, l: 49970, c: 50055 } }), 4, "weak close");
  fails(evaluateScalp({ ...scalp, atr: 20 }), 5, "stop too wide");
  fails(evaluateScalp({ ...scalp, opposing: undefined }), 6, "missing liquidity target");
  fails(evaluateScalp({ ...scalp, opposing: 50070 }), 6, "unrealistic risk/reward");
});

Deno.test("sell setups mirror buy setups", () => {
  const m = (b: { o: number; h: number; l: number; c: number }) => ({ o: 100000 - b.o, h: 100000 - b.l, l: 100000 - b.h, c: 100000 - b.c });
  const d = evaluateDayTrade({ ...day, h4Trend: -1, h1Trend: -1, bar: m(day.bar), breakout: { dir: -1, level: 50000 }, extreme: 50000, opposing: 49700 });
  const s = evaluateScalp({ ...scalp, m15Trend: -1, bar: m(scalp.bar), sweptLevel: 50000, opposing: 49700 });
  assert(d.levels?.direction === "sell" && d.levels.sl > d.levels.entry && d.levels.tp < d.levels.entry, "day sell");
  assert(s.levels?.direction === "sell" && s.levels.sl > s.levels.entry && s.levels.tp < s.levels.entry, "scalp sell");
});

Deno.test("missing or stale candles never count as fresh", () => {
  const now = Date.UTC(2026, 11, 27, 12, 0, 30), m5 = 300_000;
  assert(isFreshBar(now - 30_000 - m5, m5, now, 120), "just closed");
  assert(!isFreshBar(undefined, m5, now, 120), "missing");
  assert(!isFreshBar(now - 4 * m5, m5, now, 120), "stale");
  assert(!isFreshBar(now - 30_000, m5, now, 120), "still forming");
});

Deno.test("one candle touching stop and target counts as the stop", () => {
  assert(resolveBtcTradeExit("buy", 90, 110, { h: 111, l: 89 }) === "SL_HIT", "stop first");
});
