import "server-only";
import type { Locale } from "../i18n";

/** Each machine is its own product with its own admin section. Everything shown comes from the database. */
export type MachineKey = "trend" | "structure" | "news";
export const MACHINE_KEYS: MachineKey[] = ["trend", "structure", "news"];
export const isMachineKey = (key: string): key is MachineKey => (MACHINE_KEYS as string[]).includes(key);

/** Somalia and New York time, always together. */
export const ZONES: [string, string] = ["Africa/Mogadishu", "America/New_York"];

export type SwitchKey = "master" | "xauusd" | "btcusd" | "scalp" | "normal" | "telegram" | "backtesting" | "monitoring" | "forward" | "customer";

export interface StreamDef { key: string; symbol: "XAUUSD" | "BTCUSD"; worker: string; label: string; target: string }

/** The engineering facts of each machine (not settings: the strategy decides them). */
export const MACHINES: Record<MachineKey, {
  number: number;
  /** Pages of this machine's admin section ("" = overview). */
  tabs: ("" | "signals" | "results" | "backtests" | "strategy" | "calendar" | "analysis" | "forward" | "history")[];
  /** Switches that need a validated version before they can be turned ON. */
  needsValidation: SwitchKey[];
  streams: StreamDef[];
  switches: SwitchKey[];
  backtests: { id: string; symbol: "XAUUSD" | "BTCUSD"; timeframes: string[]; from: string | "year"; label: Record<Locale, string> }[];
}> = {
  trend: {
    number: 1,
    tabs: ["", "signals", "results", "backtests", "strategy"],
    needsValidation: ["master"],
    streams: [
      { key: "XAUUSD:SCALP", symbol: "XAUUSD", worker: "signal_scanner", label: "XAUUSD · SCALP · M30", target: "2R" },
      { key: "XAUUSD:NORMAL", symbol: "XAUUSD", worker: "signal_scanner", label: "XAUUSD · NORMAL · H1", target: "3R" },
      { key: "BTCUSD:NORMAL", symbol: "BTCUSD", worker: "crypto_signal_scanner", label: "BTCUSD · NORMAL · H1", target: "4R" },
    ],
    switches: ["master", "xauusd", "btcusd", "scalp", "normal", "telegram", "backtesting"],
    backtests: [
      { id: "xau-full", symbol: "XAUUSD", timeframes: ["M30", "H1"], from: "2017-04-01", label: { so: "XAUUSD · taariikhda oo dhan (2017 →)", en: "XAUUSD · full history (2017 →)", ar: "XAUUSD · كل التاريخ (2017 →)" } },
      { id: "xau-year", symbol: "XAUUSD", timeframes: ["M30", "H1"], from: "year", label: { so: "XAUUSD · 12-kii bilood ee u dambeeyay", en: "XAUUSD · last 12 months", ar: "XAUUSD · آخر 12 شهراً" } },
      { id: "btc-year", symbol: "BTCUSD", timeframes: ["H1"], from: "2026-01-01", label: { so: "BTCUSD · 2026 (xogta BiQuote ee la hayo)", en: "BTCUSD · 2026 (stored BiQuote data)", ar: "BTCUSD · 2026 (بيانات BiQuote المخزنة)" } },
    ],
  },
  structure: {
    number: 2,
    tabs: ["", "signals", "results", "strategy"],
    // Forward test (SMC-HTF-1 SCALP): the machine may run for the admin; customers only once a version is validated.
    needsValidation: ["customer"],
    streams: [{ key: "XAUUSD:SCALP", symbol: "XAUUSD", worker: "structure_scanner", label: "XAUUSD · SCALP · M5", target: "2R" }],
    // Machine 2 trades XAUUSD only (admin, 28 Dec 2026): no BTCUSD switch.
    switches: ["master", "xauusd", "scalp", "normal", "telegram", "customer"],
    backtests: [],
  },
  news: {
    number: 3,
    tabs: ["", "calendar", "analysis", "strategy", "backtests", "forward", "history", "results"],
    // News warnings and 10-minute notices go to customers (admin's choice, 28 Dec 2026); news trades stay admin-only
    // research until a rule passes (machines.switches.customer_trades, not offered here).
    needsValidation: [],
    streams: [],
    switches: ["master", "xauusd", "btcusd", "monitoring", "backtesting", "forward", "customer"],
    backtests: [],
  },
};

export interface MachineRow {
  key: MachineKey;
  product_id: string | null;
  name: Record<string, string>;
  strategy_key: string;
  strategy_version: string;
  validation_status: "research" | "validating" | "validated" | "failed";
  validation: Record<string, unknown>;
  switches: Record<string, boolean>;
  sort: number;
}

type Db = { from: (table: string) => any };

/** The machine's switches, read from where its engine reads them. */
export async function readSwitches(db: Db, machine: MachineRow): Promise<Record<SwitchKey, boolean>> {
  if (machine.key !== "trend") {
    const s = machine.switches ?? {};
    return {
      master: s.master === true, xauusd: s.xauusd !== false, btcusd: s.btcusd !== false, scalp: s.scalp !== false, normal: s.normal !== false,
      telegram: s.telegram !== false, backtesting: s.backtesting === true, monitoring: s.monitoring === true, forward: s.forward === true, customer: s.customer === true,
    };
  }
  const { data } = await db.from("machine_settings").select("key, value").in("key", ["controls", "btc"]);
  const get = (key: string) => (((data ?? []) as { key: string; value: Record<string, unknown> }[]).find((row) => row.key === key)?.value ?? {}) as Record<string, unknown>;
  const c = get("controls"), b = get("btc");
  return {
    master: c.master === true && c.auto === true && c.scanner === true && c.signals === true,
    xauusd: c.xauusd !== false,
    btcusd: b.day_trade_enabled === true && b.visibility === "public" && b.customer_delivery_enabled === true,
    scalp: c.scalp !== false,
    normal: c.normal !== false,
    telegram: c.telegram === true,
    backtesting: c.backtesting === true,
    monitoring: false, forward: false, customer: b.customer_delivery_enabled === true,
  };
}

export async function loadMachines(db: Db): Promise<MachineRow[]> {
  const { data, error } = await db.from("machines").select("*").order("sort");
  if (error) return [];
  return (data ?? []) as MachineRow[];
}

export const machineName = (row: Pick<MachineRow, "name">, locale: Locale) => row.name?.[locale] ?? row.name?.en ?? "";
