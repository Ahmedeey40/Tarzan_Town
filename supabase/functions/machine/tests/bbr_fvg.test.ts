// deno test tests/bbr_fvg.test.ts   (synthetic candles, no data files needed)
import { signals } from "../engine/strategies/bbr_fvg.ts";
import { shapeSetup } from "../engine/trade.ts";
import { DEFAULT_TRADE, type Candles } from "../engine/types.ts";
import { assert } from "./assert.ts";

function random(n: number): Candles {
  let seed = 7, price = 2000;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const c: Candles = { tf: "M5", ms: 300_000, t: [], o: [], h: [], l: [], c: [], v: [], sp: [] };
  for (let i = 0; i < n; i++) {
    const open = price;
    price += (rnd() - 0.5) * 4 + Math.sin(i / 300);
    c.t.push(Date.UTC(2026, 0, 5) + i * 300_000);
    c.o.push(open); c.c.push(price);
    c.h.push(Math.max(open, price) + rnd() * 2); c.l.push(Math.min(open, price) - rnd() * 2);
    c.v.push(0); c.sp.push(0);
  }
  return c;
}
const cut = (c: Candles, n: number): Candles => ({ ...c, t: c.t.slice(0, n), o: c.o.slice(0, n), h: c.h.slice(0, n), l: c.l.slice(0, n), c: c.c.slice(0, n), v: c.v.slice(0, n), sp: c.sp.slice(0, n) });

Deno.test("bbr_fvg: signals exist, do not look ahead, and the stop is on the right side", () => {
  const all = random(30_000);
  const full = [...signals(all)];
  assert(full.length > 0, "no signals on synthetic data");
  for (const n of [5_000, 12_345, 22_000]) {
    const part = JSON.stringify([...signals(cut(all, n))].sort((a, b) => a[0] - b[0]));
    const same = JSON.stringify(full.filter(([i]) => i < n).sort((a, b) => a[0] - b[0]));
    assert(part === same, `look-ahead at ${n}`);
  }
  for (const [, list] of full) for (const s of list) assert(s.dir * (s.entry - s.sl) > 0, "stop on the wrong side");
});

Deno.test("bbr_fvg: fixed R target ignores trade management", () => {
  const s = shapeSetup({ strategy: "bbr_fvg", dir: -1, type: "limit", entry: 100, sl: 102, tp1: 0, tp2: 0, tp3: null, trigger: 100, expiryBars: 10, fixedRR: 3, reasons: [] }, DEFAULT_TRADE);
  assert(s.tp1 === 94 && s.tp3 === null, "wrong targets");
});
