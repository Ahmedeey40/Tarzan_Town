// ⚡ / 🔔 / ❌ for the people who receive signals (SignalNest style).
// ⚡ a setup is ready and its order is waiting: not an entry yet. 🔔 the entry itself (the signal, sent by the
// Telegram bot). ❌ a setup announced with ⚡ was dropped before its entry (expired, stop traded first, or replaced).

import { twoZones } from "./alerts.ts";

export type PendingSetup = {
  key: string; stream: string; dir: 1 | -1; type: "limit" | "market"; timeframe: string;
  entry: number; sl: number; tp1: number; tp2: number | null; tp3: number | null; createdAt: number;
};

type PositionLike = {
  stream: string; dir: number; type: "limit" | "market"; timeframe: string; status: string;
  entry: number; sl0: number; tp1: number; tp2?: number | null; tp3?: number | null; createdAt: number;
};

export const setupKey = (p: { stream: string; createdAt: number }) => `${p.stream}:${p.createdAt}`;

export function pendingSetups(open: PositionLike[]): PendingSetup[] {
  return open.filter((p) => p.status === "pending").map((p) => ({
    key: setupKey(p), stream: p.stream, dir: p.dir === 1 ? 1 : -1, type: p.type, timeframe: p.timeframe,
    entry: p.entry, sl: p.sl0, tp1: p.tp1, tp2: p.tp2 ?? null, tp3: p.tp3 ?? null, createdAt: p.createdAt,
  }));
}

/** Read what the last scan stored; anything malformed is ignored. */
export function readPending(value: unknown): PendingSetup[] {
  if (!Array.isArray(value)) return [];
  return value.filter((x): x is PendingSetup => !!x && typeof x === "object" && typeof (x as PendingSetup).key === "string"
    && typeof (x as PendingSetup).entry === "number" && typeof (x as PendingSetup).createdAt === "number");
}

/** Setups that were waiting at the last scan and are gone now without having been filled. */
export function droppedSetups(previous: PendingSetup[], stillOpen: Set<string>, filled: Set<string>, now: number, maxAgeMs = 24 * 3_600_000): PendingSetup[] {
  return previous.filter((p) => !stillOpen.has(p.key) && !filled.has(p.key) && now - p.createdAt <= maxAgeMs);
}

const px = (value: number) => value.toFixed(2);
const rr = (p: PendingSetup, target: number | null) => {
  const risk = Math.abs(p.entry - p.sl);
  return target === null || !(risk > 0) ? null : Math.abs(target - p.entry) / risk;
};

export function readyText(p: PendingSetup, strategyName: string, at: number): string {
  const side = p.dir === 1 ? "BUY" : "SELL";
  const finalTarget = p.tp3 ?? p.tp2 ?? p.tp1;
  const finalRr = rr(p, finalTarget);
  return [
    `⚡ XAUUSD ${side} · ${strategyName} · ${p.timeframe}`,
    `Setup wuu diyaar yahay, entry-ga ayaa la sugayaa (${p.type === "limit" ? "limit" : "candle-ka xiga"}).`,
    `Entry ${px(p.entry)} · SL ${px(p.sl)} · TP ${px(finalTarget)}${finalRr ? ` (${finalRr.toFixed(1)}R)` : ""}`,
    "⚡ entry ma aha. Weli ha gelin: sug 🔔.",
    twoZones(at),
  ].join("\n");
}

export function droppedText(p: PendingSetup, strategyName: string, at: number): string {
  const side = p.dir === 1 ? "BUY" : "SELL";
  return [
    `❌ XAUUSD ${side} · ${strategyName} · ${p.timeframe}`,
    `Setup-kii ⚡ ee ${twoZones(p.createdAt)} entry ma gaarin, waa la joojiyey. Trade ma jiro.`,
    twoZones(at),
  ].join("\n");
}
