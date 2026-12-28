// Pure BTCUSD rules: seven checks per setup, no I/O. Day Trade and Scalp share no confirmation.
export type Check = { label: string; ok: boolean; detail: string };
export type Bar = { o: number; h: number; l: number; c: number };
export type Levels = { direction: "buy" | "sell"; entry: number; sl: number; tp: number; risk: number; rr: number };
export type Result = { checks: Check[]; levels: Levels | null };
export type Params = Record<string, unknown>;
export type DayInput = {
  h4Trend: number; h1Trend: number; bar: Bar; atr: number;
  breakout?: { dir: number; level: number };
  /** Lowest low (buy) or highest high (sell) since the breakout. */
  extreme?: number;
  /** Nearest opposing swing beyond the close. */
  opposing?: number;
};
export type ScalpInput = {
  m15Trend: number; bar: Bar; atr: number;
  /** Swing level on the bias side that this candle traded beyond. */
  sweptLevel?: number;
  opposing?: number;
};

const check = (label: string, ok: boolean, pass: string, fail: string): Check => ({ label, ok, detail: (ok ? pass : fail) });
const side = (trend: number): 1 | -1 | 0 => (trend === 1 ? 1 : trend === -1 ? -1 : 0);
const num = (p: Params, key: string, fallback: number) => (Number.isFinite(Number(p[key])) && p[key] !== undefined ? Number(p[key]) : fallback);
const validAtr = (atr: number) => Number.isFinite(atr) && atr > 0;

function stopCheck(label: string, dir: 1 | -1 | 0, from: number | undefined, bar: Bar, atr: number, p: Params) {
  const sl = dir !== 0 && from !== undefined && validAtr(atr) ? from - dir * num(p, "stop_buffer_atr", 0.12) * atr : NaN;
  const risk = dir * (bar.c - sl);
  const riskAtr = risk / atr;
  const min = num(p, "min_stop_atr", 0.35), max = num(p, "max_stop_atr", 2.5);
  const ok = risk > 0 && riskAtr >= min && riskAtr <= max;
  return { sl, risk, check: check(label, ok, `PASS · SL ${sl.toFixed(2)}, risk ${riskAtr.toFixed(2)} ATR`, Number.isFinite(riskAtr) ? `FAIL · SL risk ${riskAtr.toFixed(2)} ATR outside ${min}–${max}` : "FAIL · no structure for a stop yet") };
}

function targetCheck(label: string, dir: 1 | -1 | 0, stopOk: boolean, risk: number, bar: Bar, opposing: number | undefined, cap: number, floor: number) {
  const room = stopOk && opposing !== undefined ? dir * (opposing - bar.c) / risk : NaN;
  // Stop a little short of the opposing level; never assume a target without one.
  const rr = Number.isFinite(room) ? Math.min(cap, room * 0.9) : NaN;
  const ok = stopOk && rr >= floor;
  return { rr, tp: bar.c + dir * rr * risk, check: check(label, ok, `PASS · ${rr.toFixed(2)}R to opposing structure`, Number.isFinite(rr) ? `FAIL · only ${rr.toFixed(2)}R room; minimum ${floor}R` : "FAIL · no opposing structure or valid stop") };
}

function result(dir: 1 | -1 | 0, checks: Check[], entry: number, sl: number, tp: number, risk: number, rr: number): Result {
  const complete = dir !== 0 && checks.every((c) => c.ok);
  return { checks, levels: complete ? { direction: dir === 1 ? "buy" : "sell", entry, sl, tp, risk, rr } : null };
}

