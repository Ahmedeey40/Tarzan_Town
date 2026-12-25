// AMD (power of three): the Asian range is accumulation; London runs one side of it (manipulation) and closes back
// inside; the engine trades the distribution toward the other side.
import { pattern } from "../structure.ts";
import type { Ctx } from "../context.ts";
import type { Params, Setup, Vote } from "../types.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";

/** Which side of the Asian range was run since the session ended, and how far. */
function manipulation(ctx: Ctx): { dir: 1 | -1; extreme: number; k: number } | null {
  const d = ctx.day;
  if (!d.asiaDone || d.asiaEndI < 0 || !finite(d.asiaHigh, d.asiaLow)) return null;
  const c = ctx.E.c;
  let high = -Infinity;
  let low = Infinity;
  let hk = -1;
  let lk = -1;
  for (let j = d.asiaEndI; j <= ctx.i; j++) {
    if (c.h[j] > high) { high = c.h[j]; hk = j; }
    if (c.l[j] < low) { low = c.l[j]; lk = j; }
  }
  const ranHigh = high > d.asiaHigh;
  const ranLow = low < d.asiaLow;
  if (ranHigh === ranLow) return null; // neither, or both sides: no clean manipulation
  return ranHigh ? { dir: -1, extreme: high, k: hk } : { dir: 1, extreme: low, k: lk };
}

export const amd: Strategy = {
  key: "amd",
  primary: true,
  // disp_atr: after the manipulation extreme a candle must move the trade's way with a body of at least this many ATR (0 = off).
  defaults: { min_range_atr: 1.5, max_range_atr: 12, sl_buffer_atr: 0.1, sessions: "london,newyork", disp_atr: 0.8 },
  vote(ctx): Vote {
    const m = manipulation(ctx);
    if (!m) return { dir: 0 };
    const inside = ctx.E.c.c[ctx.i] < ctx.day.asiaHigh && ctx.E.c.c[ctx.i] > ctx.day.asiaLow;
    return inside ? { dir: m.dir, reason: "Asian range swept and back inside" } : { dir: 0 };
  },
  setup(ctx, p: Params): Setup | null {
    const allowed = String(p.sessions).split(",").map((s) => s.trim());
    if (!ctx.sessions.some((s) => allowed.includes(s))) return null;
    const m = manipulation(ctx);
    if (!m) return null;
    const d = ctx.day;
    const atr = atrE(ctx);
    const range = d.asiaHigh - d.asiaLow;
    if (!finite(atr) || range < num(p, "min_range_atr") * atr || range > num(p, "max_range_atr") * atr) return null;
    const c = ctx.E.c;
    const i = ctx.i;
    const close = c.c[i];
    if (!(close < d.asiaHigh && close > d.asiaLow)) return null;
    const event = ctx.E.st.eventAt[i];
    const pat = pattern(c, i);
    if (!((event && event.dir === m.dir) || pat.dir === m.dir)) return null;
    if (num(p, "disp_atr") > 0) {
      let displaced = false;
      for (let j = m.k + 1; j <= i && !displaced; j++) displaced = m.dir * (c.c[j] - c.o[j]) >= num(p, "disp_atr") * atr;
      if (!displaced) return null;
    }
    const entry = close;
    const sl = m.extreme - m.dir * num(p, "sl_buffer_atr") * atr;
    const risk = Math.abs(entry - sl);
    const far = m.dir === 1 ? d.asiaHigh : d.asiaLow;
    return {
      strategy: "amd", dir: m.dir, type: "market", entry, sl, tp1: entry + m.dir * risk, tp2: far, tp3: far + m.dir * range, trigger: entry, expiryBars: 1,
      reasons: [`Asian range ${fmt(d.asiaLow)}–${fmt(d.asiaHigh)}`, `${m.dir === 1 ? "low" : "high"} side run to ${fmt(m.extreme)}`, "closed back inside the range", ...(num(p, "disp_atr") > 0 ? ["displacement"] : []), event && event.dir === m.dir ? `entry ${event.kind}` : `entry ${pat.name}`],
    };
  },
};
