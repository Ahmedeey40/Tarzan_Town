// Apply the admin's trade management to a setup: TP1 at its R, TP2/TP3 fixed or at liquidity, and the exit plan.
import { shares } from "./sim.ts";
import type { Setup, TradeSettings } from "./types.ts";

/** fixedRR: one target at this many R, whatever the trade management says about TP levels. */
export type FixedSetup = Setup & { fixedRR?: number };

export function shapeSetup(setup: FixedSetup, trade: TradeSettings): Setup {
  const risk = Math.abs(setup.entry - setup.sl);
  const d = setup.dir;
  if (setup.fixedRR) {
    // tp2 sits a hair beyond tp1 only because checks require an order; nothing is left open after tp1.
    return { ...setup, tp1: setup.entry + d * setup.fixedRR * risk, tp2: setup.entry + d * (setup.fixedRR + 0.001) * risk, tp3: null };
  }
  const out = { ...setup, tp1: setup.entry + d * trade.tp1_r * risk };
  if (trade.tp_mode === "fixed") {
    out.tp2 = setup.entry + d * trade.tp2_r * risk;
    out.tp3 = trade.tp3_r && trade.tp3_r > 0 ? setup.entry + d * trade.tp3_r * risk : null;
  } else if (trade.tp_mode === "capped") {
    // Fixed R targets, but a target never goes beyond the liquidity that comes first (then that liquidity is the target).
    const f2 = setup.entry + d * trade.tp2_r * risk;
    const liq2 = setup.tp2;
    out.tp2 = Number.isFinite(liq2) && d * (liq2 - setup.entry) > 0 && d * (liq2 - f2) < 0 ? liq2 : f2;
    if (trade.tp3_r && trade.tp3_r > 0) {
      const f3 = setup.entry + d * trade.tp3_r * risk;
      const liq3 = setup.tp3 ?? NaN;
      const t3 = Number.isFinite(liq3) && d * (liq3 - f3) < 0 ? liq3 : f3;
      out.tp3 = d * (t3 - out.tp2) > 0 ? t3 : null;
    } else out.tp3 = null;
  } else if (out.tp3 !== null && !(trade.tp3_r && trade.tp3_r > 0)) {
    out.tp3 = null; // TP3 switched off in the settings
  }
  return out;
}

/** The exit plan stored on each position (so a position keeps its plan even if the settings change). */
export function exitPlan(trade: TradeSettings, hasTp3: boolean, fixedRR = false) {
  return {
    // A fixed-RR setup has one target: everything closes there (no partials, no break-even move).
    shares: fixedRR ? [1, 0] : shares(trade.tp1_close_pct, trade.tp2_close_pct, hasTp3),
    beAfter: fixedRR ? 0 : trade.breakeven === "tp1" ? 1 : trade.breakeven === "tp2" ? 2 : 0,
    beLockR: trade.breakeven_lock_r,
    beAtR: fixedRR ? 0 : trade.breakeven === "r" ? (trade.breakeven_r ?? 1) : 0,
    trail: fixedRR ? "none" : trade.trail ?? "none",
    trailAtr: trade.trail_atr ?? 2,
  };
}

export const maxHoldHours = (trade: TradeSettings, tf: string) =>
  ["M1", "M5", "M15", "M30"].includes(tf) ? trade.max_hold_intraday_hours : trade.max_hold_swing_hours;
