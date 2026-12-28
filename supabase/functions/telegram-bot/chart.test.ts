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
