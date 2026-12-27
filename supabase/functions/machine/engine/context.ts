// What the strategies know at the close of entry candle i: the three timeframes, the session and the trading day.
import type { Analysis } from "./analysis.ts";
import { hhmmToMinutes, inWindow, local, tradingDay } from "./time.ts";
import type { Candles, EngineSettings, NewsEvent, Params } from "./types.ts";

export interface DayState {
  day: string;
  high: number;
  low: number;
  pdh: number;
  pdl: number;
  /** Previous trading week and month (liquidity). */
  pwh: number;
  pwl: number;
  pmh: number;
  pml: number;
  asiaHigh: number;
  asiaLow: number;
  /** The Asian session of this trading day is over. */
  asiaDone: boolean;
  /** First entry candle after the Asian session (-1 until then). */
  asiaEndI: number;
}

export interface Ctx {
  i: number;
  /** Close time of candle i (UTC ms): the moment the engine decides. */
  now: number;
  E: Analysis;
  S: Analysis;
  C: Analysis;
  /** Last closed candle of the setup and context timeframes (-1 if none yet). */
  s: number;
  cx: number;
  day: DayState;
  /** Sessions the candle belongs to (by its open time), e.g. ["london", "newyork"]. */
  sessions: string[];
  /** New York local time of the decision. */
  nyMinute: number;
  nyWeekday: number;
  params: Record<string, Params>;
  settings: EngineSettings;
}

/** Keeps the trading-day and Asian-range state while candles are replayed in order. */
export class DayTracker {
  state: DayState = { day: "", high: NaN, low: NaN, pdh: NaN, pdl: NaN, pwh: NaN, pwl: NaN, pmh: NaN, pml: NaN, asiaHigh: NaN, asiaLow: NaN, asiaDone: false, asiaEndI: -1 };

  private windows: { key: string; tz: string; start: number; end: number }[];
  private asiaSeen = false;

  constructor(settings: EngineSettings) {
    this.windows = settings.sessions.list.map((s) => ({ key: s.key, tz: s.tz, start: hhmmToMinutes(s.start), end: hhmmToMinutes(s.end) }));
  }

  sessionsAt(ms: number): string[] {
    const out: string[] = [];
    for (const w of this.windows) {
      const at = local(w.tz, ms);
      // Sessions run Monday to Friday in their own city (Sunday evening in New York is already Monday in Tokyo).
      if (at.weekday === 0 || at.weekday === 6) continue;
      if (inWindow(at.minute, w.start, w.end)) out.push(w.key);
    }
    return out;
  }

  /** Feed closed candle i (open time t, high h, low l). Returns the sessions of the candle. */
  update(i: number, t: number, h: number, l: number): string[] {
    const day = tradingDay(t);
    const s = this.state;
    if (day !== s.day) {
      if (s.day) {
        s.pdh = s.high;
        s.pdl = s.low;
      }
      s.day = day;
      s.high = h;
      s.low = l;
      s.asiaHigh = NaN;
      s.asiaLow = NaN;
      s.asiaDone = false;
      s.asiaEndI = -1;
      this.asiaSeen = false;
    } else {
      if (h > s.high) s.high = h;
      if (l < s.low) s.low = l;
    }
    const sessions = this.sessionsAt(t);
    if (sessions.includes("asia")) {
      if (!s.asiaDone) {
        s.asiaHigh = Number.isNaN(s.asiaHigh) ? h : Math.max(s.asiaHigh, h);
        s.asiaLow = Number.isNaN(s.asiaLow) ? l : Math.min(s.asiaLow, l);
        this.asiaSeen = true;
      }
    } else if (this.asiaSeen && !s.asiaDone) {
      s.asiaDone = true;
      s.asiaEndI = i;
    }
    return sessions;
  }
}

/** Minutes until the weekly close (Friday 17:00 New York by default); Infinity on other days. */
export function minutesToWeeklyClose(settings: EngineSettings, nyWeekday: number, nyMinute: number) {
  // A negative close_day explicitly represents a continuously traded market (e.g. crypto).
  if (settings.market_hours.close_day < 0) return Infinity;
  const close = hhmmToMinutes(settings.market_hours.close_time);
  if (nyWeekday !== settings.market_hours.close_day) return Infinity;
  return close - nyMinute;
}

/** Is a news event of a watched impact inside the protection window around `now`? */
export function newsBlocked(settings: EngineSettings, events: NewsEvent[], now: number): NewsEvent | null {
  if (settings.news.mode === "adaptive" || !events.length) return null;
  const before = settings.news.before_minutes * 60_000;
  const after = settings.news.after_minutes * 60_000;
  for (const event of events) {
    // XAUUSD news protection is focused on USD releases; ignore unrelated currency calendars.
    if (event.country && event.country !== "USD") continue;
    if (!settings.news.impacts.includes(event.impact)) continue;
    if ((event.timeMode ?? "exact") !== "exact") {
      // The provider marks tentative/date-only clocks as placeholders. Conservatively protect
      // the full UTC calendar day rather than pretending the placeholder is an exact release time.
      const dayStart = Math.floor(event.at / 86_400_000) * 86_400_000;
      const dayEnd = dayStart + 86_400_000;
      if (now >= dayStart - before && now <= dayEnd + after) return event;
    } else if (now >= event.at - before && now <= event.at + after) return event;
  }
  return null;
}

export function nyTime(ms: number) {
  const at = local("America/New_York", ms);
  return { minute: at.minute, weekday: at.weekday };
}

/**
 * Previous week and month high/low for every candle of a (higher) timeframe, from its closed candles only.
 * Computed on the context timeframe, whose long warm-up always contains the whole previous month.
 */
export function periodLevels(c: Candles) {
  const n = c.t.length;
  const out = { pwh: new Float64Array(n).fill(NaN), pwl: new Float64Array(n).fill(NaN), pmh: new Float64Array(n).fill(NaN), pml: new Float64Array(n).fill(NaN) };
  const week = { key: "", high: NaN, low: NaN, prevHigh: NaN, prevLow: NaN };
  const month = { key: "", high: NaN, low: NaN, prevHigh: NaN, prevLow: NaN };
  for (let i = 0; i < n; i++) {
    const day = tradingDay(c.t[i]);
    const date = new Date(`${day}T00:00:00Z`);
    const weekKey = new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
    for (const [period, key] of [[week, weekKey], [month, day.slice(0, 7)]] as const) {
      if (period.key !== key) {
        if (period.key) {
          period.prevHigh = period.high;
          period.prevLow = period.low;
        }
        period.key = key;
        period.high = c.h[i];
        period.low = c.l[i];
      } else {
        if (c.h[i] > period.high) period.high = c.h[i];
        if (c.l[i] < period.low) period.low = c.l[i];
      }
    }
    out.pwh[i] = week.prevHigh;
    out.pwl[i] = week.prevLow;
    out.pmh[i] = month.prevHigh;
    out.pml[i] = month.prevLow;
  }
  return out;
}
