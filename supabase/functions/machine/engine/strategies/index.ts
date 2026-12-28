import type { Strategy } from "./common.ts";
import { trendPullback } from "./trend_pullback.ts";
import { tsc } from "./tsc.ts";
import { smcLab } from "./smc_lab.ts";
import { prs } from "./prs.ts";
import { h4Swing } from "./h4_swing.ts";
import { smcMtf } from "./smc_mtf.ts";
import { smcHtf } from "./smc_htf.ts";
import { smcL2l } from "./smc_l2l.ts";
import { smcDraw } from "./smc_draw.ts";

/**
 * Built strategies. Machine 1 trades Trend Pullback only; TSC (Structure Continuation) is Machine 2's research model and
 * never generates live signals until a version passes validation. The old strategies (ICT, SMC, AMD, S/R, Price Action,
 * Breakout, Technical, BBR + FVG, BTC Setup) were removed on 2026-12-28 (docs/machine/old-strategy-audit.md).
 */
export const STRATEGIES: Strategy[] = [trendPullback, tsc, smcLab, prs, h4Swing, smcMtf, smcHtf, smcL2l, smcDraw];
export const BUILT = new Set(STRATEGIES.map((s) => s.key));
export type { Strategy };
