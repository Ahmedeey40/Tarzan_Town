// Setup progress (admin /mashin1 /mashin2): replayed candle by candle on the production XAUUSD export, the check must say
// "complete" exactly when the strategy itself fires, and the candle before a setup must already show the levels it needs.
// Uses PROD_DIR (default /home/claude/prod: M5/M30/H1/H4 CSV with t,o,h,l,c,sp); skipped when the export is absent.
import { assert, assertEquals } from "./assert.ts";
import { htfProgress, setupMarks, trendProgress } from "../engine/progress.ts";
import { TF_MS, type Candles, type TF } from "../engine/types.ts";
import { dailyFromHourly, MACHINE2_STREAMS, STREAMS, streamSettings } from "../lib/trend_scanner.ts";
import { SETTINGS } from "./helpers.ts";

const DIR = Deno.env.get("PROD_DIR") ?? "/home/claude/prod";
const exists = (() => { try { Deno.statSync(`${DIR}/M30.csv`); return true; } catch { return false; } })();
const DAY = 86_400_000;

function load(tf: TF, from: number, to: number): Candles {
  const c: Candles = { tf, ms: TF_MS[tf], t: [], o: [], h: [], l: [], c: [], v: [], sp: [] };
  for (const line of Deno.readTextFileSync(`${DIR}/${tf}.csv`).split("\n").slice(1)) {
    if (!line) continue;
    const [t, o, h, l, cl, sp] = line.split(",").map(Number);
    if (t < from || t >= to) continue;
    c.t.push(t); c.o.push(o); c.h.push(h); c.l.push(l); c.c.push(cl); c.v.push(0); c.sp.push(sp || 0);
  }
  return c;
}

/** Candles open in [from, to) (to = a close time: only candles closed by then). */
function cut(c: Candles, from: number, closedBy: number): Candles {
  let a = 0;
  while (a < c.t.length && c.t[a] < from) a++;
  let b = a;
  while (b < c.t.length && c.t[b] + c.ms <= closedBy) b++;
  return { ...c, t: c.t.slice(a, b), o: c.o.slice(a, b), h: c.h.slice(a, b), l: c.l.slice(a, b), c: c.c.slice(a, b), v: c.v.slice(a, b), sp: c.sp.slice(a, b) };
}

for (const stream of STREAMS.filter((s) => s.symbol === "XAUUSD")) {
  Deno.test({ name: `setup progress = strategy: Machine 1 XAUUSD ${stream.tf}`, ignore: !exists, fn: () => {
    const start = Date.parse("2025-02-03T00:00:00Z"), end = Date.parse("2025-04-01T00:00:00Z");
    const entryAll = load(stream.tf, start - 40 * DAY, end), h4 = load("H4", start - 170 * DAY, end), h1 = load("H1", start - 430 * DAY, end);
    const settings = streamSettings(SETTINGS, stream);
    let complete = 0, readyBefore = 0;
    let previous: ReturnType<typeof trendProgress> | null = null;
    for (let i = 0; i < entryAll.t.length; i++) {
      if (entryAll.t[i] < start) continue;
      const closeAt = entryAll.t[i] + entryAll.ms;
      const p = trendProgress(cut(entryAll, closeAt - 30 * DAY, closeAt), cut(h4, closeAt - 160 * DAY, closeAt), dailyFromHourly(cut(h1, closeAt - 420 * DAY, closeAt), closeAt), settings, stream.rr);
      assertEquals(p.total, 4);
      assertEquals(p.at, new Date(closeAt).toISOString());
      assert(p.marks && p.marks.series.length === 2, "every check has its chart (with the averages)");
      assert(p.done === 4 ? Boolean(p.trade) : !p.trade, "the order only when the setup is complete");
      if (p.done === 4) {
        complete++;
        assert(p.wait.startsWith("Setup-ku wuu dhamaystirmay"), p.wait);
        const marks = setupMarks("trend_pullback", cut(entryAll, closeAt - 30 * DAY, closeAt), cut(h4, closeAt - 160 * DAY, closeAt), dailyFromHourly(cut(h1, closeAt - 420 * DAY, closeAt), closeAt), settings, stream.rr);
        assert(marks && marks.side === p.side, "chart marks for every setup, same side");
        assertEquals(marks!.points.map((x) => x.kind).sort().join(","), "entry,pullback");
        assertEquals(marks!.levels.map((x) => x.label).join(","), "BREAK");
        assertEquals(marks!.series.map((x) => x.label).join(","), "EMA20,EMA50");
        assert(marks!.points.find((x) => x.kind === "entry")!.t === entryAll.t[i], "entry mark on the setup candle");
        // One candle earlier the trend and the pullback were already there (or the trend just turned on this close).
        if (previous && previous.side === p.side && previous.steps[2].ok) readyBefore++;
      } else {
        assert(!p.wait.startsWith("Setup-ku wuu dhamaystirmay"));
      }
      previous = p;
    }
    assert(complete >= 3, `only ${complete} complete setups in the window`);
    assert(readyBefore / complete >= 0.6, `${readyBefore}/${complete} setups had trend + pullback one candle before`);
  } });
}

