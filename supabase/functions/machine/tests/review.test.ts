import { assert, assertEquals } from "./assert.ts";
import { reviewMinutes, reviewNeeded } from "../lib/review.ts";

const base = { min_rr: 3, max_cost_r: 0.05 };
const clear = { stream: "sr", strategies: ["sr"], risk: 10, tp2Distance: 35, entryCost: 0.2 };

Deno.test("auto (the default) never asks the admins", () => {
  assertEquals(reviewNeeded(base, { ...clear, entryCost: 0.49, tp2Distance: 30 }).needed, false);
});

Deno.test("all asks for every signal", () => {
  assert(reviewNeeded({ ...base, review_mode: "all" }, clear).needed);
});

Deno.test("doubtful asks only for listed strategies, costs near the limit or RR near the minimum", () => {
  const s = { ...base, review_mode: "doubtful" as const, review_strategies: ["amd"] };
  assertEquals(reviewNeeded(s, clear).needed, false);
  assert(reviewNeeded(s, { ...clear, stream: "amd", strategies: ["amd"] }).reasons[0].includes("amd"));
  assert(reviewNeeded(s, { ...clear, entryCost: 0.45 }).reasons[0].includes("Kharashku waa 4.5%"));
  assert(reviewNeeded(s, { ...clear, tp2Distance: 31 }).reasons[0].includes("RR-ku waa 1:3.10"));
});

Deno.test("answer time defaults to 30 minutes and stays sensible", () => {
  assertEquals(reviewMinutes(base), 30);
  assertEquals(reviewMinutes({ ...base, review_minutes: 15 }), 15);
  assertEquals(reviewMinutes({ ...base, review_minutes: 0 }), 30);
});