export function evaluateDayTrade(x: DayInput, p: Params = {}): Result {
  const h4 = side(x.h4Trend);
  const dir: 1 | -1 | 0 = h4 !== 0 && side(x.h1Trend) === h4 ? h4 : 0;
  const word = (t: number) => (t === 1 ? "BUY" : "SELL");
  const breakout = dir !== 0 && x.breakout?.dir === dir ? x.breakout : undefined;
  const tolerance = num(p, "retest_tolerance_atr", 0.25) * x.atr;
  const near = breakout && validAtr(x.atr) ? (dir === 1 ? x.bar.l : x.bar.h) : NaN;
  const retest = !!breakout && Math.abs(near - breakout.level) <= tolerance && dir * (x.bar.c - breakout.level) > 0;
  const confirmed = !!breakout && dir * (x.bar.c - x.bar.o) > 0 && dir * (x.bar.c - breakout.level) > 0;
  const stop = stopCheck("Structural stop loss", breakout ? dir : 0, x.extreme, x.bar, x.atr, p);
  const target = targetCheck("Risk/reward and opposing structure", dir, stop.check.ok, stop.risk, x.bar, x.opposing, 3, 1.5);
  return result(dir, [
    check("H4 trend alignment", h4 !== 0, `${word(h4)} · H4 trend established`, "FAIL · H4 trend not established"),
    check("H1 trend and market structure", dir !== 0, `PASS · H1 structure agrees with H4 (${word(dir)})`, "FAIL · H1 does not agree with H4"),
    check("M15 swing breakout", !!breakout, `PASS · M15 broke ${breakout?.level.toFixed(2)}`, "FAIL · no recent M15 breakout in the H4/H1 direction"),
    check("Breakout retest", retest, "PASS · price retested the broken level", "FAIL · waiting for a retest of the breakout level"),
    check("Closed candle confirmation", confirmed, "PASS · M15 closed in the breakout direction", "FAIL · waiting for a directional M15 close"),
    stop.check, target.check,
  ], x.bar.c, stop.sl, target.tp, stop.risk, target.rr);
}

export function evaluateScalp(x: ScalpInput, p: Params = {}): Result {
  const dir = side(x.m15Trend);
  const level = x.sweptLevel;
  const swept = dir !== 0 && level !== undefined && (dir === 1 ? x.bar.l < level : x.bar.h > level);
  const reclaimed = swept && dir * (x.bar.c - level!) > 0;
  const confirmed = dir !== 0 && dir * (x.bar.c - x.bar.o) > 0;
  // Entry confirmation: the close sits in the favoured half of the candle and has not run away from the level.
  const range = x.bar.h - x.bar.l;
  const position = range > 0 ? (dir === 1 ? x.bar.c - x.bar.l : x.bar.h - x.bar.c) / range : 0;
  const chase = validAtr(x.atr) && level !== undefined ? Math.abs(x.bar.c - level) / x.atr : Infinity;
  const entryOk = reclaimed && confirmed && position >= 0.5 && chase <= num(p, "max_chase_atr", 1);
  const stop = stopCheck("Stop behind sweep wick", swept ? dir : 0, dir === 1 ? x.bar.l : x.bar.h, x.bar, x.atr, p);
  const target = targetCheck("Target at opposing liquidity", dir, stop.check.ok, stop.risk, x.bar, x.opposing, 1.5, 1);
  return result(dir, [
    check("M15 directional bias", dir !== 0, `${dir === 1 ? "BUY" : "SELL"} · M15 market structure`, "FAIL · M15 direction is not established"),
    check("M5 liquidity sweep", swept, `PASS · M5 swept ${level?.toFixed(2)}`, "FAIL · no M5 liquidity sweep in the M15 direction"),
    check("Liquidity reclaim", reclaimed, "PASS · closed back beyond the swept level", "FAIL · swept level not reclaimed"),
    check("Closed candle confirmation", confirmed && swept, "PASS · M5 closed in the bias direction", "FAIL · waiting for a directional M5 close"),
    check("Valid entry confirmation", entryOk, "PASS · strong close near the level", "FAIL · weak close or price already ran from the level"),
    stop.check, target.check,
  ], x.bar.c, stop.sl, target.tp, stop.risk, target.rr);
}

export function isFreshBar(latestOpen: number | undefined, barMs: number, now: number, staleSeconds: number): boolean {
  if (latestOpen === undefined) return false;
  const close = latestOpen + barMs;
  return close <= now && now - close <= Math.max(staleSeconds * 1000, barMs * 2);
}

/** Which level a bar reached. OHLC does not show which came first, so the stop counts first. */
export function resolveBtcTradeExit(direction: "buy" | "sell", sl: number, tp: number, bar: { h: number; l: number }): "SL_HIT" | "TP_HIT" | null {
  const hitStop = direction === "buy" ? bar.l <= sl : bar.h >= sl;
  const hitTarget = direction === "buy" ? bar.h >= tp : bar.l <= tp;
  // OHLC does not reveal which level traded first; use the conservative stop-first assumption.
  if (hitStop) return "SL_HIT";
  if (hitTarget) return "TP_HIT";
  return null;
}
