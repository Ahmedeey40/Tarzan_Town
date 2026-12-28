// Setup progress for the admin's Telegram check (/mashin1, /mashin2): which rule of the live strategy is met on the newest
// closed candle (✅) and which is still missing (⏳), with the levels the next candles have to reach. The rules are the
// strategies' own (strategies/trend_pullback.ts, strategies/smc_htf.ts) and the "setup complete" step is the strategy's
// own answer; this file only reports, it never creates a signal. Texts are Somali (the admin's language).
import { analyse, closedIndex, knownSwings, type Analysis } from "./analysis.ts";
import type { Ctx } from "./context.ts";
import { emaTrend, trendPullback } from "./strategies/trend_pullback.ts";
import { htfSetup, smcHtf, zonesOf, type HtfZone } from "./strategies/smc_htf.ts";
import { orderBlock } from "./structure.ts";
import type { Candles, EngineSettings, Params } from "./types.ts";

export interface Step {
  ok: boolean;
  text: string;
}

export interface Progress {
  /** Close time of the candle checked (ISO). */
  at: string;
  tf: string;
  side: "BUY" | "SELL" | null;
  price: number;
  done: number;
  total: number;
  steps: Step[];
  /** What the machine waits for next (or the entry when the setup is complete). */
  wait: string;
  /** The order when the setup is complete. */
  trade?: { entry: number; sl: number; tp: number };
  /** The chart of this check: what is found (zone, sweep, pullback…) and the levels still awaited. */
  marks?: ChartMarks;
}

const f = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "—");
const sideOf = (d: number) => (d === 1 ? "BUY" : d === -1 ? "SELL" : null);
const word = (d: number) => (d === 1 ? "kor ↑" : d === -1 ? "hoos ↓" : "ma cadda");

/** The engine's view at the close of the newest entry candle (the fields these two strategies read). */
function lastCtx(entry: Candles, setup: Candles, context: Candles, settings: EngineSettings, params: Record<string, Params>) {
  const p = settings.risk.atr_period;
  const E = analyse(entry, p), S = analyse(setup, p), C = analyse(context, p);
  const i = entry.t.length - 1;
  const ctx = {
    i, now: entry.t[i] + entry.ms, E, S, C, s: closedIndex(entry, setup)[i], cx: closedIndex(entry, context)[i],
    sessions: [], nyMinute: 0, nyWeekday: 0, params, settings, day: {} as Ctx["day"],
  } as Ctx;
  return ctx;
}

function finish(at: number, tf: string, dir: number, price: number, steps: Step[], wait: string, extra: Pick<Progress, "trade" | "marks"> = {}): Progress {
  return { at: new Date(at).toISOString(), tf, side: sideOf(dir), price, done: steps.filter((s) => s.ok).length, total: steps.length, steps, wait, ...extra };
}

const SHOWN = 70;
const emaSeries = (E: Analysis, i: number): ChartMarks["series"] => {
  const c = E.c, from = Math.max(0, i - SHOWN + 1);
  const one = (label: string, kind: "ema20" | "ema50", values: number[]) => ({
    label, kind, points: values.slice(from, i + 1).map((v, n) => [c.t[from + n], r2(v)] as [number, number]).filter(([, v]) => Number.isFinite(v)),
  });
  return [one("EMA20", "ema20", E.ema20), one("EMA50", "ema50", E.ema50)];
};
const structureOf = (E: Analysis, i: number): NonNullable<ChartMarks["structure"]> =>
  E.st.events.filter((e) => e.i <= i && e.i > i - SHOWN && e.swingK > i - SHOWN).slice(-6)
    .map((e) => ({ kind: e.kind, dir: e.dir, price: r2(e.level), from: E.c.t[e.swingK], to: E.c.t[e.i] }));
const okWord = (ok: boolean) => (ok ? "OK" : "WAIT");

const trendLine = (a: Analysis, k: number) => `${a.c.tf} trend ${word(emaTrend(a, k))} (close ${f(a.c.c[k])} · EMA20 ${f(a.ema20[k])} · EMA50 ${f(a.ema50[k])})`;

