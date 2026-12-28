"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { OctagonX, Plus, Trash2 } from "lucide-react";
import {
  connectNowPayments, connectTelegramBot, createBacktestJob, deleteBacktestJob, emergencyStop, moveBacktestJob, reviewPayment, saveMachineSetting,
  saveStrategyVersion, sendTelegramTest, setMachineRunning, setStrategyEnabled, startMachineBacktest, subscriptionAction, type Result,
} from "@/app/admin/machine/actions";
import { TIMEFRAMES } from "@/lib/machine/settings";
import { HISTORY_START } from "@/lib/machine/strategy-rules";
import { Toggle } from "./inputs";

type L = Record<string, string>;

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<Result | null>(null);
  const run = (job: () => Promise<Result>) => start(async () => { const result = await job(); setState(result); if (result.ok) router.refresh(); });
  return { pending, state, run, setState };
}

const Status = ({ state }: { state: Result | null }) => (state ? <p role="status" className={`text-sm ${state.ok ? "text-emerald-300" : "text-rose-300"}`}>{state.message}</p> : null);

// ---- controls -------------------------------------------------------------------
export function ControlsPanel({ initial, labels }: { initial: Record<string, boolean>; labels: L }) {
  const [value, setValue] = useState(initial);
  const { pending, state, run } = useAction();
  const keys = ["master", "auto", "scanner", "signals", "telegram", "telegram_machine_alerts", "backtesting", "daily_backtest"];
  const flip = (key: string) => {
    const next = { ...value, [key]: !value[key] };
    setValue(next);
    run(() => saveMachineSetting("controls", next));
  };
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        {keys.map((key) => (
          <div key={key} className={`flex items-center justify-between gap-3 rounded-xl border p-4 ${key === "master" ? "border-amber-400/40 bg-amber-400/5 sm:col-span-2" : "border-line bg-surface/60"}`}>
            <span className="text-sm font-medium text-white">{labels[key]}</span>
            <Toggle id={`ctl-${key}`} checked={Boolean(value[key])} onChange={() => flip(key)} label={value[key] ? labels.on : labels.off} />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending} className="btn-danger" onClick={() => { if (window.confirm(labels.confirm)) { setValue(Object.fromEntries(keys.map((key) => [key, false]))); run(() => emergencyStop()); } }}>
          <OctagonX size={16} /> {labels.emergency}
        </button>
        <Status state={state} />
      </div>
    </div>
  );
}

// ---- news protection: one admin switch; policy values remain internal ----------------
export function NewsProtectionControl({ initial, labels }: {
  initial: { mode: "adaptive" | "protection" | "both" };
  labels: { on: string; off: string; enabled: string; disabled: string };
}) {
  const [enabled, setEnabled] = useState(initial.mode !== "adaptive");
  const { pending, state, run } = useAction();
  const flip = (next: boolean) => {
    setEnabled(next);
    run(() => saveMachineSetting("news", {
      mode: next ? "protection" : "adaptive",
      impacts: ["high"],
      before_minutes: 30,
      after_minutes: 30,
    }));
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface/60 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-white">{enabled ? labels.enabled : labels.disabled}</p>
          <p className="mt-1 text-xs text-muted">All calendar rules are managed automatically by the machine.</p>
        </div>
        <Toggle id="news-protection" checked={enabled} onChange={flip} label={pending ? "Saving…" : enabled ? labels.on : labels.off} />
      </div>
      <Status state={state} />
    </div>
  );
}

// ---- generic settings form ---------------------------------------------------------
export type SettingField =
  | { name: string; label: string; type: "number"; step?: number; min?: number; max?: number; optional?: boolean }
  | { name: string; label: string; type: "select"; options: { value: string; label: string }[] }
  | { name: string; label: string; type: "chips"; options: { value: string; label: string }[] }
  | { name: string; label: string; type: "text" | "time" }
  | { name: string; label: string; type: "day"; options: { value: string; label: string }[] };

export function SettingForm({ settingKey, initial, fields, labels }: { settingKey: string; initial: Record<string, unknown>; fields: SettingField[]; labels: L }) {
  const [value, setValue] = useState<Record<string, unknown>>(initial);
  const { pending, state, run } = useAction();
  const set = (name: string, next: unknown) => setValue((current) => ({ ...current, [name]: next }));
  return (
    <form onSubmit={(event) => { event.preventDefault(); run(() => saveMachineSetting(settingKey, value)); }} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => {
          const id = `${settingKey}-${field.name}`;
          const current = value[field.name];
          return (
            <div key={field.name} className={field.type === "chips" ? "sm:col-span-2" : ""}>
              <label htmlFor={id} className="label">{field.label}</label>
              {field.type === "number" && (
                <input id={id} type="number" inputMode="decimal" step={field.step ?? "any"} min={field.min} max={field.max} required={!field.optional}
                  value={current === null || current === undefined ? "" : String(current)} onChange={(event) => set(field.name, event.target.value === "" ? (field.optional ? null : "") : Number(event.target.value))} className="input" />
              )}
              {(field.type === "select" || field.type === "day") && (
                <select id={id} value={String(current ?? "")} onChange={(event) => set(field.name, field.type === "day" ? Number(event.target.value) : event.target.value)} className="input">
                  {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              )}
              {(field.type === "text" || field.type === "time") && (
                <input id={id} type={field.type === "time" ? "time" : "text"} value={String(current ?? "")} onChange={(event) => set(field.name, event.target.value)} className="input" dir="ltr" />
              )}
              {field.type === "chips" && (
                <div id={id} className="flex flex-wrap gap-2">
                  {field.options.map((option) => {
                    const list = (Array.isArray(current) ? current : []) as string[];
                    const on = list.includes(option.value);
                    return (
                      <button key={option.value} type="button" aria-pressed={on} onClick={() => set(field.name, on ? list.filter((item) => item !== option.value) : [...list, option.value])}
                        className={`rounded-lg border px-3 py-1.5 text-sm ${on ? "border-primary-400 bg-primary-500/20 text-white" : "border-line text-slate-400 hover:text-white"}`}>
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn-primary btn-sm">{pending ? labels.saving : labels.save}</button>
        <Status state={state} />
      </div>
    </form>
  );
}

// ---- sessions --------------------------------------------------------------------
type Session = { key: string; name: string; tz: string; start: string; end: string };
export function SessionsForm({ initial, labels }: { initial: { display_tz: string; second_tz: string; list: Session[] }; labels: L }) {
  const [value, setValue] = useState(initial);
  const { pending, state, run } = useAction();
  const setRow = (index: number, patch: Partial<Session>) => setValue((current) => ({ ...current, list: current.list.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  return (
    <form onSubmit={(event) => { event.preventDefault(); run(() => saveMachineSetting("sessions", value)); }} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="label">{labels.displayTz}</span><input value={value.display_tz} onChange={(event) => setValue({ ...value, display_tz: event.target.value })} className="input" dir="ltr" /></label>
        <label className="block"><span className="label">{labels.secondTz}</span><input value={value.second_tz} onChange={(event) => setValue({ ...value, second_tz: event.target.value })} className="input" dir="ltr" /></label>
      </div>
      <div className="space-y-3">
        {value.list.map((row, index) => (
          <div key={index} className="grid gap-3 rounded-xl border border-line bg-surface/60 p-4 sm:grid-cols-[1.2fr_1.2fr_0.7fr_0.7fr_auto] sm:items-end">
            <label className="block"><span className="label text-xs">{labels.sessionName}</span><input value={row.name} onChange={(event) => setRow(index, { name: event.target.value })} className="input py-2" /></label>
            <label className="block"><span className="label text-xs">{labels.cityTz}</span><input value={row.tz} onChange={(event) => setRow(index, { tz: event.target.value })} className="input py-2" dir="ltr" /></label>
            <label className="block"><span className="label text-xs">{labels.start}</span><input type="time" value={row.start} onChange={(event) => setRow(index, { start: event.target.value })} className="input py-2" /></label>
            <label className="block"><span className="label text-xs">{labels.end}</span><input type="time" value={row.end} onChange={(event) => setRow(index, { end: event.target.value })} className="input py-2" /></label>
            <button type="button" aria-label={labels.remove} onClick={() => setValue({ ...value, list: value.list.filter((_, i) => i !== index) })} className="btn-danger btn-sm"><Trash2 size={14} /></button>
          </div>
        ))}
        {value.list.length < 8 && (
          <button type="button" onClick={() => setValue({ ...value, list: [...value.list, { key: `custom_${"abcdefgh"[value.list.length]}`, name: "", tz: "UTC", start: "00:00", end: "08:00" }] })} className="btn-ghost btn-sm"><Plus size={14} /> {labels.addRow}</button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn-primary btn-sm">{pending ? labels.saving : labels.save}</button>
        <Status state={state} />
      </div>
    </form>
  );
}

// ---- strategies ---------------------------------------------------------------------
export function StrategyControls({ id, strategyKey, enabled, params, labels }: { id: string; strategyKey: string; enabled: boolean; params: string; labels: L }) {
  const [on, setOn] = useState(enabled);
  const initial = (() => { try { return JSON.parse(params) as Record<string, unknown>; } catch { return {}; } })();
  const [text, setText] = useState(params);
  const [rr, setRr] = useState(String(initial.rr ?? 3));
  const [expiryBars, setExpiryBars] = useState(String(initial.expiry_bars ?? 10));
  const [notes, setNotes] = useState("");
  const { pending, state, run } = useAction();
  const isBbrFvg = strategyKey === "bbr_fvg";
  const save = () => {
    const next = isBbrFvg ? JSON.stringify({ rr: Number(rr), expiry_bars: Number(expiryBars) }) : text;
    run(() => saveStrategyVersion(id, next, notes));
  };
  return (
    <div className="space-y-4">
      <Toggle id={`st-${id}`} checked={on} onChange={(next) => { setOn(next); run(() => setStrategyEnabled(id, next)); }} label={on ? labels.on : labels.off} />
      <details className="rounded-xl border border-line bg-surface/60">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-slate-200">{labels.params}</summary>
        <div className="space-y-3 border-t border-line p-4">
          {isBbrFvg ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="label">{labels.rr}</span><input type="number" min="1" max="10" step="0.1" value={rr} onChange={(event) => setRr(event.target.value)} className="input" /></label>
              <label className="block"><span className="label">{labels.expiryBars}</span><input type="number" min="1" max="50" step="1" value={expiryBars} onChange={(event) => setExpiryBars(event.target.value)} className="input" /></label>
            </div>
          ) : (
            <textarea value={text} onChange={(event) => setText(event.target.value)} rows={6} spellCheck={false} className="input font-mono text-xs" dir="ltr" />
          )}
          <input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} placeholder={labels.notes} className="input py-2" />
          <button type="button" disabled={pending} onClick={save} className="btn-primary btn-sm">{labels.saveVersion}</button>
        </div>
      </details>
      <Status state={state} />
    </div>
  );
}
// ---- backtests --------------------------------------------------------------------------
type StrategyOption = { key: string; name: string };

export function JobForm({ strategies, labels }: {
  strategies: StrategyOption[]; labels: L;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const [job, setJob] = useState({ name: "", symbol: "XAUUSD", strategy_keys: [] as string[], timeframes: ["H4"] as string[], date_from: `${today.slice(0, 8)}01`, date_to: today });
  const { pending, state, run } = useAction();
  const crypto = job.symbol !== "XAUUSD";
  const availableStrategies = strategies.filter((item) => crypto ? item.key === "crypto_trend" : item.key !== "crypto_trend");
  const switchMarket = (symbol: string) => setJob((current) => symbol === "XAUUSD"
    ? { ...current, symbol, strategy_keys: [], timeframes: ["H4"], date_from: `${today.slice(0, 8)}01` }
    : { ...current, symbol, strategy_keys: ["crypto_trend"], timeframes: ["M5", "M15"], date_from: daysAgo(30) });
  const toggle = (name: "strategy_keys" | "timeframes", value: string) =>
    setJob((current) => {
      const next = current[name].includes(value) ? current[name].filter((item) => item !== value) : [...current[name], value];
      if (name === "strategy_keys" && next.includes("bbr_fvg") && !current.strategy_keys.includes("bbr_fvg")) {
        return { ...current, strategy_keys: next, timeframes: current.timeframes.includes("M5") ? current.timeframes : ["M5", ...current.timeframes] };
      }
      if (name === "strategy_keys" && current.strategy_keys.includes("bbr_fvg") && !next.includes("bbr_fvg") && current.strategy_keys.length === 1) return { ...current, strategy_keys: next, timeframes: ["H4"] };
      return { ...current, [name]: next };
    });
  const submit = () => run(() => createBacktestJob(job));
  const timeframeOptions = crypto ? ["M5", "M15"] : job.strategy_keys.length === 1 && job.strategy_keys[0] === "bbr_fvg" ? ["M5"] : TIMEFRAMES;
  const years = Array.from({ length: Math.min(10, Number(today.slice(0, 4)) - 2016) }, (_, i) => String(Number(today.slice(0, 4)) - i));
  const quickDays = [7, 30, 44];
  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-4">
      <label className="block"><span className="label">{labels.name}</span><input required minLength={2} maxLength={120} value={job.name} onChange={(event) => setJob({ ...job, name: event.target.value })} className="input" /></label>
      <div>
        <span className="label">{labels.market}</span>
        <div className="flex flex-wrap gap-2">
          {["XAUUSD", "BTCUSD"].map((symbol) => (
            <button key={symbol} type="button" aria-pressed={job.symbol === symbol} onClick={() => switchMarket(symbol)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${job.symbol === symbol ? "border-amber-400 bg-amber-400/15 text-white" : "border-line text-slate-400 hover:text-white"}`}>{symbol}</button>
          ))}
        </div>
      </div>
      <div>
        <span className="label">{labels.strategies}</span>
        <div className="flex flex-wrap gap-2">
          {availableStrategies.map((strategy) => (
            <button key={strategy.key} type="button" aria-pressed={job.strategy_keys.includes(strategy.key)} onClick={() => toggle("strategy_keys", strategy.key)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${job.strategy_keys.includes(strategy.key) ? "border-amber-400 bg-amber-400/15 text-white" : "border-line text-slate-400 hover:text-white"}`}>{strategy.name}</button>
          ))}
        </div>
        {crypto && <p className="mt-2 text-xs text-amber-200">{labels.cryptoWindow}</p>}
        {!crypto && job.strategy_keys.length === 1 && job.strategy_keys[0] === "bbr_fvg" && <p className="mt-2 text-xs text-amber-200">{labels.onlyM5}</p>}
      </div>
      <div>
        <span className="label">{labels.timeframes}</span>
        <div className="flex flex-wrap gap-2">
          {timeframeOptions.map((tf) => (
            <button key={tf} type="button" aria-pressed={job.timeframes.includes(tf)} onClick={() => toggle("timeframes", tf)}
              className={`rounded-lg border px-3 py-1.5 font-mono text-xs ${job.timeframes.includes(tf) ? "border-primary-400 bg-primary-500/20 text-white" : "border-line text-slate-400 hover:text-white"}`}>{tf}</button>
          ))}
        </div>
      </div>
      {!crypto ? (
        <div>
          <span className="label">{labels.quickYear}</span>
          <div className="flex flex-wrap gap-2">
            {years.map((year) => <button key={year} type="button" aria-pressed={job.date_from === `${year}-01-01` && job.date_to === (year === today.slice(0, 4) ? today : `${year}-12-31`)} onClick={() => setJob((current) => ({ ...current, date_from: `${year}-01-01`, date_to: year === today.slice(0, 4) ? today : `${year}-12-31` }))} className={`rounded-lg border px-3 py-1.5 text-sm ${job.date_from === `${year}-01-01` && job.date_to === (year === today.slice(0, 4) ? today : `${year}-12-31`) ? "border-amber-400 bg-amber-400/15 text-white" : "border-line text-slate-400 hover:text-white"}`}>{year}</button>)}
          </div>
        </div>
      ) : (
        <div>
          <span className="label">{labels.quickYear}</span>
          <div className="flex flex-wrap gap-2">
            {quickDays.map((days) => <button key={days} type="button" onClick={() => setJob((current) => ({ ...current, date_from: daysAgo(days), date_to: today }))} className="rounded-lg border border-line px-3 py-1.5 text-sm text-slate-300 hover:text-white">{days} {labels.days}</button>)}
          </div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="label">{labels.from}</span><input type="date" required value={job.date_from} min={crypto ? daysAgo(44) : undefined} max={job.date_to} onChange={(event) => setJob({ ...job, date_from: event.target.value })} className="input" /></label>
        <label className="block"><span className="label">{labels.to}</span><input type="date" required value={job.date_to} min={job.date_from} max={today} onChange={(event) => setJob({ ...job, date_to: event.target.value })} className="input" /></label>
      </div>
      <p className="text-xs text-muted">{labels.adminSettingsNote}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || job.strategy_keys.length === 0 || job.timeframes.length === 0} className="btn-primary btn-sm">{pending ? labels.starting : labels.start}</button>
        <Status state={state} />
      </div>
    </form>
  );
}
/** The one 24/7 switch on the machine overview. */
export function MachineSwitch({ on, labels }: { on: boolean; labels: L }) {
  const { pending, state, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-3">
      {on
        ? <button type="button" disabled={pending} onClick={() => { if (window.confirm(labels.confirmOff)) run(() => setMachineRunning(false)); }} className="btn-ghost btn-sm"><OctagonX size={14} /> {labels.off}</button>
        : <button type="button" disabled={pending} onClick={() => run(() => setMachineRunning(true))} className="btn-primary btn-sm">{labels.on}</button>}
      <Status state={state} />
    </div>
  );
}

/** Admin chooses only the period; the machine picks the strategies, timeframes and settings itself. */
export function MachineBacktestForm({ labels }: { labels: L }) {
  const today = new Date().toISOString().slice(0, 10);
  const thisYear = Number(today.slice(0, 4));
  const firstYear = Number(HISTORY_START.slice(0, 4));
  const yearRange = (year: number) => ({
    date_from: year === firstYear ? HISTORY_START : `${year}-01-01`,
    date_to: year === thisYear ? today : `${year}-12-31`,
  });
  const [range, setRange] = useState(yearRange(thisYear));
  const { pending, state, run } = useAction();
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);
  return (
    <form onSubmit={(event) => { event.preventDefault(); run(() => startMachineBacktest(range)); }} className="space-y-4">
      <div>
        <span className="label">{labels.quickYear}</span>
        <div className="flex flex-wrap gap-2">
          {years.map((year) => {
            const r = yearRange(year);
            const active = range.date_from === r.date_from && range.date_to === r.date_to;
            return (
              <button key={year} type="button" aria-pressed={active} onClick={() => setRange(r)}
                className={`rounded-lg border px-3 py-1.5 text-sm ${active ? "border-amber-400 bg-amber-400/15 text-white" : "border-line text-slate-400 hover:text-white"}`}>{year}</button>
            );
          })}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="label">{labels.from}</span><input type="date" required value={range.date_from} min={HISTORY_START} max={range.date_to} onChange={(event) => setRange({ ...range, date_from: event.target.value })} className="input" /></label>
        <label className="block"><span className="label">{labels.to}</span><input type="date" required value={range.date_to} min={range.date_from} max={today} onChange={(event) => setRange({ ...range, date_to: event.target.value })} className="input" /></label>
      </div>
      <p className="text-xs text-muted">{labels.how}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn-primary btn-sm">{pending ? labels.starting : labels.start}</button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function JobButtons({ id, status, labels }: { id: string; status: string; labels: L }) {
  const { pending, state, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {["queued", "running"].includes(status) && <button disabled={pending} onClick={() => run(() => moveBacktestJob(id, "pause"))} className="btn-ghost btn-sm">{labels.pause}</button>}
      {status === "paused" && <button disabled={pending} onClick={() => run(() => moveBacktestJob(id, "resume"))} className="btn-ghost btn-sm">{labels.resume}</button>}
      {["queued", "running", "paused"].includes(status) && <button disabled={pending} onClick={() => run(() => moveBacktestJob(id, "cancel"))} className="btn-danger btn-sm">{labels.cancel}</button>}
      {["done", "failed", "cancelled"].includes(status) && <button disabled={pending} onClick={() => { if (window.confirm(labels.deleteConfirm)) run(() => deleteBacktestJob(id)); }} className="btn-ghost btn-sm">{labels.delete}</button>}
      {state && !state.ok && <Status state={state} />}
    </div>
  );
}

// ---- payments and subscriptions -----------------------------------------------------------
export function PaymentButtons({ id, labels }: { id: string; labels: L }) {
  const { pending, state, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button disabled={pending} onClick={() => { if (window.confirm(labels.confirm)) run(() => reviewPayment(id, true, "")); }} className="btn-primary btn-sm">{labels.approve}</button>
      <button disabled={pending} onClick={() => { const note = window.prompt(labels.rejectPrompt); if (note !== null) run(() => reviewPayment(id, false, note)); }} className="btn-danger btn-sm">{labels.reject}</button>
      <Status state={state} />
    </div>
  );
}

export function SubscriptionButtons({ id, state: subState, labels }: { id: string; state: string; labels: L }) {
  const { pending, state, run } = useAction();
  const act = (action: string, days: number | null = null) => { const note = window.prompt(labels.notePrompt) ?? ""; run(() => subscriptionAction(id, action, days, note)); };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {["active", "scheduled"].includes(subState) && <button disabled={pending} onClick={() => act("suspend")} className="btn-ghost btn-sm">{labels.suspend}</button>}
      {subState === "suspended" && <button disabled={pending} onClick={() => act("resume")} className="btn-ghost btn-sm">{labels.resume}</button>}
      {subState !== "cancelled" && (
        <button disabled={pending} onClick={() => { const days = Number(window.prompt(labels.extendPrompt, "30")); if (Number.isInteger(days) && days > 0) act("extend", days); }} className="btn-ghost btn-sm">{labels.extend}</button>
      )}
      {subState !== "cancelled" && <button disabled={pending} onClick={() => { if (window.confirm(`${labels.cancel}?`)) act("cancel"); }} className="btn-danger btn-sm">{labels.cancel}</button>}
      <Status state={state} />
    </div>
  );
}

// ---- telegram --------------------------------------------------------------------------------
export function TelegramButtons({ configured, labels }: { configured: boolean; labels: L }) {
  const { pending, state, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button disabled={pending || !configured} onClick={() => run(() => connectTelegramBot())} className="btn-primary btn-sm">{labels.connect}</button>
      <button disabled={pending || !configured} onClick={() => run(() => sendTelegramTest())} className="btn-ghost btn-sm">{labels.test}</button>
      <Status state={state} />
    </div>
  );
}

// ---- NOWPayments ----------------------------------------------------------------------------------
export function NowPaymentsPanel({ configured, autoActivate, labels }: { configured: boolean; autoActivate: boolean; labels: L }) {
  const [auto, setAuto] = useState(autoActivate);
  const { pending, state, run } = useAction();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending || !configured} onClick={() => run(() => connectNowPayments())} className="btn-primary btn-sm">{labels.connect}</button>
        <Status state={state} />
      </div>
      <div className="rounded-xl border border-line bg-surface/60 p-4">
        <Toggle id="np-auto" checked={auto} onChange={(next) => { setAuto(next); run(() => saveMachineSetting("payments", { auto_activate: next })); }} label={labels.auto} />
        <p className="hint mt-2">{labels.autoNote}</p>
      </div>
    </div>
  );
}
