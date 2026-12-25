// Apply the admin's trade management to a setup: TP1 at its R, TP2/TP3 fixed or at liquidity, and the exit plan.
import { shares } from "./sim.ts";
import type { Setup, TradeSettings } from "./types.ts";

export function shapeSetup(setup: Setup, trade: TradeSettings): Setup {
  const risk = Math.abs(setup.entry - setup.sl);
  const d = setup.dir;
  const out = { ...setup, tp1: setup.entry + d * trade.tp1_r * risk };
  if (trade.tp_mode === "fixed") {
    out.tp2 = setup.entry + d * trade.tp2_r * risk;
    out.tp3 = trade.tp3_r && trade.tp3_r > 0 ? setup.entry + d * trade.tp3_r * risk : null;
  } else if (out.tp3 !== null && !(trade.tp3_r && trade.tp3_r > 0)) {
    out.tp3 = null; // TP3 switched off in the settings
  }
  return out;
}

/** The exit plan stored on each position (so a position keeps its plan even if the settings change). */
export function exitPlan(trade: TradeSettings, hasTp3: boolean) {
  return {
    shares: shares(trade.tp1_close_pct, trade.tp2_close_pct, hasTp3),
    beAfter: trade.breakeven === "tp1" ? 1 : trade.breakeven === "tp2" ? 2 : 0,
    beLockR: trade.breakeven_lock_r,
  };
}

export const maxHoldHours = (trade: TradeSettings, tf: string) =>
  ["M1", "M5", "M15", "M30"].includes(tf) ? trade.max_hold_intraday_hours : trade.max_hold_swing_hours;
