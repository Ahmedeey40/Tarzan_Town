// Strict checks every setup must pass before it becomes a trade or a signal. When in doubt: no trade.
import type { Ctx } from "./context.ts";
import { minutesToWeeklyClose } from "./context.ts";
import type { Setup } from "./types.ts";

export type Rejection =
  | "bad_levels" | "no_target" | "low_rr" | "sl_too_small" | "sl_too_wide" | "spread" | "news" | "weekly_close" | "daily_limit" | "busy"
  | "daily_loss" | "weekly_loss" | "loss_pause" | "direction_conflict" | "against_h4" | "costly";

export const POINT = 0.001;

export function validate(setup: Setup, ctx: Ctx, extra: { news: boolean; dailyCount: number; busy: boolean }): Rejection | null {
  const { entry, sl, tp1, tp2, dir } = setup;
  const risk = dir * (entry - sl);
  if (!(risk > 0) || !(dir * (tp1 - entry) > 0)) return "bad_levels";
  if (!Number.isFinite(tp2) || dir * (tp2 - entry) <= 0) return "no_target";
  if (dir * (tp2 - tp1) <= 0) return "bad_levels";
  if (setup.tp3 !== null && dir * (setup.tp3 - tp2) <= 0) return "bad_levels";
  const r = ctx.settings.risk;
  if (dir * (tp2 - entry) / risk < r.min_rr) return "low_rr";
  const atr = ctx.E.atr[ctx.i];
  if (!Number.isFinite(atr) || atr <= 0) return "bad_levels";
  if (risk / atr < r.sl_atr_min) return "sl_too_small";
  if (risk / atr > r.sl_atr_max) return "sl_too_wide";
  const spread = ctx.E.c.sp[ctx.i];
  if (r.max_spread_points !== null && spread > r.max_spread_points * POINT) return "spread";
  if (r.max_cost_r && r.max_cost_r > 0) {
    const cost = Math.max(Number.isFinite(spread) ? spread : 0, ctx.settings.trade.min_spread) + ctx.settings.trade.slippage;
    if (cost / risk > r.max_cost_r) return "costly";
  }
  if (extra.news) return "news";
  if (minutesToWeeklyClose(ctx.settings, ctx.nyWeekday, ctx.nyMinute) < 60) return "weekly_close";
  if (r.max_signals_per_day && extra.dailyCount >= r.max_signals_per_day) return "daily_limit";
  if (extra.busy) return "busy";
  return null;
}
