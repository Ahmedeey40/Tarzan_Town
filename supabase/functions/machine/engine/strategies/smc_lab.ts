// Machine 2 research: five SMC models (docs/machine/strategy-smc-lab.md), rules fixed before testing.
// Shared frame: H4 and D1 order flow (last structure break) agree; SCALP = M30 entries, 2R; NORMAL = H1 entries, 3R;
// external liquidity against the trade must be at least the target away. Param `model`: 1-5.
import { knownSwings } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import { orderBlock, type StructEvent } from "../structure.ts";
import type { FixedSetup } from "../trade.ts";
import type { Dir, Params, Vote } from "../types.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";
import { nearestLiquidity } from "./tsc.ts";

export const SMC_LAB_VERSION = "SMC-LAB-1";
const NAMES = ["", "SWEEP-MSS-FVG", "OB-OTE", "SFP-EXTERNAL", "ASIA-SWEEP-MSS", "BREAKER-RETEST"];

type Draft = { type: "limit" | "market"; entry: number; sl: number; expiryBars: number; reasons: string[] };

function sweepMssFvg(ctx: Ctx, dir: Dir, buf: number): Draft | null {
  const E = ctx.E, c = E.c, i = ctx.i;
  const ev = E.st.eventAt[i];
  if (!ev || ev.dir !== dir || i < 31) return null;
  let j = -1;
  for (let k = i - 1; k >= i - 10 && j < 0; k--) {
    let edge = dir === 1 ? Infinity : -Infinity;
    for (let m = k - 20; m < k; m++) edge = dir === 1 ? Math.min(edge, c.l[m]) : Math.max(edge, c.h[m]);
    const swept = dir === 1 ? c.l[k] < edge && c.c[k] > edge : c.h[k] > edge && c.c[k] < edge;
    const legFromSweep = dir === 1 ? ev.extreme <= c.l[k] : ev.extreme >= c.h[k];
    if (swept && legFromSweep) j = k;
  }
  if (j < 0) return null;
  let gap: { top: number; bottom: number } | null = null;
  for (let g = E.gapFrom[j + 1]; g < E.gaps.length && E.gaps[g].i <= i; g++) if (E.gaps[g].dir === dir) gap = E.gaps[g];
  if (!gap) return null;
  const entry = (gap.top + gap.bottom) / 2;
  if (!(dir * (c.c[i] - entry) > 0)) return null;
  const sl = (dir === 1 ? c.l[j] : c.h[j]) - dir * buf * atrE(ctx);
  return { type: "limit", entry, sl, expiryBars: 6, reasons: [`liquidity swept at ${fmt(dir === 1 ? c.l[j] : c.h[j])}`, `${ev.kind} ${dir === 1 ? "up" : "down"} through ${fmt(ev.level)}`, `limit at the FVG middle ${fmt(entry)}`] };
}

function obOte(ctx: Ctx, dir: Dir, buf: number): Draft | null {
  const E = ctx.E, c = E.c, i = ctx.i;
  const ev = E.st.eventAt[i];
  if (!ev || ev.dir !== dir || ev.kind !== "BOS") return null;
  let far = ev.extreme;
  for (let k = ev.extremeK; k <= i; k++) far = dir === 1 ? Math.max(far, c.h[k]) : Math.min(far, c.l[k]);
  const range = Math.abs(far - ev.extreme);
  if (!(range > 0)) return null;
  const at = (f: number) => far - dir * f * range;
  const z618 = at(0.618), z786 = at(0.786), entry = at(0.705);
  const ob = orderBlock(c, ev);
  if (!ob) return null;
  const overlap = dir === 1 ? ob.top >= z786 && ob.bottom <= z618 : ob.bottom <= z786 && ob.top >= z618;
  if (!overlap) return null;
  const sl = ev.extreme - dir * buf * atrE(ctx);
  return { type: "limit", entry, sl, expiryBars: 12, reasons: [`BOS ${dir === 1 ? "up" : "down"} through ${fmt(ev.level)}`, `order block ${fmt(ob.bottom)}-${fmt(ob.top)} inside the OTE zone`, `limit at 70.5% ${fmt(entry)}`] };
}

function sfpExternal(ctx: Ctx, dir: Dir, buf: number): Draft | null {
  const c = ctx.E.c, i = ctx.i;
  const swing = knownSwings(dir === 1 ? ctx.S.lows : ctx.S.highs, ctx.s, 1)[0];
  const levels = [swing?.price ?? NaN, dir === 1 ? ctx.day.pdl : ctx.day.pdh].filter(Number.isFinite);
  const hit = levels.find((lvl) => (dir === 1 ? c.l[i] < lvl && c.c[i] > lvl : c.h[i] > lvl && c.c[i] < lvl));
  if (hit === undefined) return null;
  const sl = (dir === 1 ? c.l[i] : c.h[i]) - dir * buf * atrE(ctx);
  return { type: "market", entry: c.c[i], sl, expiryBars: 1, reasons: [`swing failure at external liquidity ${fmt(hit)}`] };
}

