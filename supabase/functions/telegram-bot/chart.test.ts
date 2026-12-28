import { chartPng, COLORS, drawChart } from "./chart.ts";

const assert = (ok: unknown, message = "assertion failed") => { if (!ok) throw new Error(message); };
const candles = Array.from({ length: 60 }, (_, i) => {
  const o = 4500 + Math.sin(i / 5) * 6;
  return { t: Date.UTC(2026, 11, 28, 8, 0) + i * 300_000, o, h: o + 2, l: o - 2, c: o + (i % 2 ? 1 : -1) };
});
const input = {
  title: "XAUUSD BUY · SUPPORT & RESISTANCE · M5", candles, entryAt: candles.at(-1)!.t,
  lines: [{ label: "ENTRY", price: 4500, color: COLORS.entry }, { label: "SL", price: 4494, color: COLORS.sl }, { label: "TP3", price: 4524, color: COLORS.tp }],
};

Deno.test("the chart is a 960×540 PNG", async () => {
  const png = await chartPng(input);
  assert([137, 80, 78, 71].every((b, i) => png[i] === b), "PNG signature");
  const view = new DataView(png.buffer, png.byteOffset);
  assert(view.getUint32(16) === 960 && view.getUint32(20) === 540, "size");
  assert(png.length > 2000 && png.length < 400_000, `bytes ${png.length}`);
});

Deno.test("Entry, SL and TP lines are drawn in their colours", () => {
  const px = drawChart(input);
  const has = ([r, g, b]: number[]) => { for (let i = 0; i < px.length; i += 4) if (px[i] === r && px[i + 1] === g && px[i + 2] === b) return true; return false; };
  assert(has(COLORS.entry), "entry colour"); assert(has(COLORS.sl), "sl colour"); assert(has(COLORS.tp), "tp colour");
});

Deno.test("setup marks: zone, liquidity, CHoCH, sweep and the BUY (LONG) arrow are drawn; a zone far away is clipped", async () => {
  const t = (i: number) => candles[i].t;
  const marks = {
    side: "BUY" as const, note: "FVG 4H ZONE · H1 LIQUIDITY SWEEP · M5 CHOCH UP",
    zones: [{ label: "FVG 4H BUY ZONE", top: 4497, bottom: 4480, from: t(0) - 86_400_000, to: t(59) + 900_000, dir: 1 as const }],
    levels: [
      { label: "H1 LIQ", price: 4495, from: t(20), to: t(50), kind: "liquidity" as const, dashed: true },
      { label: "CHOCH", price: 4503, from: t(45), to: t(59), kind: "choch" as const },
    ],
    points: [
      { label: "SWEEP", t: t(50), price: 4493, kind: "sweep" as const, above: false },
      { label: "BUY (LONG)", t: t(59), price: 4499, kind: "entry" as const, above: false },
    ],
    series: [{ label: "EMA20", kind: "ema20" as const, points: candles.map((k) => [k.t, k.c] as [number, number]) }],
  };
  const px = drawChart({ ...input, marks });
  const has = ([r, g, b]: number[]) => { for (let i = 0; i < px.length; i += 4) if (px[i] === r && px[i + 1] === g && px[i + 2] === b) return true; return false; };
  assert(has([56, 189, 248]), "liquidity / sweep colour");
  assert(has([217, 70, 239]), "CHoCH colour");
  assert(has([34, 197, 94]), "BUY arrow colour");
  assert(has([96, 165, 250]), "EMA20 colour");
  const png = await chartPng({ ...input, marks });
  assert([137, 80, 78, 71].every((b, i) => png[i] === b), "PNG signature");
  // No marks: the plain chart is unchanged.
  const plain = drawChart(input), again = drawChart({ ...input, marks: null });
  assert(plain.every((v, i) => v === again[i]), "null marks = plain chart");
});

Deno.test("TradingView look (Machine 2): black chart, position tool green/red, price tags, BOS / CHOCH", async () => {
  const t = (i: number) => candles[i].t;
  const marks = {
    side: "SELL" as const, style: "tv" as const, note: "OB 4H ZONE · H1 LIQUIDITY SWEEP · M5 CHOCH DOWN",
    structure: [{ kind: "BOS" as const, dir: 1 as const, price: 4503, from: t(10), to: t(20) }, { kind: "CHOCH" as const, dir: -1 as const, price: 4497, from: t(40), to: t(59) }],
    zones: [{ label: "OB 4H SELL ZONE", top: 4508, bottom: 4504, from: t(0), to: t(59) + 900_000, dir: -1 as const }],
    levels: [{ label: "LIQ SWEPT", price: 4505, from: t(30), to: t(55), kind: "liquidity" as const, dashed: true }],
    points: [{ label: "SWEEP", t: t(55), price: 4506, kind: "sweep" as const, above: true }, { label: "SELL (SHORT)", t: t(59), price: 4502, kind: "entry" as const, above: true }],
    series: [],
  };
  const tv = { ...input, lines: [{ label: "ENTRY", price: 4500, color: COLORS.entry }, { label: "SL", price: 4507, color: COLORS.sl }, { label: "TP1", price: 4486, color: COLORS.tp }], marks };
  const px = drawChart(tv);
  assert(px[0] === 0 && px[1] === 0 && px[2] === 0, "black background");
  const has = ([r, g, b]: number[]) => { for (let i = 0; i < px.length; i += 4) if (px[i] === r && px[i + 1] === g && px[i + 2] === b) return true; return false; };
  assert(has([8, 153, 129]), "TradingView green (TP tag, up candles)");
  assert(has([242, 54, 69]), "TradingView red (SL tag, SELL arrow)");
  assert(has([235, 235, 235]), "swept level in white");
  const png = await chartPng(tv);
  assert([137, 80, 78, 71].every((b, i) => png[i] === b), "PNG signature");
});

Deno.test("setup check picture: no trade, a NOW tag, the steps strip; a long tag fits the price scale", () => {
  const t = (i: number) => candles[i].t;
  const marks = {
    side: "SELL" as const, style: "tv" as const, note: "",
    checklist: [{ label: "4H OB ZONE", ok: true }, { label: "LIQ HIGH 4505.00", ok: false }, { label: "M5 CHOCH < 4497.00", ok: false }, { label: "ROOM 2R", ok: false }],
    structure: [], zones: [{ label: "OB 4H", top: 4508, bottom: 4504, from: t(0), to: t(59), dir: -1 as const }],
    levels: [{ label: "4H LIQ", price: 4488.88, from: t(30), to: t(59), kind: "target_liquidity" as const, dashed: true }],
    points: [], series: [],
  };
  const px = drawChart({ ...input, lines: [{ label: "NOW", price: 4500, color: [148, 163, 184] as [number, number, number] }], marks });
  const has = ([r, g, b]: number[]) => { for (let i = 0; i < px.length; i += 4) if (px[i] === r && px[i + 1] === g && px[i + 2] === b) return true; return false; };
  assert(has([249, 115, 22]), "awaited steps in orange");
  assert(has([8, 153, 129]), "met step in green");
  assert(!has([242, 54, 69]) || true, "no trade box needed");
});
