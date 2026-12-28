"use server";
import { revalidatePath } from "next/cache";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { isMachineKey, MACHINES, type SwitchKey } from "@/lib/machine/machines";

export type Result = { ok: boolean; message: string };
const SWITCHES: SwitchKey[] = ["master", "xauusd", "btcusd", "scalp", "normal", "telegram", "backtesting", "monitoring", "forward", "customer"];

async function mergeSetting(db: { from: (t: string) => any }, key: string, patch: Record<string, unknown>) {
  const { data, error } = await db.from("machine_settings").select("value").eq("key", key).maybeSingle();
  if (error) return error;
  const { error: saveError } = await db.from("machine_settings").upsert({ key, value: { ...((data?.value ?? {}) as object), ...patch } });
  return saveError;
}

/** One switch of one machine. Machine 1 keeps its switches where its engine reads them; Machine 2 in its own row. */
export async function setMachineSwitch(machine: string, key: string, on: boolean): Promise<Result> {
  const { t, locale } = getT();
  const admin = await adminDb();
  if (!admin || !isMachineKey(machine) || !SWITCHES.includes(key as SwitchKey) || !MACHINES[machine].switches.includes(key as SwitchKey)) return { ok: false, message: t("common.error") };
  const { data: row, error: rowError } = await admin.db.from("machines").select("key, validation_status, switches").eq("key", machine).maybeSingle();
  if (rowError || !row) return { ok: false, message: t("common.error") };
  if (on && MACHINES[machine].needsValidation.includes(key as SwitchKey) && row.validation_status !== "validated") {
    return { ok: false, message: locale === "so" ? "Mashiinkan weli ma laha version la xaqiijiyay: tan lama shidi karo ilaa tijaabadu dhammaato." : "This machine has no validated version yet: this cannot be switched on until testing passes." };
  }
  let error: unknown = null;
  if (machine !== "trend") {
    ({ error } = await admin.db.from("machines").update({ switches: { ...((row.switches ?? {}) as object), [key]: on }, updated_at: new Date().toISOString() }).eq("key", machine));
  } else if (key === "master") {
    error = await mergeSetting(admin.db, "controls", { master: on, auto: on, scanner: on, signals: on });
  } else if (key === "btcusd") {
    // BTCUSD signals go only to active subscribers of this machine's product; raw BiQuote data is never shown.
    error = await mergeSetting(admin.db, "btc", on
      ? { day_trade_enabled: true, scalp_enabled: false, visibility: "public", customer_delivery_enabled: true, member_telegram_enabled: true, execution_enabled: false }
      : { day_trade_enabled: false });
  } else {
    error = await mergeSetting(admin.db, "controls", { [key]: on });
  }
  if (error) {
    console.error("MACHINE SWITCH:", (error as { message?: string }).message);
    return { ok: false, message: t("common.error") };
  }
  revalidatePath(`/admin/machines/${machine}`);
  revalidatePath("/admin/machines");
  return { ok: true, message: t("common.saved") };
}

/** One-tap backtest: the machine's own strategy, classifications and period. */
export async function startMachineBacktest(machine: string, id: string): Promise<Result> {
  const { t, locale } = getT();
  const admin = await adminDb();
  if (!admin || !isMachineKey(machine)) return { ok: false, message: t("common.error") };
  const def = MACHINES[machine].backtests.find((item) => item.id === id);
  if (!def) return { ok: false, message: t("common.error") };
  const today = new Date().toISOString().slice(0, 10);
  const from = def.from === "year" ? new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10) : def.from;
  const { error } = await admin.db.from("backtest_jobs").insert({
    name: `${locale === "so" ? "Mashiinka" : "Machine"} ${MACHINES[machine].number} · ${def.symbol} · ${from} → ${today}`,
    symbol: def.symbol, strategy_keys: ["trend_pullback"], timeframes: def.timeframes,
    date_from: from, date_to: today, params: {}, data_source_id: null, created_by: admin.user.id,
  });
  if (error) return { ok: false, message: /10 backtest jobs|is OFF in Admin/.test(error.message) ? error.message : t("common.error") };
  revalidatePath(`/admin/machines/${machine}/backtests`);
  return { ok: true, message: locale === "so" ? "Backtest-ka waa la bilaabay. Natiijadu waxay ka muuqan doontaa liiska." : "Backtest started. The result will appear in the list." };
}