function asiaSweepMss(ctx: Ctx, dir: Dir, buf: number): Draft | null {
  const E = ctx.E, c = E.c, i = ctx.i, d = ctx.day;
  if (!ctx.sessions.includes("london") || !d.asiaDone || d.asiaEndI < 0 || d.asiaEndI > i) return null;
  const edge = dir === 1 ? d.asiaLow : d.asiaHigh;
  if (!Number.isFinite(edge)) return null;
  let far = dir === 1 ? Infinity : -Infinity;
  for (let k = d.asiaEndI; k <= i; k++) far = dir === 1 ? Math.min(far, c.l[k]) : Math.max(far, c.h[k]);
  if (!(dir === 1 ? far < edge : far > edge)) return null;
  const ev = E.st.eventAt[i];
  if (!ev || ev.dir !== dir || !(dir === 1 ? c.c[i] > edge : c.c[i] < edge)) return null;
  const sl = far - dir * buf * atrE(ctx);
  return { type: "market", entry: c.c[i], sl, expiryBars: 1, reasons: [`Asian ${dir === 1 ? "low" : "high"} ${fmt(edge)} swept`, `${ev.kind} back ${dir === 1 ? "up" : "down"} in London`] };
}

function breakerRetest(ctx: Ctx, dir: Dir, buf: number): Draft | null {
  const E = ctx.E, c = E.c, i = ctx.i;
  let ev: StructEvent | undefined, k = -1;
  for (let m = i - 1; m >= Math.max(0, i - 20) && !ev; m--) {
    const e = E.st.eventAt[m];
    if (e && e.kind === "CHOCH" && e.dir === dir) { ev = e; k = m; }
  }
  if (!ev) return null;
  const atr = atrE(ctx), level = ev.level;
  const retest = (m: number) => (dir === 1 ? c.l[m] <= level + 0.1 * atr && c.c[m] > level && c.c[m] > c.o[m] : c.h[m] >= level - 0.1 * atr && c.c[m] < level && c.c[m] < c.o[m]);
  if (!retest(i)) return null;
  for (let m = k + 1; m < i; m++) {
    if (dir === 1 ? c.c[m] < level : c.c[m] > level) return null; // the breaker failed
    if (retest(m)) return null; // only the first retest
  }
  const sl = (dir === 1 ? c.l[i] : c.h[i]) - dir * buf * atr;
  return { type: "market", entry: c.c[i], sl, expiryBars: 1, reasons: [`CHOCH level ${fmt(level)} retested as a breaker`] };
}

const MODELS = [null, sweepMssFvg, obOte, sfpExternal, asiaSweepMss, breakerRetest];

export const smcLab: Strategy = {
  key: "smc_lab",
  primary: true,
  defaults: { model: 1, sl_buffer_atr: 0.1, rr_scalp: 2, rr_normal: 3 },
  vote(ctx): Vote {
    if (ctx.s < 0 || ctx.cx < 0) return { dir: 0 };
    const s = ctx.S.st.trend[ctx.s];
    return s !== 0 && s === ctx.C.st.trend[ctx.cx] ? { dir: s as Dir } : { dir: 0 };
  },
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    const kind = ctx.E.c.tf === "M30" ? "SCALP" : ctx.E.c.tf === "H1" ? "NORMAL" : null;
    if (!kind || ctx.s < 0 || ctx.cx < 0) return null;
    const dir = ctx.S.st.trend[ctx.s] as Dir | 0;
    if (!dir || ctx.C.st.trend[ctx.cx] !== dir) return null;
    const model = num(p, "model");
    const build = MODELS[model];
    if (!build || !finite(atrE(ctx))) return null;
    const draft = build(ctx, dir, num(p, "sl_buffer_atr"));
    if (!draft) return null;
    const risk = dir * (draft.entry - draft.sl);
    if (!(risk > 0)) return null;
    const rr = num(p, kind === "SCALP" ? "rr_scalp" : "rr_normal");
    const liq = nearestLiquidity(ctx, dir, draft.entry);
    const room = Number.isFinite(liq) ? dir * (liq - draft.entry) / risk : Infinity;
    if (room < rr) return null;
    const target = draft.entry + dir * rr * risk;
    return {
      strategy: "smc_lab", dir, type: draft.type, entry: draft.entry, sl: draft.sl, tp1: target, tp2: target, tp3: null,
      trigger: draft.type === "market" ? draft.entry : ctx.E.c.c[ctx.i], expiryBars: draft.expiryBars, fixedRR: rr,
      reasons: [`${SMC_LAB_VERSION} ${NAMES[model]} ${kind}: H4 and D1 order flow ${dir === 1 ? "bullish" : "bearish"}`, ...draft.reasons, `invalid ${dir === 1 ? "below" : "above"} ${fmt(draft.sl)}`],
    };
  },
};
