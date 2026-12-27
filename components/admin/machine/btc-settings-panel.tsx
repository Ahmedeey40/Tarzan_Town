"use client";
import { useState } from "react";
import { saveMachineSetting, type Result } from "@/app/admin/machine/actions";
import { Toggle } from "./inputs";

export function BtcSettingsPanel({ initial }: { initial: { visibility: "private" | "public"; day_trade_enabled: boolean; scalp_enabled: boolean } }) {
  const [value, setValue] = useState(initial);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const save = async (next: typeof value) => {
    setValue(next); setPending(true); setMessage("");
    const result: Result = await saveMachineSetting("btc", next);
    setPending(false); setMessage(result.message);
    if (!result.ok) setValue(initial);
  };
  return <div className="space-y-4">
    <div className="rounded-xl border border-line bg-surface/60 p-4">
      <div className="flex items-center justify-between gap-4">
        <div><p className="text-sm font-medium text-white">Private BTC research</p><p className="hint">Admin-only Telegram and private research.</p></div>
        <Toggle id="btc-private" checked={value.visibility === "private"} onChange={() => save({ ...value, visibility: "private" })} label={value.visibility === "private" ? "ON" : "OFF"} />
      </div>
      <div className="mt-4 flex items-center justify-between gap-4">
        <div><p className="text-sm font-medium text-white">Public BTC delivery</p><p className="hint">Locked until a licensed provider and public redistribution rights are verified.</p></div>
        <Toggle id="btc-public" checked={false} onChange={() => setMessage("Public mode is locked. Coinbase data is restricted to private research.")} label="LOCKED" />
      </div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl border border-line bg-surface/60 p-4"><Toggle id="btc-day" checked={value.day_trade_enabled} onChange={(next) => save({ ...value, day_trade_enabled: next })} label="☀️ Day Trade" /></div>
      <div className="rounded-xl border border-line bg-surface/60 p-4"><Toggle id="btc-scalp" checked={value.scalp_enabled} onChange={(next) => save({ ...value, scalp_enabled: next })} label="⚡ Scalp" /></div>
    </div>
    {pending && <p className="text-xs text-muted">Saving…</p>}
    {message && <p role="status" className="text-sm text-amber-200">{message}</p>}
  </div>;
}
