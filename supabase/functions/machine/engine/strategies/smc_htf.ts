// SMC-HTF — Machine 2 research model from the admin's class video (docs/machine/strategy-smc-htf.md). Rules fixed
// before testing. Buy (sell is the mirror), closed candles only:
//  1. 4H zones: OB/4H, FVG/4H, BBR/4H (breaker), usable for 60 4H candles, not closed through, first visit only.
//  2. The entry timeframe (M5 SCALP / M15 NORMAL) prints a CHoCH up; its leg low lies in the zone (≤ 0.25 4H ATR below
//     the bottom), no close below the bottom since, below the last H1 swing low (liquidity taken), ≤ 16 candles old.
//  3. One entry per zone: the first such CHoCH after the zone was touched.
//  4. Room: the nearest recent 4H swing high above the entry is at least the target away (or none).
//  5. Param bias "D1": D1 structure trend must agree; "none": no higher bias.
//  6. Market entry at the CHoCH close, stop below the leg low - 0.1 x ATR, one target (2R / 3R).
import { aggregate } from "../aggregate.ts";
import { analyse, knownSwings, type Analysis } from "../analysis.ts";
import type { Swing } from "../structure.ts";
import type { Ctx } from "../context.ts";
import { engulfing, orderBlock, pinBar, type StructEvent } from "../structure.ts";
import type { FixedSetup } from "../trade.ts";
import type { Candles, Dir, Params, Vote } from "../types.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";

export const SMC_HTF_VERSION = "SMC-HTF-1";
/** SMC-HTF-1 with the rejection / zone-kind switches on (docs/machine/strategy-smc-htf2.md, research). */
export const SMC_HTF2_VERSION = "SMC-HTF-2";
const LIFE = 60;
const LEG_MAX = 16;

export interface HtfZone {
  kind: "OB/4H" | "FVG/4H" | "BBR/4H";
  dir: Dir;
  top: number;
  bottom: number;
  /** 4H candle whose close creates the zone. */
  k: number;
}

const zoneCache = new WeakMap<Candles, HtfZone[]>();
const dailyCache = new WeakMap<Candles, Analysis>();

/** Every 4H zone of the data, sorted by the candle that creates it (each only uses candles up to that one). */
export function zonesOf(C: Analysis): HtfZone[] {
  const known = zoneCache.get(C.c);
  if (known) return known;
  const c = C.c;
  const out: HtfZone[] = [];
  for (const ev of C.st.events) {
    const ob = orderBlock(c, ev);
    if (ob) out.push({ kind: "OB/4H", dir: ev.dir, top: ob.top, bottom: ob.bottom, k: ev.i });
    for (let j = ev.swingK; j >= Math.max(0, ev.swingK - 5); j--) {
      if (ev.dir === 1 ? c.c[j] > c.o[j] : c.c[j] < c.o[j]) {
        out.push({ kind: "BBR/4H", dir: ev.dir, top: c.h[j], bottom: c.l[j], k: ev.i });
        break;
      }
    }
  }
  for (const g of C.gaps) out.push({ kind: "FVG/4H", dir: g.dir, top: g.top, bottom: g.bottom, k: g.i });
  out.sort((a, b) => a.k - b.k);
  zoneCache.set(C.c, out);
  return out;
}

