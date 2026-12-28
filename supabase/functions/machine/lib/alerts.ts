/**
 * Admin Telegram alerts without spam.
 *
 * Before: every change of the machine state sent a message, and the scanner counted as "offline"
 * 3 minutes after each scan although it only scans every 5 minutes, so WARNING and RECOVERED
 * alternated every few minutes (about 80 messages in 4 hours).
 *
 * Now:
 * - A machine problem is announced only after it has lasted CONFIRM_MS; "recovered" only after a
 *   warning was sent and the machine has been healthy for CONFIRM_MS. At most one health message
 *   every HEALTH_GAP_MS.
 * - Market conditions (heavy, range, unusual) are off by default: the session messages carry the market picture
 *   (SignalNest style). With marketNotes on, a condition must last MARKET_CONFIRM_MS, at most one note every MARKET_GAP_MS.
 * - No alerts in the first OPEN_GRACE_MS after the market opens (data needs a few minutes).
 * - When the market closes everything resets quietly, so the next open does not "recover" anything.
 */

export const CONFIRM_MS = 5 * 60_000;
export const HEALTH_GAP_MS = 15 * 60_000;
export const MARKET_CONFIRM_MS = 15 * 60_000;
export const MARKET_GAP_MS = 60 * 60_000;
export const OPEN_GRACE_MS = 15 * 60_000;
/** The scanner works on closed M5 candles: more than two missed scans means it has really stopped. */
export const SCANNER_STALE_MS = 11 * 60_000;

export type HealthIssue = "market_data_warning" | "scanner_warning" | "no_fresh_data";
export type MarketCondition = "normal" | "heavy" | "range" | "unusual";

export type AlertMemory = {
  health: string;
  pending: string | null;
  pending_since: number | null;
  last_health_msg: number | null;
  market: MarketCondition;
  market_pending: MarketCondition | null;
  market_pending_since: number | null;
  last_market_msg: number | null;
  opened_at: number | null;
};

export type AlertInput = { phase: "open" | "break" | "closed"; issues: HealthIssue[]; condition: MarketCondition; now: number; marketNotes?: boolean };
export type AlertMessage = { state_key: string; text: string };

export const EMPTY_MEMORY: AlertMemory = {
  health: "healthy", pending: null, pending_since: null, last_health_msg: null,
  market: "normal", market_pending: null, market_pending_since: null, last_market_msg: null, opened_at: null,
};

/** Read the stored memory; anything missing or of the wrong type falls back to the empty memory. */
export function readMemory(info: unknown): AlertMemory {
  const x = (info && typeof info === "object" ? info : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const cond = (v: unknown): MarketCondition | null => (v === "normal" || v === "heavy" || v === "range" || v === "unusual" ? v : null);
  return {
    health: typeof x.health === "string" ? x.health : "healthy",
    pending: typeof x.pending === "string" ? x.pending : null,
    pending_since: num(x.pending_since),
    last_health_msg: num(x.last_health_msg),
    market: cond(x.market) ?? "normal",
    market_pending: cond(x.market_pending),
    market_pending_since: num(x.market_pending_since),
    last_market_msg: num(x.last_market_msg),
    opened_at: num(x.opened_at),
  };
}

const ISSUE_TEXT: Record<HealthIssue, string> = {
  market_data_warning: "Xogta suuqa (biquote) ma imanayso ama way daahday.",
  scanner_warning: "Scanner-ka XAUUSD wuu istaagay ama khalad ayuu sheegayaa.",
  no_fresh_data: "Candle M5 cusub oo xiran lama helin 10 daqiiqo.",
};

const MARKET_TEXT: Record<MarketCondition, string> = {
  normal: "🟢 <b>XAUUSD</b>: suuqu si caadi ah ayuu u socdaa.",
  heavy: "🌊 <b>XAUUSD</b>: suuqu aad buu u dhaqaaqayaa (ATR-ka 12-kii candle ee u dambeeyey wuu ka badan yahay 1.6 jeer celceliska). Khatarta yaree.",
  unusual: "⚡ <b>XAUUSD</b>: dhaqaaq aan caadi ahayn: candle-kii u dambeeyey wuu ka weyn yahay 2.5 jeer celceliska.",
  range: "😴 <b>XAUUSD</b>: suuqu dhaqaaq ma laha (range). Mashiinku wuu sugayaa.",
};

/** "28 Dec 05:40 SO / 27 Dec 21:40 NY" */
export function twoZones(ms: number): string {
  const part = (tz: string) => {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(ms));
    const get = (t: string) => f.find((p) => p.type === t)?.value ?? "";
    return `${get("day")} ${get("month")} ${get("hour")}:${get("minute")}`;
  };
  return `${part("Africa/Mogadishu")} SO / ${part("America/New_York")} NY`;
}

/** One step of the alert logic: returns the new memory and the messages to send now (usually none). */
export function decideAlerts(previous: AlertMemory, input: AlertInput): { memory: AlertMemory; messages: AlertMessage[] } {
  const { now } = input;
  if (input.phase !== "open") {
    return { memory: { ...previous, health: "healthy", pending: null, pending_since: null, market: "normal", market_pending: null, market_pending_since: null, opened_at: null }, messages: [] };
  }
  const memory: AlertMemory = { ...previous, opened_at: previous.opened_at ?? now };
  if (now - memory.opened_at! < OPEN_GRACE_MS) {
    memory.pending = null; memory.pending_since = null; memory.market_pending = null; memory.market_pending_since = null;
    return { memory, messages: [] };
  }
  const messages: AlertMessage[] = [];
  const time = `🕒 ${twoZones(now)}`;

  // Machine health
  const issues = [...new Set(input.issues)].sort();
  const key = issues.length ? issues.join("+") : "healthy";
  if (key === memory.health) {
    memory.pending = null; memory.pending_since = null;
  } else if (memory.pending !== key) {
    memory.pending = key; memory.pending_since = now;
  } else if (now - (memory.pending_since ?? now) >= CONFIRM_MS && (memory.last_health_msg === null || now - memory.last_health_msg >= HEALTH_GAP_MS)) {
    const text = key === "healthy"
      ? `✅ <b>Tarzan Town · Mashiinka</b>\nWax walba way shaqaynayaan mar kale: xogta suuqa iyo scanner-ka.\n${time}`
      : `⚠️ <b>Tarzan Town · Mashiinka</b>\n${issues.map((i) => `• ${ISSUE_TEXT[i as HealthIssue]}`).join("\n")}\nWaxay socotay ugu yaraan ${Math.round(CONFIRM_MS / 60_000)} daqiiqo.\n${time}`;
    messages.push({ state_key: key, text });
    memory.health = key; memory.pending = null; memory.pending_since = null; memory.last_health_msg = now;
  }

  // Market condition: a separate, slower note. Not while the data itself is missing.
  if (input.marketNotes === true && !issues.includes("no_fresh_data") && !issues.includes("market_data_warning")) {
    const cond = input.condition;
    if (cond === memory.market) {
      memory.market_pending = null; memory.market_pending_since = null;
    } else if (memory.market_pending !== cond) {
      memory.market_pending = cond; memory.market_pending_since = now;
    } else if (now - (memory.market_pending_since ?? now) >= MARKET_CONFIRM_MS && (memory.last_market_msg === null || now - memory.last_market_msg >= MARKET_GAP_MS)) {
      messages.push({ state_key: `market:${cond}`, text: `${MARKET_TEXT[cond]}\n${time}` });
      memory.market = cond; memory.market_pending = null; memory.market_pending_since = null; memory.last_market_msg = now;
    }
  }
  return { memory, messages };
}
