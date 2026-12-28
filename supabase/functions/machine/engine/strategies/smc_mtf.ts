// SMC-MTF — Machine 2's model, the admin's own multi-timeframe SMC method (docs/machine/strategy-smc-mtf.md).
// Rules fixed before testing. Buy (sell is the mirror), closed candles only:
//  1. Direction first: H4 (param bias "H4") or H1 ("H1") structure trend.
//  2. Newest M30 structure event of the last 16 M30 candles is a CHoCH in that direction.
//  3. POIs fixed when the CHoCH closes: M15 OB at the leg low, M15 FVGs of the leg, inverted M15 FVGs (IFVG),
//     M30 breaker block (BBR) at the broken swing; only boxes wholly behind the CHoCH close.
//  4. Entry candle (M5 SCALP, M15 NORMAL) reaches a box's top (0), closes above its middle (0.5), and shows an
//     engulfing, a rejection (pin bar) or a sweep of the last 5 candles' low. Param discount: the box must sit at or
//     below the leg's 0.5 Fibonacci level.
//  5. First such candle only; spent on a close beyond the leg extreme, after 16 M30 candles or on a newer M30 event.
//  6. Market entry at the close, stop beyond the candle and the box(es) - 0.1 x M15 ATR, one target (2R / 3R).
import { aggregate } from "../aggregate.ts";
import { analyse, closedIndex, type Analysis } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import { engulfing, pinBar, type StructEvent } from "../structure.ts";
import type { FixedSetup } from "../trade.ts";
import type { Candles, Dir, Params, Vote } from "../types.ts";
import { bool, finite, fmt, num, type Strategy } from "./common.ts";

export const SMC_MTF_VERSION = "SMC-MTF-1";
/** M30 candles a CHoCH stays usable. */
export const CHOCH_WINDOW = 16;

export type PoiKind = "OB" | "FVG" | "IFVG" | "BBR";
export interface Poi {
  kind: PoiKind;
  top: number;
  bottom: number;
}
interface Leg {
  pois: Poi[];
  /** Open time of the M30 candle that holds the leg extreme, and the CHoCH candle's close time. */
  legT: number;
  endT: number;
}
interface Frames {
  m15: Analysis;
  m30: Analysis;
  map15: Int32Array;
  map30: Int32Array;
  legs: Map<StructEvent, Leg>;
}

const cache = new WeakMap<Candles, Frames>();

/** M15 and M30 built from the entry candles themselves, so every timeframe sees the same closed data. */
function framesOf(ctx: Ctx): Frames {
  const c = ctx.E.c;
  let f = cache.get(c);
  if (!f) {
    const p = ctx.settings.risk.atr_period;
    const m15 = c.tf === "M15" ? ctx.E : analyse(aggregate(c, "M15"), p);
    const m30 = analyse(aggregate(c, "M30"), p);
    f = { m15, m30, map15: closedIndex(c, m15.c), map30: closedIndex(c, m30.c), legs: new Map() };
    cache.set(c, f);
  }
  return f;
}

