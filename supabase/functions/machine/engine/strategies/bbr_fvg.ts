// BBR + FVG retest (XAUUSD M5). Trend -> retrace into a breaker block that has a fair value gap next to it ->
// wick rejection -> small range -> close above the range (break of structure) -> limit order at the range high
// (retest). SL beyond the wick, one target at rr x risk. SELL is the mirror image (prices negated).
// Only outside London and New York hours. Candles are read strictly left to right: no look-ahead.
import type { Ctx } from "../context.ts";
import { local } from "../time.ts";
import type { FixedSetup } from "../trade.ts";
import type { Candles, Dir, Params } from "../types.ts";
import { num, type Strategy } from "./common.ts";

export interface Signal { dir: Dir; entry: number; sl: number }
export interface SetupDiagnostics { dir: Dir; trend: boolean; breaker: boolean; fvg: boolean; wickRejection: boolean; rangeBreak: boolean; waitingBreakout: boolean; waitingRetest: boolean }
interface Zone { hi: number; lo: number; at: number; ob: number; used: boolean }

/** Signals by candle index, for one direction. */
function scan(c: Candles, d: Dir, out: Map<number, Signal[]>, diagnostics?: Map<number, SetupDiagnostics[]>) {
  const o = c.o.map((v) => v * d), cl = c.c.map((v) => v * d);
  const h = d === 1 ? c.h : c.l.map((v) => -v), l = d === 1 ? c.l : c.h.map((v) => -v);
  let atr = 0, bsh = NaN, bsl = NaN, bias = 0, msh = NaN;
  let obs: Zone[] = [], brs: Zone[] = [], fvs: Zone[] = [];
  let state = 0, w = 0, wlow = 0, rhi = -Infinity, level = 0, broke = 0;
  const pivot = (x: number[], k: number, i: number, size: number, sign: 1 | -1) => {
    for (let j = k - size; j <= i; j++) if (sign * x[j] > sign * x[k]) return false;
    return true;
  };
  for (let i = 1; i < c.t.length; i++) {
    const tr = Math.max(h[i] - l[i], Math.abs(h[i] - cl[i - 1]), Math.abs(l[i] - cl[i - 1]));
    atr = atr === 0 ? h[i] - l[i] : atr + (tr - atr) / 14;
    if (i < 24) continue;
    if (pivot(h, i - 10, i, 10, 1)) bsh = h[i - 10];
    if (pivot(l, i - 10, i, 10, -1)) bsl = l[i - 10];
    if (cl[i] > bsh) bias = 1;
    else if (cl[i] < bsl) bias = -1;
    const k = i - 3;
    if (pivot(h, k, i, 3, 1)) {
      msh = h[k];
      for (let j = k; j >= k - 5; j--) {
        if (cl[j] > o[j]) { obs.push({ hi: h[j], lo: l[j], at: j, ob: j, used: false }); break; }
      }
    }
    for (const z of obs) {
      if (!z.used && i - z.at <= 100 && cl[i] > z.hi) { brs.push({ ...z, at: i, used: false }); z.used = true; }
    }
    if (l[i] > h[i - 2]) fvs.push({ hi: l[i], lo: h[i - 2], at: i, ob: i, used: false });
    if (obs.length > 40) obs = obs.slice(-30);
    if (brs.length > 30) brs = brs.slice(-20);
    if (fvs.length > 50) fvs = fvs.slice(-40);

    if (state === 1) {
      if (cl[i] < wlow) state = 0;
      else if (i - w <= 5) rhi = Math.max(rhi, h[i]);
      else if (i - w > 30) state = 0;
      else if (cl[i] > Math.max(rhi, level)) {
        const sl = wlow - 0.1 * atr;
        if (rhi > sl) {
          const list = out.get(i) ?? [];
          list.push({ dir: d, entry: rhi * d, sl: sl * d });
          out.set(i, list);
        }
        state = 2;
        broke = i;
      }
    } else if (state === 2 && (i - broke > 10 || l[i] <= rhi)) state = 0;

    if (state === 0 && bias === 1 && h[i] > l[i] && Math.min(o[i], cl[i]) - l[i] >= 0.5 * (h[i] - l[i])) {
      for (let m = brs.length - 1; m >= 0 && state === 0; m--) {
        const b = brs[m];
        if (b.used || i - b.at < 2 || i - b.at > 100) continue;
        for (let j = fvs.length - 1; j >= 0; j--) {
          const f = fvs[j];
          if (i - f.at > 100 || f.at < b.ob || f.at >= i) continue;
          if (Math.max(f.lo - b.hi, b.lo - f.hi, 0) > atr) continue;
          const lo = Math.min(f.lo, b.lo), hi = Math.max(f.hi, b.hi);
          if (l[i] <= hi && l[i] >= lo - atr && cl[i] > lo) {
            state = 1;
            w = i;
            wlow = l[i];
            rhi = -Infinity;
            level = Number.isFinite(msh) ? msh : h[i];
            b.used = true;
            break;
          }
        }
      }
    }
    if (diagnostics) {
      const breaker = brs.some((b) => i - b.at >= 0 && i - b.at <= 100);
      const fvg = brs.some((b) => i - b.at >= 0 && i - b.at <= 100 && fvs.some((f) =>
        i - f.at <= 100 && f.at >= b.ob && f.at < i && Math.max(f.lo - b.hi, b.lo - f.hi, 0) <= atr
      ));
      const rangeBreak = (out.get(i) ?? []).some((signal) => signal.dir === d);
      const row = diagnostics.get(i) ?? [];
      row.push({ dir: d, trend: bias === 1, breaker, fvg, wickRejection: Math.min(o[i], cl[i]) - l[i] >= 0.5 * (h[i] - l[i]), rangeBreak, waitingBreakout: state === 1, waitingRetest: state === 2 });
      diagnostics.set(i, row);
    }
  }
}

