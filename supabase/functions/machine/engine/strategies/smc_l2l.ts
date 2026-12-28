// SMC-L2L — liquidity to liquidity, Machine 2 research model, XAUUSD only (docs/machine/strategy-smc-l2l.md).
// Rules fixed before testing. Buy (sell is the mirror), closed candles only:
//  1. HTF zones (OB, FVG, BBR) on H4 (param zones "H4") or H1 and H4 ("H1H4"), 60 candles, not closed through.
//  2. Entry timeframe (M5 SCALP / M15 DAY) CHoCH up; its leg low (<= 16 candles old, after the zone exists) lies in the
//     zone (<= 0.25 ATR below its bottom), no close below the bottom since; first such CHoCH per zone only.
//  3. Start pool taken: leg low below a sell-side pool (last 10 H1 swing lows known before it, PDL same day, PWL) and the
//     CHoCH close back above it.
//  4. Target pool: buy-side pools above (H1 and H4 swing highs, PDH, PWH, Asian high). SCALP: first >= 1.5R, capped at
//     4R. DAY: first >= 3R and <= 8R, else no trade.
//  5. Param bias "H4": H4 structure trend agrees; "none": no bias.
//  6. Market entry at the CHoCH close, stop below the leg low - 0.1 x ATR, one target at the pool.
import type { Analysis } from "../analysis.ts";
import { knownSwings } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import type { StructEvent } from "../structure.ts";
import { tradingDay } from "../time.ts";
import type { FixedSetup } from "../trade.ts";
import type { Candles, Dir, Params, Vote } from "../types.ts";
import { atrE, finite, fmt, type Strategy } from "./common.ts";
import { zonesOf, type HtfZone } from "./smc_htf.ts";

export const SMC_L2L_VERSION = "SMC-L2L-1";
const LIFE = 60;
const LEG_MAX = 16;

