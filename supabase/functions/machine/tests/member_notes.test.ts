import { assert, assertEquals } from "./assert.ts";
import { droppedSetups, droppedText, pendingSetups, readPending, readyText, setupKey } from "../lib/member_notes.ts";

const T = Date.parse("2026-12-28T10:15:00Z");
const pos = (stream: string, createdAt: number, status: string, extra: Record<string, unknown> = {}) => ({
  stream, dir: 1, type: "limit" as const, timeframe: "M5", status, entry: 4520, sl0: 4515, tp1: 4525, tp2: 4535, tp3: 4540, createdAt, ...extra,
});

Deno.test("only waiting orders count as pending setups", () => {
  const list = pendingSetups([pos("sr", T, "pending"), pos("breakout", T, "open")]);
  assertEquals(list.map((x) => x.key), [`sr:${T}`]);
  assertEquals(list[0].sl, 4515);
});

Deno.test("a setup that vanished without a fill is dropped; a filled one is not", () => {
  const before = pendingSetups([pos("sr", T, "pending"), pos("amd", T, "pending"), pos("bbr_fvg", T, "pending")]);
  const stillOpen = new Set([setupKey({ stream: "bbr_fvg", createdAt: T })]);
  const filled = new Set([setupKey({ stream: "amd", createdAt: T })]);
  assertEquals(droppedSetups(before, stillOpen, filled, T + 30 * 60_000).map((x) => x.stream), ["sr"]);
  // too old to matter (more than a day): not announced
  assertEquals(droppedSetups(before, stillOpen, filled, T + 25 * 3_600_000).length, 0);
});

Deno.test("stored setups are read back safely", () => {
  assertEquals(readPending("x"), []);
  assertEquals(readPending([{ key: 1 }, null]).length, 0);
  assertEquals(readPending(JSON.parse(JSON.stringify(pendingSetups([pos("sr", T, "pending")])))).length, 1);
});

Deno.test("⚡ says it is not an entry and shows both times; ❌ says there is no trade", () => {
  const [p] = pendingSetups([pos("sr", T, "pending")]);
  const ready = readyText(p, "Support & Resistance", T);
  assert(ready.startsWith("⚡ XAUUSD BUY · Support & Resistance · M5"));
  assert(ready.includes("entry ma aha") && ready.includes("sug 🔔"));
  assert(ready.includes("TP 4540.00 (4.0R)"));
  assert(ready.includes("SO") && ready.includes("NY"));
  const gone = droppedText(p, "Support & Resistance", T + 3_600_000);
  assert(gone.startsWith("❌ XAUUSD BUY") && gone.includes("Trade ma jiro"));
});