/** Machine 1 (TP-1): 1. context trend, 2. setup trend agrees, 3. pullback to the entry EMA20 that held, 4. first break. */
export function trendProgress(entry: Candles, setup: Candles, context: Candles, settings: EngineSettings, rr: number): Progress {
  const p: Params = { ...trendPullback.defaults, rr_scalp: rr, rr_normal: rr };
  const ctx = lastCtx(entry, setup, context, settings, { trend_pullback: p });
  const { E, S, C, i, s, cx } = ctx;
  const c = E.c, tf = c.tf;
  const look = Number(p.look), brk = Number(p.brk);
  const closeAt = c.t[i] + c.ms;
  if (s < 1 || cx < 1 || i < look + brk + 2) return finish(closeAt, tf, 0, c.c[i], [], "Xog ku filan weli ma jirto.");
  const tC = emaTrend(C, cx), tS = emaTrend(S, s);
  const dir = tC !== 0 && tS === tC ? tC : 0;
  const steps: Step[] = [
    { ok: tC !== 0, text: trendLine(C, cx) },
    { ok: dir !== 0, text: trendLine(S, s) + (tC !== 0 && tS !== tC ? ` · ${C.c.tf} kuma raacsana` : "") },
  ];
  const e20 = E.ema20[i], e50 = E.ema50[i];
  const done = trendPullback.setup!(ctx, p);
  if (done) {
    steps.push({ ok: true, text: `Pullback ${tf} EMA20 waa la taabtay, trend-kuna wuu adkaaday` });
    steps.push({ ok: true, text: `Break: ${tf} close ${done.dir === 1 ? ">" : "<"} ${brk}-da candle ee ka horreeyay` });
    return finish(closeAt, tf, done.dir, c.c[i], steps, `Setup-ku wuu dhamaystirmay: ${sideOf(done.dir)} ${f(done.entry)} · SL ${f(done.sl)} · TP ${f(done.tp1)} (${rr}R)`, {
      trade: { entry: r2(done.entry), sl: r2(done.sl), tp: r2(done.tp1) }, marks: setupMarks("trend_pullback", entry, setup, context, settings, rr) ?? undefined,
    });
  }
  const trendNote = `${C.c.tf} ${dirWord(tC)} ${okWord(tC !== 0)} · ${S.c.tf} ${dirWord(tS)} ${okWord(dir !== 0)}`;
  if (!dir) {
    steps.push({ ok: false, text: `Pullback ${tf} EMA20 (~${f(e20)}): wuxuu sugayaa trend isku jihaysan` });
    steps.push({ ok: false, text: `Break ${tf}: wuxuu sugayaa` });
    return finish(closeAt, tf, 0, c.c[i], steps, `${S.c.tf} iyo ${C.c.tf} trend-kooda (EMA20/EMA50) ha isku jihaystaan.`, {
      marks: {
        side: null, style: "tv", note: `${trendNote} · NOT ALIGNED`, zones: [], levels: [], points: [], series: emaSeries(E, i),
        checklist: [
          { label: `${C.c.tf} ${dirWord(tC)}`, ok: tC !== 0 }, { label: `${S.c.tf} ${dirWord(tS)}`, ok: false },
          { label: "PULLBACK EMA20", ok: false }, { label: "BREAK", ok: false },
        ],
      },
    });
  }
  // The next candle's view: the pullback window is the last `look` closed candles, the break is beyond the last `brk`.
  let touched = false, held = true;
  for (let j = i - look + 1; j <= i; j++) {
    if (dir === 1 ? c.l[j] <= E.ema20[j] : c.h[j] >= E.ema20[j]) touched = true;
    if (dir === 1 ? c.c[j] < E.ema50[j] : c.c[j] > E.ema50[j]) held = false;
  }
  let ref = dir === 1 ? -Infinity : Infinity, before = dir === 1 ? -Infinity : Infinity;
  for (let j = i - brk + 1; j <= i; j++) ref = dir === 1 ? Math.max(ref, c.h[j]) : Math.min(ref, c.l[j]);
  for (let j = i - brk; j < i; j++) before = dir === 1 ? Math.max(before, c.h[j]) : Math.min(before, c.l[j]);
  const alreadyBroke = dir === 1 ? c.c[i] > before : c.c[i] < before;
  const side = sideOf(dir)!;
  const beyond = dir === 1 ? "ka sarreeya" : "ka hooseeya";
  const pullText = !touched
    ? `Pullback: ${tf} EMA20 (~${f(e20)}) lama taaban ${look}-kii candle ee u dambeeyay`
    : !held
      ? `Pullback: ${tf} close ayaa ka gudbay EMA50 (~${f(e50)}), trend-ku ma adkaan`
      : `Pullback ${tf} EMA20 waa la taabtay, trend-kuna wuu adkaaday`;
  steps.push({ ok: touched && held, text: pullText });
  steps.push({ ok: false, text: `Break: ${tf} close ${dir === 1 ? ">" : "<"} ${f(ref)} (${dir === 1 ? "high" : "low"}-ga ${brk}-da candle) oo ${beyond} EMA20` });
  const wait = !touched
    ? `Qiimuhu ha ku soo laabto ${tf} EMA20 (~${f(e20)}), ${tf} close-na yuusan ${dir === 1 ? "ka hoosayn" : "ka sarrayn"} EMA50 (~${f(e50)}); kadib ${tf} close ${beyond} ${brk}-da candle ee u dambeeya → ${side} ${rr}R.`
    : !held
      ? `Close ka gudbay EMA50 ayaa ku jira ${look}-ka candle: pullback cusub oo trend-ku adkaado ayaa la sugayaa.`
      : alreadyBroke
        ? `Break-kii ugu horreeyay pullback-kan wuu dhacay: pullback cusub ayaa la sugayaa.`
        : `${tf} close ${beyond} ${f(ref)} (iyo EMA20 ~${f(e20)}) → ${side} ${rr}R.`;
  // The chart of the check: averages, the pullback once it happened, and the level the next close must break.
  const levels: ChartMarks["levels"] = [];
  const points: ChartMarks["points"] = [];
  if (touched) {
    let k = i - look + 1;
    for (let j = i - look + 1; j <= i; j++) if (dir === 1 ? c.l[j] < c.l[k] : c.h[j] > c.h[k]) k = j;
    points.push({ label: held ? "PULLBACK" : "EMA50 BROKEN", t: c.t[k], price: r2(dir === 1 ? c.l[k] : c.h[k]), kind: "pullback", above: dir === -1 });
  }
  const breakReady = touched && held && !alreadyBroke;
  if (breakReady) levels.push({ label: "BREAK", price: r2(ref), from: c.t[i - brk + 1], to: c.t[i] + 6 * c.ms, kind: "wait", dashed: true });
  const marks: ChartMarks = {
    side, style: "tv", note: `${trendNote} · PULLBACK ${okWord(touched && held)} · BREAK WAIT`, zones: [], levels, points, series: emaSeries(E, i),
    checklist: [
      { label: `${C.c.tf} ${dirWord(tC)}`, ok: true }, { label: `${S.c.tf} ${dirWord(tS)}`, ok: true },
      { label: touched ? "PULLBACK EMA20" : `PULLBACK EMA20 ${f(e20)}`, ok: touched && held },
      { label: breakReady ? `CLOSE ${dir === 1 ? ">" : "<"} ${f(ref)}` : "BREAK", ok: false },
    ],
  };
  return finish(closeAt, tf, dir, c.c[i], steps, wait, { marks });
}

