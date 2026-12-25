// Tiny assertions (the test machine cannot reach jsr.io).
export function assert(cond: unknown, message = "assertion failed"): asserts cond {
  if (!cond) throw new Error(message);
}
export function assertEquals(actual: unknown, expected: unknown, message?: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(message ?? `expected ${e.slice(0, 300)}\n     got ${a.slice(0, 300)}`);
}
export function assertAlmostEquals(actual: number, expected: number, tolerance = 1e-7) {
  if (!(Math.abs(actual - expected) <= tolerance)) throw new Error(`expected ${expected} ± ${tolerance}, got ${actual}`);
}