function lowerBound(t: number[], x: number) {
  let lo = 0, hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Index of the last candle closed by `time` (-1 if none). */
const closedBy = (c: Candles, time: number) => lowerBound(c.t, time - c.ms + 1) - 1;

function dailyTrend(ctx: Ctx): -1 | 0 | 1 {
  let d = dailyCache.get(ctx.S.c);
  if (!d) {
    d = analyse(aggregate(ctx.S.c, "D1"), ctx.settings.risk.atr_period);
    dailyCache.set(ctx.S.c, d);
  }
  const k = closedBy(d.c, ctx.now);
  return k < 0 ? 0 : (d.st.trend[k] as -1 | 0 | 1);
}

/** Rule 2 for a CHoCH event on entry candle m against zone z: the H1 swing whose liquidity was taken, else null. */
function inZone(ctx: Ctx, ev: StructEvent, m: number, z: HtfZone, atr4: number): Swing | null {
  const c = ctx.E.c, d = ev.dir, low = ev.extreme;
  if (m - ev.extremeK > LEG_MAX) return null;
  if (d === 1 ? !(low <= z.top && low >= z.bottom - 0.25 * atr4) : !(low >= z.bottom && low <= z.top + 0.25 * atr4)) return null;
  const h4 = ctx.C.c;
  if (c.t[ev.extremeK] < h4.t[z.k] + h4.ms) return null; // the leg low comes after the zone exists
  for (let j = ev.extremeK; j <= m; j++) if (d === 1 ? c.c[j] < z.bottom : c.c[j] > z.top) return null;
  const S = ctx.S;
  const h = closedBy(S.c, c.t[ev.extremeK]);
  const swing = knownSwings(d === 1 ? S.lows : S.highs, h, 1)[0];
  return swing && (d === 1 ? low < swing.price : low > swing.price) ? swing : null;
}

/** SMC-HTF-2 rule B: a clear rejection at the sweep (the sweep candle or the next two, never after candle m). */
function rejection(c: Candles, ev: StructEvent, m: number, swing: Swing): string | null {
  const d = ev.dir, k = ev.extremeK;
  for (let j = k; j <= Math.min(k + 2, m); j++) {
    if (j === k && (d === 1 ? c.c[j] > swing.price : c.c[j] < swing.price)) return "wick sweep, closed back (reclaim)";
    if (pinBar(c, j) === d) return "pin bar";
    if (engulfing(c, j) === d) return "engulfing";
  }
  return null;
}

/** The parts of a SMC-HTF-1 setup (for the signal chart): the zone, the CHoCH, the H1 swing taken, the next 4H liquidity. */
export interface HtfParts {
  setup: FixedSetup;
  zone: HtfZone;
  ev: StructEvent;
  swing: Swing;
  /** Nearest recent 4H swing beyond the entry (NaN when none). */
  draw: number;
}

export const smcHtf: Strategy = {
  key: "smc_htf",
  primary: true,
  defaults: { bias: "none", rr_scalp: 2, rr_normal: 3, sl_buffer_atr: 0.1, kinds: "all", reject: "none" },
  vote: (ctx: Ctx): Vote => ({ dir: ctx.cx < 0 ? 0 : (ctx.C.st.trend[ctx.cx] as -1 | 0 | 1) }),
  setup: (ctx: Ctx, p: Params): FixedSetup | null => htfSetup(ctx, p)?.setup ?? null,
};

/** SMC-HTF-1 on the newest entry candle of ctx, with the parts it was built from (null when no setup). */
export function htfSetup(ctx: Ctx, p: Params): HtfParts | null {
  const E = ctx.E, c = E.c, i = ctx.i;
  const kind = c.tf === "M5" ? "SCALP" : c.tf === "M15" ? "NORMAL" : null;
  if (!kind || ctx.cx < 3 || ctx.s < 0) return null;
  const ev = E.st.eventAt[i];
  if (!ev || ev.kind !== "CHOCH") return null;
  const dir = ev.dir;
  if (String(p.bias) === "D1" && dailyTrend(ctx) !== dir) return null;
  const C = ctx.C, cx = ctx.cx, h4 = C.c;
  const atr4 = C.atr[cx];
  if (!finite(atr4)) return null;
  const zones = zonesOf(C);
  const obFvg = String(p.kinds ?? "all") === "ob_fvg", withReject = String(p.reject ?? "none") === "candle";
  // Rule 2 (and SMC-HTF-2 rule B): the H1 swing taken, and the rejection seen at the sweep.
  const qualifies = (e: StructEvent, m: number, z: HtfZone) => {
    const swing = inZone(ctx, e, m, z, atr4);
    if (!swing) return null;
    const why = withReject ? rejection(c, e, m, swing) : "";
    return why === null ? null : { swing, why };
  };
  let zone: HtfZone | null = null;
  let rejected = "";
  let taken: Swing | null = null;
  // newest zone first; zones are sorted by k
  let n = zones.length - 1;
  while (n >= 0 && zones[n].k > cx) n--;
  for (; n >= 0 && zones[n].k >= cx - LIFE && !zone; n--) {
    const z = zones[n];
    if (obFvg && z.kind === "BBR/4H") continue;
    const q = z.dir === dir ? qualifies(ev, i, z) : null;
    if (!q) continue;
    let ok = true;
    for (let k = z.k + 1; k <= cx && ok; k++) {
      if (dir === 1 ? h4.c[k] < z.bottom : h4.c[k] > z.top) ok = false; // closed through
      else if (k <= cx - 2 && (dir === 1 ? h4.l[k] <= z.top : h4.h[k] >= z.bottom)) ok = false; // not the first visit
    }
    if (!ok) continue;
    // Only the first qualifying CHoCH after the zone was first touched (touches can only be in the last 2 4H candles).
    const start = Math.max(lowerBound(c.t, h4.t[z.k] + h4.ms), lowerBound(c.t, h4.t[cx - 1]));
    for (let m = start; m < i && ok; m++) {
      const e = E.st.eventAt[m];
      if (e && e.kind === "CHOCH" && e.dir === dir && qualifies(e, m, z)) ok = false;
    }
    if (ok) {
      zone = z;
      taken = q.swing;
      rejected = q.why;
    }
  }
  if (!zone || !taken) return null;
  const atr = atrE(ctx);
  if (!finite(atr)) return null;
  const entry = c.c[i];
  const sl = ev.extreme - dir * num(p, "sl_buffer_atr") * atr;
  const risk = dir * (entry - sl);
  if (!(risk > 0)) return null;
  const rr = num(p, kind === "SCALP" ? "rr_scalp" : "rr_normal");
  let draw = NaN;
  for (const sw of knownSwings(dir === 1 ? C.highs : C.lows, cx, 20)) {
    if (dir * (sw.price - entry) > 0 && !(dir * (sw.price - draw) >= 0)) draw = sw.price;
  }
  if (Number.isFinite(draw) && dir * (draw - entry) < rr * risk) return null;
  const target = entry + dir * rr * risk;
  const setup: FixedSetup = {
    strategy: "smc_htf", dir, type: "market", entry, sl, tp1: target, tp2: target, tp3: null, trigger: entry, expiryBars: 1, fixedRR: rr,
    reasons: [
      `${withReject || obFvg ? SMC_HTF2_VERSION : SMC_HTF_VERSION} ${kind}: first visit of ${zone.kind} ${fmt(zone.bottom)}-${fmt(zone.top)}${String(p.bias) === "D1" ? ", D1 trend agrees" : ""}`,
      `liquidity taken at ${fmt(ev.extreme)} (${dir === 1 ? "below" : "above"} the last H1 swing ${dir === 1 ? "low" : "high"})${rejected ? `, rejection: ${rejected}` : ""}`,
      `${c.tf} CHoCH ${dir === 1 ? "up" : "down"} through ${fmt(ev.level)}, closed`,
      `next 4H liquidity ${Number.isFinite(draw) ? fmt(draw) : "none"}; invalid ${dir === 1 ? "below" : "above"} ${fmt(sl)}`,
    ],
  };
  return { setup, zone, ev, swing: taken, draw };
}
