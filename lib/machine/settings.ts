import { z } from "zod";

/** Machine settings: one row per key in machine_settings. Used by the admin forms and the server checks. */

export const TIMEFRAMES = ["MN", "W1", "D1", "H4", "H1", "M30", "M15", "M5", "M1"] as const;
const timeframe = z.enum(TIMEFRAMES);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const validTimeZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};
const timeZone = z.string().min(3).max(60).refine(validTimeZone);
const num = (min: number, max: number) => z.preprocess((value) => (value === "" || value === null || value === undefined ? undefined : value), z.coerce.number().min(min).max(max));
const optionalNum = (min: number, max: number) => z.preprocess((value) => (value === "" || value === undefined ? null : value), z.coerce.number().min(min).max(max).nullable());

export const SETTING_SCHEMAS = {
  controls: z.object({
    master: z.boolean(), auto: z.boolean(), scanner: z.boolean(), signals: z.boolean(), telegram: z.boolean(), backtesting: z.boolean(),
  }),
  consensus: z.object({ mode: z.enum(["strict", "weighted", "min"]), min_agree: num(1, 20) }),
  risk: z.object({
    min_rr: num(0.5, 20), max_signals_per_day: num(1, 50), atr_period: num(2, 200), sl_atr_min: num(0.05, 20), sl_atr_max: num(0.1, 50),
    max_spread_points: optionalNum(0, 100000), late_entry_atr: num(0, 20), stale_data_seconds: num(5, 86400),
  }).refine((value) => value.sl_atr_max > value.sl_atr_min, { path: ["sl_atr_max"] }),
  news: z.object({
    mode: z.enum(["adaptive", "protection", "both"]),
    impacts: z.array(z.enum(["low", "medium", "high"])).max(3),
    before_minutes: num(0, 1440), after_minutes: num(0, 1440),
  }),
  timeframes: z.object({ context: z.array(timeframe).max(9), setup: z.array(timeframe).max(9), entry: z.array(timeframe).max(9) }),
  sessions: z.object({
    display_tz: timeZone, second_tz: timeZone,
    list: z.array(z.object({ key: z.string().regex(/^[a-z_]{2,20}$/), name: z.string().trim().min(2).max(40), tz: timeZone, start: hhmm, end: hhmm })).min(1).max(8),
  }),
  payments: z.object({ auto_activate: z.boolean() }),
  market_hours: z.object({
    tz: timeZone, open_day: num(0, 6), open_time: hhmm, close_day: num(0, 6), close_time: hhmm, break_start: hhmm.or(z.literal("")), break_end: hhmm.or(z.literal("")),
  }),
};
export type SettingKey = keyof typeof SETTING_SCHEMAS;
export const isSettingKey = (key: string): key is SettingKey => key in SETTING_SCHEMAS;

export type MachineSettings = {
  controls: z.infer<(typeof SETTING_SCHEMAS)["controls"]>;
  consensus: z.infer<(typeof SETTING_SCHEMAS)["consensus"]>;
  risk: z.infer<(typeof SETTING_SCHEMAS)["risk"]>;
  news: z.infer<(typeof SETTING_SCHEMAS)["news"]>;
  timeframes: z.infer<(typeof SETTING_SCHEMAS)["timeframes"]>;
  sessions: z.infer<(typeof SETTING_SCHEMAS)["sessions"]>;
  market_hours: z.infer<(typeof SETTING_SCHEMAS)["market_hours"]>;
  payments: z.infer<(typeof SETTING_SCHEMAS)["payments"]>;
};

/** Used only if a row is missing; the same values the migration inserts. */
export const DEFAULT_SETTINGS: MachineSettings = {
  controls: { master: false, auto: false, scanner: false, signals: false, telegram: false, backtesting: false },
  consensus: { mode: "strict", min_agree: 3 },
  risk: { min_rr: 2, max_signals_per_day: 3, atr_period: 14, sl_atr_min: 0.5, sl_atr_max: 3, max_spread_points: null, late_entry_atr: 0.5, stale_data_seconds: 120 },
  news: { mode: "protection", impacts: ["high"], before_minutes: 30, after_minutes: 30 },
  timeframes: { context: ["D1", "H4"], setup: ["H1", "M15"], entry: ["M5", "M1"] },
  sessions: {
    display_tz: "Africa/Mogadishu", second_tz: "America/New_York",
    list: [
      { key: "asia", name: "Asian (Tokyo)", tz: "Asia/Tokyo", start: "09:00", end: "18:00" },
      { key: "london", name: "London", tz: "Europe/London", start: "08:00", end: "17:00" },
      { key: "newyork", name: "New York", tz: "America/New_York", start: "08:00", end: "17:00" },
    ],
  },
  market_hours: { tz: "America/New_York", open_day: 0, open_time: "18:00", close_day: 5, close_time: "17:00", break_start: "17:00", break_end: "18:00" },
  payments: { auto_activate: false },
};

export function readSettings(rows: { key: string; value: unknown }[] | null): MachineSettings {
  const out = structuredClone(DEFAULT_SETTINGS) as Record<string, unknown>;
  for (const row of rows ?? []) {
    if (!isSettingKey(row.key)) continue;
    const base = (DEFAULT_SETTINGS as Record<string, unknown>)[row.key];
    out[row.key] = row.value && typeof row.value === "object" && !Array.isArray(row.value) ? { ...(base as object), ...(row.value as object) } : base;
  }
  return out as MachineSettings;
}