/** First index whose time is >= t. */
function lowerBound(t: number[], x: number) {
  let lo = 0, hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Index of the extreme (low for buys, high for sells) among candles that open in [from, to). */
function extremeIn(c: Candles, from: number, to: number, dir: Dir) {
  let k = lowerBound(c.t, from);
  for (let j = k; j < c.t.length && c.t[j] < to; j++) if (dir === 1 ? c.l[j] < c.l[k] : c.h[j] > c.h[k]) k = j;
  return k;
}

/** The POIs of a CHoCH, from candles closed by the CHoCH close only. */
export function legOf(f: Frames, ev: StructEvent): Leg {
  const known = f.legs.get(ev);
  if (known) return known;
  const m30 = f.m30.c, m15 = f.m15.c, d = ev.dir;
  const legT = m30.t[ev.extremeK];
  const endT = m30.t[ev.i] + m30.ms;
  const end = lowerBound(m15.t, endT) - 1; // last M15 candle closed by the CHoCH close
  const k = extremeIn(m15, legT, legT + m30.ms, d);
  const pois: Poi[] = [];
  for (let j = k; j >= Math.max(0, k - 5); j--) {
    if (d === 1 ? m15.c[j] < m15.o[j] : m15.c[j] > m15.o[j]) {
      pois.push({ kind: "OB", top: m15.h[j], bottom: m15.l[j] });
      break;
    }
  }
  const gaps = f.m15.gaps;
  for (let g = f.m15.gapFrom[Math.max(0, k - 24)]; g < gaps.length && gaps[g].i <= end; g++) {
    const gap = gaps[g];
    if (gap.dir === d) {
      if (gap.i > k) pois.push({ kind: "FVG", top: gap.top, bottom: gap.bottom });
      continue;
    }
    for (let j = gap.i + 1; j <= end; j++) {
      if (d === 1 ? m15.c[j] > gap.top : m15.c[j] < gap.bottom) {
        pois.push({ kind: "IFVG", top: gap.top, bottom: gap.bottom });
        break;
      }
    }
  }
  for (let j = ev.swingK; j >= Math.max(0, ev.swingK - 5); j--) {
    if (d === 1 ? m30.c[j] > m30.o[j] : m30.c[j] < m30.o[j]) {
      pois.push({ kind: "BBR", top: m30.h[j], bottom: m30.l[j] });
      break;
    }
  }
  const close = m30.c[ev.i];
  const leg = { pois: pois.filter((z) => (d === 1 ? z.top < close : z.bottom > close)), legT, endT };
  f.legs.set(ev, leg);
  return leg;
}

/** Engulfing, rejection (pin bar) or a sweep of the previous 5 candles' extreme, in the trade direction. */
export function confirmation(c: Candles, i: number, dir: Dir): string | null {
  if (engulfing(c, i) === dir) return "engulfing";
  if (pinBar(c, i) === dir) return "rejection";
  if (i >= 5) {
    let ref = dir === 1 ? Infinity : -Infinity;
    for (let k = i - 5; k < i; k++) ref = dir === 1 ? Math.min(ref, c.l[k]) : Math.max(ref, c.h[k]);
    if (dir === 1 ? c.l[i] < ref && c.c[i] > ref && c.c[i] > c.o[i] : c.h[i] > ref && c.c[i] < ref && c.c[i] < c.o[i]) return "sweep";
  }
  return null;
}

/** Boxes candle i retests: reaches 0 and closes beyond 0.5 (and, with discount, the box sits beyond the leg's 0.5). */
function retested(c: Candles, i: number, dir: Dir, pois: Poi[], mid: number | null) {
  return pois.filter((z) => {
    const half = (z.top + z.bottom) / 2;
    if (dir === 1 ? !(c.l[i] <= z.top && c.c[i] > half) : !(c.h[i] >= z.bottom && c.c[i] < half)) return false;
    return mid === null || (dir === 1 ? z.top <= mid : z.bottom >= mid);
  });
}

function bias(ctx: Ctx, p: Params): -1 | 0 | 1 {
  if (String(p.bias) === "H1") return ctx.s < 0 ? 0 : (ctx.S.st.trend[ctx.s] as -1 | 0 | 1);
  return ctx.cx < 0 ? 0 : (ctx.C.st.trend[ctx.cx] as -1 | 0 | 1);
}

export const smcMtf: Strategy = {
  key: "smc_mtf",
  primary: true,
  defaults: { bias: "H4", discount: false, rr_scalp: 2, rr_normal: 3, sl_buffer_atr: 0.1 },
  vote: (ctx: Ctx, p: Params): Vote => ({ dir: bias(ctx, { bias: "H4", ...(p ?? {}) }) }),
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    const E = ctx.E, c = E.c, i = ctx.i;
    const kind = c.tf === "M5" ? "SCALP" : c.tf === "M15" ? "NORMAL" : null;
    if (!kind) return null;
    const dir = bias(ctx, p) as Dir | 0;
    if (!dir) return null;
    const conf = confirmation(c, i, dir);
    if (!conf) return null;
    const f = framesOf(ctx);
    const j30 = f.map30[i];
    if (j30 < 0) return null;
    let ev: StructEvent | undefined;
    for (let m = j30; m > j30 - CHOCH_WINDOW && m >= 0 && !ev; m--) ev = f.m30.st.eventAt[m];
    if (!ev || ev.kind !== "CHOCH" || ev.dir !== dir) return null;
    const leg = legOf(f, ev);
    if (!leg.pois.length || !retested(c, i, dir, leg.pois, null).length) return null;
    const after = lowerBound(c.t, leg.endT);
    if (i < after) return null;
    // Walk the leg on the entry candles: its far end so far, a close beyond the leg extreme, an earlier retest.
    const discount = bool(p, "discount");
    const start = extremeIn(c, leg.legT, leg.legT + f.m30.c.ms, dir);
    let far = dir === 1 ? -Infinity : Infinity;
    let mid: number | null = null;
    for (let m = start; m <= i; m++) {
      far = dir === 1 ? Math.max(far, c.h[m]) : Math.min(far, c.l[m]);
      if (m < after) continue;
      if (dir === 1 ? c.c[m] < ev.extreme : c.c[m] > ev.extreme) return null;
      mid = discount ? (ev.extreme + far) / 2 : null;
      if (m < i && confirmation(c, m, dir) && retested(c, m, dir, leg.pois, mid).length) return null;
    }
    const boxes = retested(c, i, dir, leg.pois, mid);
    if (!boxes.length) return null;
    const atr15 = f.m15.atr[f.map15[i]];
    if (!finite(atr15)) return null;
    let deepest = dir === 1 ? c.l[i] : c.h[i];
    for (const z of boxes) deepest = dir === 1 ? Math.min(deepest, z.bottom) : Math.max(deepest, z.top);
    const sl = deepest - dir * num(p, "sl_buffer_atr") * atr15;
    const entry = c.c[i];
    const risk = dir * (entry - sl);
    if (!(risk > 0)) return null;
    const rr = num(p, kind === "SCALP" ? "rr_scalp" : "rr_normal");
    const target = entry + dir * rr * risk;
    const word = dir === 1 ? "buy" : "sell";
    return {
      strategy: "smc_mtf", dir, type: "market", entry, sl, tp1: target, tp2: target, tp3: null, trigger: entry, expiryBars: 1, fixedRR: rr,
      reasons: [
        `${SMC_MTF_VERSION} ${kind}: ${String(p.bias) === "H1" ? "H1" : "H4"} direction ${word}`,
        `M30 CHoCH ${dir === 1 ? "up" : "down"} through ${fmt(ev.level)} (leg from ${fmt(ev.extreme)})`,
        `${c.tf} retest of ${boxes.map((z) => `${z.kind} ${fmt(z.bottom)}-${fmt(z.top)}`).join(", ")}${discount ? (dir === 1 ? " in the discount" : " in the premium") : ""}`,
        `${conf} closed ${dir === 1 ? "above" : "below"} the box middle`,
        `invalid ${dir === 1 ? "below" : "above"} ${fmt(sl)}`,
      ],
    };
  },
};