Deno.test({ name: "setup progress = strategy: Machine 2 XAUUSD M5 SMC-HTF-1", ignore: !exists, fn: () => {
  const stream = MACHINE2_STREAMS[0];
  const start = Date.parse("2025-02-04T00:00:00Z"), end = Date.parse("2025-02-20T00:00:00Z");
  const m5 = load("M5", start - 13 * DAY, end), h1 = load("H1", start - 61 * DAY, end), h4 = load("H4", start - 161 * DAY, end);
  const settings = streamSettings(SETTINGS, stream);
  let complete = 0, zoneBefore = 0, steps = 0;
  let previous: ReturnType<typeof htfProgress> | null = null;
  for (let i = 0; i < m5.t.length; i++) {
    if (m5.t[i] < start) continue;
    const closeAt = m5.t[i] + m5.ms;
    const p = htfProgress(cut(m5, closeAt - 12 * DAY, closeAt), cut(h1, closeAt - 60 * DAY, closeAt), cut(h4, closeAt - 160 * DAY, closeAt), settings, stream.rr);
    assertEquals(p.total, 4);
    assert(p.marks && p.marks.style === "tv", "every check has its chart (TradingView look)");
    if (p.side && p.done < 4) assert(p.marks!.zones.length === 1, "the zone of the check is drawn");
    steps++;
    if (p.done === 4) {
      complete++;
      assert(p.wait.startsWith("Setup-ku wuu dhamaystirmay"), p.wait);
      const marks = setupMarks("smc_htf", cut(m5, closeAt - 12 * DAY, closeAt), cut(h1, closeAt - 60 * DAY, closeAt), cut(h4, closeAt - 160 * DAY, closeAt), settings, stream.rr);
      assert(marks && marks.side === p.side, "chart marks for every setup, same side");
      assertEquals(marks!.style, "tv");
      assert(marks!.zones.length >= 1 && marks!.zones.length <= 2, "4H zone (+ M5 order block)");
      assert(/^(OB|FVG|BBR) 4H$/.test(marks!.zones[0].label), marks!.zones[0].label);
      assert((marks!.checklist ?? []).length === 4 && marks!.checklist!.every((x) => x.ok), "all four steps met on a signal");
      assert((marks!.structure ?? []).some((e) => e.kind === "CHOCH" && e.dir === (p.side === "BUY" ? 1 : -1) && e.to === m5.t[i]), "the entry CHoCH is among the structure breaks");
      assert(["LIQ", "CHOCH"].every((l) => marks!.levels.some((x) => x.label === l)), "liquidity and CHoCH levels");
      assertEquals(marks!.points.map((x) => x.kind).sort().join(","), "entry,sweep");
      if (previous && previous.side === p.side && previous.steps[0].ok) zoneBefore++;
    }
    previous = p;
  }
  // The live scanner test (machine2_scanner.test.ts) sends 5 signals in this window; the strategy finds 6 setups
  // (one is then refused by the shared stop/cost checks), and the progress check reports exactly those 6.
  assertEquals(complete, 6);
  assert(zoneBefore >= 4, `${zoneBefore}/${complete} setups showed their 4H zone one candle before`);
  assert(steps > 1000);
} });