/** Last candle of `c` closed by `time` (-1 if none). */
function closedBy(c: Candles, time: number) {
  let lo = 0, hi = c.t.length;
  const x = time - c.ms + 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (c.t[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** First entry candle that opens at or after `time`. */
function firstFrom(c: Candles, time: number) {
  let lo = 0, hi = c.t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (c.t[mid] < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const LIFE = 60;

/** Machine 2 (SMC-HTF-1): 1. fresh 4H zone visited, 2. H1 liquidity taken there, 3. entry CHoCH close, 4. room to the target. */
export function htfProgress(entry: Candles, setup: Candles, context: Candles, settings: EngineSettings, rr: number): Progress {
  const p: Params = { ...smcHtf.defaults, bias: "none", rr_scalp: rr, rr_normal: rr };
  const ctx = lastCtx(entry, setup, context, settings, { smc_htf: p });
  const { E, S, C, i, cx } = ctx;
  const c = E.c, h4 = C.c, tf = c.tf;
  const closeAt = c.t[i] + c.ms, price = c.c[i];
  if (cx < 3 || ctx.s < 0) return finish(closeAt, tf, 0, price, [], "Xog ku filan weli ma jirto.");
  const atr4 = C.atr[cx];
  const done = smcHtf.setup!(ctx, p);
  // Fresh zones, as the strategy reads them: made in the last 60 4H candles, never closed through, first visit only.
  const fresh: (HtfZone & { touched: boolean; dist: number })[] = [];
  for (const z of zonesOf(C)) {
    if (z.k > cx || z.k < cx - LIFE) continue;
    let ok = true, touched = false;
    for (let k = z.k + 1; k <= cx && ok; k++) {
      const touch = z.dir === 1 ? h4.l[k] <= z.top : h4.h[k] >= z.bottom;
      if (z.dir === 1 ? h4.c[k] < z.bottom : h4.c[k] > z.top) ok = false;
      else if (touch && k <= cx - 2) ok = false;
      else if (touch) touched = true;
    }
    // The open 4H candle counts too: price may already be in the zone now.
    const inside = z.dir === 1 ? Math.min(...c.l.slice(firstFrom(c, h4.t[cx] + h4.ms), i + 1)) <= z.top : Math.max(...c.h.slice(firstFrom(c, h4.t[cx] + h4.ms), i + 1)) >= z.bottom;
    if (ok) fresh.push({ ...z, touched: touched || inside, dist: z.dir === 1 ? price - z.top : z.bottom - price });
  }
  const zone = fresh.filter((z) => z.touched).sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist))[0]
    ?? fresh.sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist))[0] ?? null;
  const zoneText = (z: HtfZone) => `${sideOf(z.dir)} ${z.kind} ${f(z.bottom)}–${f(z.top)}`;
  if (done) {
    const steps: Step[] = [
      { ok: true, text: `4H zone: ${done.reasons[0].replace(/^SMC-HTF-1 \w+: /, "")}` },
      { ok: true, text: `Liquidity: ${done.reasons[1]}` },
      { ok: true, text: `${tf} CHoCH ${done.dir === 1 ? "kor" : "hoos"} waa xirmay` },
      { ok: true, text: `Meel bannaan ${rr}R ilaa 4H liquidity` },
    ];
    return finish(closeAt, tf, done.dir, price, steps, `Setup-ku wuu dhamaystirmay: ${sideOf(done.dir)} ${f(done.entry)} · SL ${f(done.sl)} · TP ${f(done.tp1)} (${rr}R)`, {
      trade: { entry: r2(done.entry), sl: r2(done.sl), tp: r2(done.tp1) }, marks: setupMarks("smc_htf", entry, setup, context, settings, rr) ?? undefined,
    });
  }
  if (!zone) {
    const steps: Step[] = [
      { ok: false, text: "4H zone cusub ma jiro: dhammaan waa la isticmaalay ama waa la jebiyay" },
      { ok: false, text: "Liquidity H1: wuxuu sugayaa zone" },
      { ok: false, text: `${tf} CHoCH: wuxuu sugayaa zone` },
      { ok: false, text: `Meel bannaan ${rr}R: entry-ga ayaa la hubiyaa` },
    ];
    return finish(closeAt, tf, 0, price, steps, "Zone 4H cusub ayaa la sugayaa (4H structure break ama FVG cusub).", {
      marks: {
        side: null, style: "tv", structure: structureOf(E, i), note: "NO FRESH 4H ZONE · WAITING", zones: [], levels: [], points: [], series: [],
        checklist: [{ label: "4H ZONE", ok: false }, { label: "LIQUIDITY", ok: false }, { label: `${tf} CHOCH`, ok: false }, { label: `ROOM ${rr}R`, ok: false }],
      },
    });
  }
  const d = zone.dir;
  const side = sideOf(d)!;
  const steps: Step[] = [];
  steps.push(zone.touched
    ? { ok: true, text: `4H zone: ${zoneText(zone)} (booqasho 1aad)` }
    : { ok: false, text: `4H zone: ${zoneText(zone)} lama gaarin (${f(Math.abs(zone.dist))} ${d === 1 ? "hoos" : "kor"})` });
  // Liquidity: the leg's extreme since the zone was reached, beyond the last H1 swing known at that moment.
  const swingNow = knownSwings(d === 1 ? S.lows : S.highs, ctx.s, 1)[0];
  let liquidity = false, legText = "";
  let legPoint: { k: number; price: number; swing: number; swingK: number } | null = null;
  if (zone.touched) {
    const from = Math.max(firstFrom(c, h4.t[zone.k] + h4.ms), firstFrom(c, h4.t[Math.max(0, cx - 1)]));
    let k = -1;
    for (let j = from; j <= i; j++) if (k < 0 || (d === 1 ? c.l[j] < c.l[k] : c.h[j] > c.h[k])) k = j;
    if (k >= 0) {
      const extreme = d === 1 ? c.l[k] : c.h[k];
      const inZone = d === 1 ? extreme <= zone.top && extreme >= zone.bottom - 0.25 * atr4 : extreme >= zone.bottom && extreme <= zone.top + 0.25 * atr4;
      const swing = knownSwings(d === 1 ? S.lows : S.highs, closedBy(S.c, c.t[k]), 1)[0];
      liquidity = inZone && Boolean(swing) && (d === 1 ? extreme < swing.price : extreme > swing.price);
      if (liquidity && swing) legPoint = { k, price: extreme, swing: swing.price, swingK: swing.k };
      const hl = d === 1 ? "low" : "high";
      legText = liquidity && swing
        ? `H1 swing ${hl} ${f(swing.price)} waa la qaaday (${hl} ${f(extreme)})`
        : `H1 swing ${hl} ${swingNow ? f(swingNow.price) : "—"} weli lama qaadin`;
    }
  }
  steps.push({ ok: liquidity, text: zone.touched ? `Liquidity: ${legText}` : `Liquidity: H1 swing ${d === 1 ? "low" : "high"} ${swingNow ? f(swingNow.price) : "—"} ha la qaado (zone-ka dhexdiisa)` });
  // Entry CHoCH: the level whose close flips the entry structure toward the zone's side.
  const trendE = E.st.trend[i];
  const lastSwing = d === 1 ? E.highs[E.st.lastHigh[i]] : E.lows[E.st.lastLow[i]];
  const level = lastSwing && (d === 1 ? !(c.c[i] > lastSwing.price) : !(c.c[i] < lastSwing.price)) ? lastSwing.price : NaN;
  // The CHoCH trigger exists only while the entry structure runs against the trade (a break the other way is a BOS).
  const chochReady = trendE === -d && Number.isFinite(level);
  const chochText = chochReady
    ? `${tf} CHoCH: ${tf} close ${d === 1 ? ">" : "<"} ${f(level)}`
    : `${tf} CHoCH: ${tf} structure-ku marka hore ha u jebiyo ${d === 1 ? "hoos" : "kor"}, kadib CHoCH ${d === 1 ? "kor" : "hoos"}`;
  steps.push({ ok: false, text: chochText });
  steps.push({ ok: false, text: `Meel bannaan ${rr}R ilaa 4H liquidity-ga xiga: entry-ga ayaa la hubiyaa` });
  const wait = !zone.touched
    ? `Qiimuhu ha gaaro ${zoneText(zone)}, ha qaado H1 ${d === 1 ? "low" : "high"} ${swingNow ? f(swingNow.price) : ""}, kadib ${tf} CHoCH ${d === 1 ? "kor" : "hoos"} close → ${side} ${rr}R.`
    : !liquidity
      ? `Zone-ka dhexdiisa qiimuhu ha qaado H1 ${d === 1 ? "low" : "high"} ${swingNow ? f(swingNow.price) : ""}, kadib ${tf} CHoCH close → ${side} ${rr}R.`
      : `${chochText.replace(/^\w+ CHoCH: /, "")} → ${side} ${rr}R.`;
  // The chart of the check: the zone, the liquidity (to take, or swept), the sweep, the CHoCH trigger, the structure.
  const hl = d === 1 ? "LOW" : "HIGH";
  const levels: ChartMarks["levels"] = [];
  const points: ChartMarks["points"] = [];
  if (liquidity && legPoint) {
    levels.push({ label: "LIQ", price: r2(legPoint.swing), from: S.c.t[legPoint.swingK], to: c.t[legPoint.k], kind: "liquidity" });
    points.push({ label: "SWEEP", t: c.t[legPoint.k], price: r2(legPoint.price), kind: "sweep", above: d === -1 });
  } else if (swingNow) {
    levels.push({ label: "LIQ", price: r2(swingNow.price), from: S.c.t[swingNow.k], to: c.t[i] + 6 * c.ms, kind: "wait", dashed: true });
  }
  if (chochReady) {
    levels.push({ label: "CHOCH", price: r2(level), from: c.t[Math.max(0, i - 8)], to: c.t[i] + 6 * c.ms, kind: "wait", dashed: true });
  }
  const marks: ChartMarks = {
    side, style: "tv", structure: structureOf(E, i),
    note: `4H ZONE ${okWord(zone.touched)} · LIQUIDITY ${okWord(liquidity)} · ${tf} CHOCH WAIT`,
    zones: [{ label: `${zone.kind.replace("/4H", "")} 4H`, top: r2(zone.top), bottom: r2(zone.bottom), from: h4.t[zone.k] + h4.ms, to: c.t[i] + 12 * c.ms, dir: zone.dir }],
    levels, points, series: [],
    checklist: [
      { label: `4H ${zone.kind.replace("/4H", "")} ZONE`, ok: zone.touched },
      { label: liquidity ? `LIQ ${hl} SWEPT` : `LIQ ${hl}${swingNow ? " " + f(swingNow.price) : ""}`, ok: liquidity },
      { label: chochReady ? `${tf} CHOCH ${d === 1 ? ">" : "<"} ${f(level)}` : `${tf} CHOCH (WAIT ${d === 1 ? "DOWN" : "UP"} LEG)`, ok: false },
      { label: `ROOM ${rr}R`, ok: false },
    ],
  };
  return finish(closeAt, tf, d, price, steps, wait, { marks });
}

// ---- Signal chart marks ------------------------------------------------------------------------------------------------
// Where the setup was found, for the Telegram picture of a signal: the entry (BUY/LONG or SELL/SHORT), the zone, the
// liquidity taken, the structure break, the pullback and the averages. Times are candle open times (UTC ms).

export interface ChartMarks {
  /** The trade side (null while the trend or the zone gives none yet). */
  side: "BUY" | "SELL" | null;
  /** "tv": the TradingView look (position tool, bos / ChoCh labels), used for Machine 2. */
  style?: "tv";
  /** The setup's steps for the strip under the chart: met (green) or awaited (orange). */
  checklist?: { label: string; ok: boolean }[];
  /** Entry-timeframe structure breaks in view: the broken swing level from the swing to the breaking candle. */
  structure?: { kind: "BOS" | "CHOCH"; dir: 1 | -1; price: number; from: number; to: number }[];
  /** One line under the title: what the setup was made of. */
  note: string;
  zones: { label: string; top: number; bottom: number; from: number; to: number; dir: 1 | -1 }[];
  levels: { label: string; price: number; from: number; to: number; kind: "liquidity" | "choch" | "break" | "target_liquidity" | "wait"; dashed?: boolean }[];
  points: { label: string; t: number; price: number; kind: "entry" | "sweep" | "pullback"; above: boolean }[];
  series: { label: string; kind: "ema20" | "ema50"; points: [number, number][] }[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const dirWord = (d: number) => (d === 1 ? "UP" : d === -1 ? "DOWN" : "FLAT");
const entryPoint = (c: Candles, i: number, dir: 1 | -1) => ({
  label: dir === 1 ? "BUY (LONG)" : "SELL (SHORT)", t: c.t[i], price: r2(dir === 1 ? c.l[i] : c.h[i]), kind: "entry" as const, above: dir === -1,
});

/** Marks of the setup that fires on the newest entry candle (null when the strategy has no setup there). */
export function setupMarks(strategy: string, entry: Candles, setup: Candles, context: Candles, settings: EngineSettings, rr: number, shown = 70): ChartMarks | null {
  if (strategy === "trend_pullback") {
    const p: Params = { ...trendPullback.defaults, rr_scalp: rr, rr_normal: rr };
    const ctx = lastCtx(entry, setup, context, settings, { trend_pullback: p });
    const done = trendPullback.setup!(ctx, p);
    if (!done) return null;
    const { E, S, C, i } = ctx, c = E.c, dir = done.dir;
    const look = Number(p.look), brk = Number(p.brk);
    let k = i;
    for (let j = i - look; j <= i; j++) if (dir === 1 ? c.l[j] < c.l[k] : c.h[j] > c.h[k]) k = j;
    let ref = dir === 1 ? -Infinity : Infinity;
    for (let j = i - brk; j < i; j++) ref = dir === 1 ? Math.max(ref, c.h[j]) : Math.min(ref, c.l[j]);
    const from = Math.max(0, i - shown + 1);
    const series = (label: string, kind: "ema20" | "ema50", values: number[]) => ({
      label, kind, points: values.slice(from, i + 1).map((v, n) => [c.t[from + n], r2(v)] as [number, number]).filter(([, v]) => Number.isFinite(v)),
    });
    return {
      side: dir === 1 ? "BUY" : "SELL", style: "tv",
      note: `${C.c.tf} ${dirWord(emaTrend(C, ctx.cx))} · ${S.c.tf} ${dirWord(emaTrend(S, ctx.s))} · PULLBACK EMA20 · BREAK ${c.tf}`,
      checklist: [
        { label: `${C.c.tf} ${dirWord(emaTrend(C, ctx.cx))}`, ok: true }, { label: `${S.c.tf} ${dirWord(emaTrend(S, ctx.s))}`, ok: true },
        { label: "PULLBACK EMA20", ok: true }, { label: `BREAK ${f(ref)}`, ok: true },
      ],
      zones: [],
      levels: [{ label: "BREAK", price: r2(ref), from: c.t[i - brk], to: c.t[i], kind: "break" }],
      points: [
        { label: "PULLBACK", t: c.t[k], price: r2(dir === 1 ? c.l[k] : c.h[k]), kind: "pullback", above: dir === -1 },
        entryPoint(c, i, dir),
      ],
      series: [series("EMA20", "ema20", E.ema20), series("EMA50", "ema50", E.ema50)],
    };
  }
  if (strategy === "smc_htf") {
    const p: Params = { ...smcHtf.defaults, bias: "none", rr_scalp: rr, rr_normal: rr };
    const ctx = lastCtx(entry, setup, context, settings, { smc_htf: p });
    const parts = htfSetup(ctx, p);
    if (!parts) return null;
    const { E, S, C, i } = ctx, c = E.c, h4 = C.c;
    const { zone, ev, swing, draw } = parts, dir = parts.setup.dir;
    const end = c.t[i];
    const levels: ChartMarks["levels"] = [
      { label: "LIQ", price: r2(swing.price), from: S.c.t[swing.k], to: c.t[ev.extremeK], kind: "liquidity" },
      { label: "CHOCH", price: r2(ev.level), from: c.t[ev.swingK], to: end, kind: "choch" },
    ];
    // The entry-timeframe order block of the CHoCH leg (the OB the reversal left), next to the 4H zone.
    const ob = orderBlock(c, ev);
    const structure = E.st.events.filter((e) => e.i <= i && e.i > i - shown && e.swingK > i - shown).slice(-6)
      .map((e) => ({ kind: e.kind, dir: e.dir, price: r2(e.level), from: c.t[e.swingK], to: c.t[e.i] }));
    if (Number.isFinite(draw)) levels.push({ label: "4H LIQ", price: r2(draw), from: c.t[Math.max(0, i - 24)], to: end + 3 * c.ms, kind: "target_liquidity", dashed: true });
    return {
      side: dir === 1 ? "BUY" : "SELL", style: "tv", structure,
      checklist: [
        { label: `4H ${zone.kind.replace("/4H", "")} ZONE`, ok: true }, { label: `LIQ ${dir === 1 ? "LOW" : "HIGH"} SWEPT`, ok: true },
        { label: `${c.tf} CHOCH`, ok: true }, { label: `ROOM ${rr}R`, ok: true },
      ],
      note: `${zone.kind.replace("/", " ")} ZONE · H1 LIQUIDITY SWEEP · ${c.tf} CHOCH ${dir === 1 ? "UP" : "DOWN"}`,
      zones: [
        { label: `${zone.kind.replace("/4H", "")} 4H`, top: r2(zone.top), bottom: r2(zone.bottom), from: h4.t[zone.k] + h4.ms, to: end + 12 * c.ms, dir: zone.dir },
        ...(ob ? [{ label: `OB ${c.tf}`, top: r2(ob.top), bottom: r2(ob.bottom), from: c.t[ob.k], to: end + 6 * c.ms, dir }] : []),
      ],
      levels,
      points: [
        { label: "SWEEP", t: c.t[ev.extremeK], price: r2(ev.extreme), kind: "sweep", above: dir === -1 },
        entryPoint(c, i, dir),
      ],
      series: [],
    };
  }
  return null;
}