function lowerBound(t: number[], x: number) {
  let lo = 0, hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
const closedBy = (c: Candles, time: number) => lowerBound(c.t, time - c.ms + 1) - 1;

/** CHoCH events of the entry timeframe, by candle index (for the one-entry-per-zone rule). */
const chochCache = new WeakMap<Candles, number[]>();
function chochIndex(E: Analysis): number[] {
  let list = chochCache.get(E.c);
  if (!list) {
    list = E.st.events.filter((e) => e.kind === "CHOCH").map((e) => e.i);
    chochCache.set(E.c, list);
  }
  return list;
}

/** Rule 2: the CHoCH on entry candle m reverses from inside zone z (of analysis A). */
function fromZone(ctx: Ctx, ev: StructEvent, m: number, z: HtfZone, A: Analysis, atrZ: number): boolean {
  const c = ctx.E.c, d = ev.dir, x = ev.extreme;
  if (ev.dir !== z.dir || m - ev.extremeK > LEG_MAX) return false;
  if (c.t[ev.extremeK] < A.c.t[z.k] + A.c.ms) return false;
  if (d === 1 ? !(x <= z.top && x >= z.bottom - 0.25 * atrZ) : !(x >= z.bottom && x <= z.top + 0.25 * atrZ)) return false;
  for (let j = ev.extremeK; j <= m; j++) if (d === 1 ? c.c[j] < z.bottom : c.c[j] > z.top) return false;
  return true;
}

export const smcL2l: Strategy = {
  key: "smc_l2l",
  primary: true,
  defaults: { zones: "H4", bias: "none", sl_buffer_atr: 0.1, scalp_min_r: 1.5, scalp_cap_r: 4, day_min_r: 3, day_max_r: 8 },
  vote: (ctx: Ctx): Vote => ({ dir: ctx.cx < 0 ? 0 : (ctx.C.st.trend[ctx.cx] as -1 | 0 | 1) }),
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    const E = ctx.E, c = E.c, i = ctx.i;
    const kind = c.tf === "M5" ? "SCALP" : c.tf === "M15" ? "DAY" : null;
    if (!kind || ctx.cx < 3 || ctx.s < 3) return null;
    const ev = E.st.eventAt[i];
    if (!ev || ev.kind !== "CHOCH") return null;
    const dir = ev.dir;
    if (String(p.bias) === "H4" && ctx.C.st.trend[ctx.cx] !== dir) return null;
    // 1-2. a zone the reversal comes from (H4 first, then H1)
    const frames: { A: Analysis; idx: number; tf: string }[] = [{ A: ctx.C, idx: ctx.cx, tf: "4H" }];
    if (String(p.zones) === "H1H4") frames.push({ A: ctx.S, idx: ctx.s, tf: "1H" });
    const events = chochIndex(E);
    let zone: HtfZone | null = null, zoneTf = "";
    for (const { A, idx, tf } of frames) {
      const atrZ = A.atr[idx];
      if (!finite(atrZ)) continue;
      const zones = zonesOf(A);
      let n = zones.length - 1;
      while (n >= 0 && zones[n].k > idx) n--;
      for (; n >= 0 && zones[n].k >= idx - LIFE && !zone; n--) {
        const z = zones[n];
        if (z.dir !== dir || !fromZone(ctx, ev, i, z, A, atrZ)) continue;
        let ok = true;
        for (let k = z.k + 1; k <= idx && ok; k++) if (dir === 1 ? A.c.c[k] < z.bottom : A.c.c[k] > z.top) ok = false;
        if (!ok) continue;
        // one entry per zone: no earlier CHoCH reversed from it
        const from = lowerBound(c.t, A.c.t[z.k] + A.c.ms);
        for (let q = lowerBound(events, from); q < events.length && events[q] < i && ok; q++) {
          const e = E.st.eventAt[events[q]]!;
          if (fromZone(ctx, e, events[q], z, A, atrZ)) ok = false;
        }
        if (ok) { zone = z; zoneTf = tf; }
      }
      if (zone) break;
    }
    if (!zone) return null;
    // 3. start pool taken
    const x = ev.extreme, close = c.c[i];
    const tx = c.t[ev.extremeK];
    const h = closedBy(ctx.S.c, tx);
    const start: { name: string; price: number }[] = knownSwings(dir === 1 ? ctx.S.lows : ctx.S.highs, h, 10).map((s) => ({ name: "H1 swing", price: s.price }));
    if (tradingDay(tx) === ctx.day.day) start.push({ name: dir === 1 ? "PDL" : "PDH", price: dir === 1 ? ctx.day.pdl : ctx.day.pdh });
    start.push({ name: dir === 1 ? "PWL" : "PWH", price: dir === 1 ? ctx.day.pwl : ctx.day.pwh });
    const taken = start.filter((s) => Number.isFinite(s.price) && (dir === 1 ? x < s.price && close > s.price : x > s.price && close < s.price));
    if (!taken.length) return null;
    taken.sort((a, b) => dir * (a.price - b.price)); // the pool nearest the leg extreme first
    // 4. target pool
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    const sl = x - dir * Number(p.sl_buffer_atr) * atr;
    const risk = dir * (close - sl);
    if (!(risk > 0)) return null;
    const pools: { name: string; price: number }[] = [
      ...knownSwings(dir === 1 ? ctx.S.highs : ctx.S.lows, ctx.s, 20).map((s) => ({ name: "H1 swing", price: s.price })),
      ...knownSwings(dir === 1 ? ctx.C.highs : ctx.C.lows, ctx.cx, 20).map((s) => ({ name: "H4 swing", price: s.price })),
      { name: dir === 1 ? "PDH" : "PDL", price: dir === 1 ? ctx.day.pdh : ctx.day.pdl },
      { name: dir === 1 ? "PWH" : "PWL", price: dir === 1 ? ctx.day.pwh : ctx.day.pwl },
    ];
    if (ctx.day.asiaDone) pools.push({ name: dir === 1 ? "Asian high" : "Asian low", price: dir === 1 ? ctx.day.asiaHigh : ctx.day.asiaLow });
    const ahead = pools.filter((q) => Number.isFinite(q.price) && dir * (q.price - close) > 0).map((q) => ({ ...q, r: dir * (q.price - close) / risk }));
    ahead.sort((a, b) => a.r - b.r);
    let target: { name: string; price: number; r: number } | undefined;
    if (kind === "SCALP") {
      const q = ahead.find((a) => a.r >= Number(p.scalp_min_r));
      if (!q) return null;
      target = q.r > Number(p.scalp_cap_r) ? { name: `${Number(p.scalp_cap_r)}R cap (${q.name} beyond)`, price: close + dir * Number(p.scalp_cap_r) * risk, r: Number(p.scalp_cap_r) } : q;
    } else {
      const q = ahead.find((a) => a.r >= Number(p.day_min_r));
      if (!q || q.r > Number(p.day_max_r)) return null;
      target = q;
    }
    const word = dir === 1 ? "buy" : "sell";
    return {
      strategy: "smc_l2l", dir, type: "market", entry: close, sl, tp1: target.price, tp2: target.price, tp3: null, trigger: close, expiryBars: 1,
      fixedRR: target.r,
      reasons: [
        `${SMC_L2L_VERSION} ${kind} ${word}: reversal from ${zone.kind.replace("4H", zoneTf)} ${fmt(zone.bottom)}-${fmt(zone.top)}${String(p.bias) === "H4" ? ", H4 trend agrees" : ""}`,
        `liquidity taken: ${taken[0].name} ${fmt(taken[0].price)} (leg ${dir === 1 ? "low" : "high"} ${fmt(x)})`,
        `${c.tf} CHoCH ${dir === 1 ? "up" : "down"} through ${fmt(ev.level)}, closed`,
        `target liquidity: ${target.name} ${fmt(target.price)} (${target.r.toFixed(2)}R); invalid ${dir === 1 ? "below" : "above"} ${fmt(sl)}`,
      ],
    };
  },
};
