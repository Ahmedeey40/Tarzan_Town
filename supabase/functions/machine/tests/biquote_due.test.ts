import { assertEquals } from "./assert.ts";
import { dueTimeframes } from "../lib/biquote.ts";

const at = (h: number, m: number) => new Date(Date.UTC(2026, 11, 28, h, m, 1));

Deno.test("M5 is asked again 1 and 2 minutes after each close, H1 after each quarter", () => {
  assertEquals(dueTimeframes(at(7, 40)), ["M1", "M5", "M15", "M30"]);
  assertEquals(dueTimeframes(at(7, 41)), ["M1", "M5", "M15", "M30"]);
  assertEquals(dueTimeframes(at(7, 42)), ["M1", "M5", "M15", "M30"]);
  assertEquals(dueTimeframes(at(7, 43)), ["M1"]);
  assertEquals(dueTimeframes(at(7, 45)), ["M1", "M5", "M15", "M30", "H1", "H4", "D1"]);
  assertEquals(dueTimeframes(at(7, 47)), ["M1", "M5", "M15", "M30", "H1", "H4", "D1"]);
  assertEquals(dueTimeframes(at(7, 48)), ["M1"]);
});