/** London or New York, 08:00-17:00 local time. */
export function inMajorSession(ms: number): boolean {
  return ["Europe/London", "America/New_York"].some((zone) => {
    const m = local(zone, ms).minute;
    return m >= 480 && m < 1020;
  });
}

const cache = new WeakMap<Candles, Map<number, Signal[]>>();
export function signals(c: Candles): Map<number, Signal[]> {
  let out = cache.get(c);
  if (!out) {
    out = new Map();
    scan(c, 1, out);
    scan(c, -1, out);
    cache.set(c, out);
  }
  return out;
}

/** Latest closed-candle BBR/FVG stages, computed by the same state machine as the strategy. */
export function setupDiagnostics(c: Candles): SetupDiagnostics[] {
  const out = new Map<number, Signal[]>();
  const states = new Map<number, SetupDiagnostics[]>();
  scan(c, 1, out, states);
  scan(c, -1, out, states);
  return states.get(c.t.length - 1) ?? [];
}

export const bbrFvg: Strategy = {
  key: "bbr_fvg",
  primary: true,
  defaults: { rr: 3, expiry_bars: 10 },
  vote: () => ({ dir: 0 }),
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    if (ctx.E.c.tf !== "M5" || inMajorSession(ctx.now)) return null;
    const s = signals(ctx.E.c).get(ctx.i)?.[0];
    if (!s) return null;
    // The order never waits into London or New York.
    let bars = 0;
    while (bars < num(p, "expiry_bars") && !inMajorSession(ctx.now + bars * ctx.E.c.ms)) bars++;
    const rr = num(p, "rr");
    const tp = s.entry + rr * (s.entry - s.sl);
    return {
      strategy: "bbr_fvg", dir: s.dir, type: "limit", entry: s.entry, sl: s.sl, tp1: tp, tp2: tp, tp3: null,
      trigger: s.entry, expiryBars: bars, fixedRR: rr,
      reasons: ["breaker block + fair value gap", "wick rejection", "range broken", `limit at the retest, target ${rr}R`],
    };
  },
};
