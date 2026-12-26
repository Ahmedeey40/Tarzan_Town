import { ControlsPanel, SettingForm } from "@/components/admin/machine-forms";
import { PageTitle, Panel } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { TIMEFRAMES } from "@/lib/machine/settings";
import { getT } from "@/lib/locale";

export default async function MachineControls() {
  const { t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const saveLabels = { save: t("common.save"), saving: t("common.saving") };
  const tf = TIMEFRAMES.map((value) => ({ value, label: value }));
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.controls")} text={t("m.ctlNote")} />
      <Panel title={t("m.controls")}>
        <ControlsPanel initial={m.settings.controls} labels={{
          master: t("m.ctlMaster"), auto: t("m.ctlAuto"), scanner: t("m.ctlScanner"), signals: t("m.ctlSignals"), telegram: t("m.ctlTelegram"),
          backtesting: t("m.ctlBacktesting"), telegram_machine_alerts: "Telegram machine warnings", on: t("m.on"), off: t("m.off"), emergency: t("m.emergency"), confirm: t("m.emergencyConfirm"),
        }} />
      </Panel>
      <Panel title={t("m.risk")} note={t("m.defaultsNote")}>
        <SettingForm settingKey="risk" initial={m.settings.risk} labels={saveLabels} fields={[
          { name: "min_rr", label: t("m.riskMinRR"), type: "number", step: 0.1, min: 0.5, max: 20 },
          { name: "max_signals_per_day", label: t("m.riskMaxDay"), type: "number", step: 1, min: 1, max: 50 },
          { name: "atr_period", label: t("m.riskAtr"), type: "number", step: 1, min: 2, max: 200 },
          { name: "sl_atr_min", label: t("m.riskSlMin"), type: "number", step: 0.05, min: 0.05, max: 20 },
          { name: "sl_atr_max", label: t("m.riskSlMax"), type: "number", step: 0.05, min: 0.1, max: 50 },
          { name: "max_spread_points", label: t("m.riskSpread"), type: "number", step: 0.1, min: 0, optional: true },
          { name: "late_entry_atr", label: t("m.riskLate"), type: "number", step: 0.05, min: 0, max: 20 },
          { name: "stale_data_seconds", label: t("m.riskStale"), type: "number", step: 1, min: 5, max: 86400 },
        ]} />
      </Panel>
      <Panel title={t("m.trade")} note={t("m.tradeNote")}>
        <SettingForm settingKey="trade" initial={m.settings.trade} labels={saveLabels} fields={[
          { name: "tp1_r", label: t("m.tp1R"), type: "number", step: 0.1, min: 0.1, max: 20 },
          { name: "tp_mode", label: t("m.tpMode"), type: "select", options: [{ value: "liquidity", label: t("m.tpLiquidity") }, { value: "fixed", label: t("m.tpFixed") }] },
          { name: "tp2_r", label: t("m.tp2R"), type: "number", step: 0.1, min: 0.2, max: 50 },
          { name: "tp3_r", label: t("m.tp3R"), type: "number", step: 0.1, min: 0, max: 100, optional: true },
          { name: "tp_min_r", label: t("m.tpMinR"), type: "number", step: 0.05, min: 0, max: 10 },
          { name: "tp1_close_pct", label: t("m.tp1Pct"), type: "number", step: 1, min: 0, max: 100 },
          { name: "tp2_close_pct", label: t("m.tp2Pct"), type: "number", step: 1, min: 0, max: 100 },
          { name: "breakeven", label: t("m.beRule"), type: "select", options: [{ value: "tp1", label: t("m.beTp1") }, { value: "tp2", label: t("m.beTp2") }, { value: "never", label: t("m.beNever") }] },
          { name: "breakeven_lock_r", label: t("m.beLock"), type: "number", step: 0.05, min: 0, max: 5 },
          { name: "max_hold_intraday_hours", label: t("m.holdIntraday"), type: "number", step: 1, min: 1, max: 240 },
          { name: "max_hold_swing_hours", label: t("m.holdSwing"), type: "number", step: 1, min: 1, max: 2000 },
          { name: "min_spread", label: t("m.minSpread"), type: "number", step: 0.01, min: 0, max: 20 },
          { name: "slippage", label: t("m.slippageField"), type: "number", step: 0.01, min: 0, max: 20 },
          { name: "commission", label: t("m.commission"), type: "number", step: 0.01, min: 0, max: 20 },
        ]} />
      </Panel>
      <Panel title={t("m.consensus")}>
        <SettingForm settingKey="consensus" initial={m.settings.consensus} labels={saveLabels} fields={[
          { name: "mode", label: t("m.consMode"), type: "select", options: [{ value: "strict", label: t("m.cons_strict") }, { value: "weighted", label: t("m.cons_weighted") }, { value: "min", label: t("m.cons_min") }] },
          { name: "min_agree", label: t("m.consMinAgree"), type: "number", step: 1, min: 1, max: 20 },
        ]} />
      </Panel>
      <Panel title={t("m.timeframes")}>
        <SettingForm settingKey="timeframes" initial={m.settings.timeframes} labels={saveLabels} fields={[
          { name: "context", label: t("m.tfContext"), type: "chips", options: tf },
          { name: "setup", label: t("m.tfSetup"), type: "chips", options: tf },
          { name: "entry", label: t("m.tfEntry"), type: "chips", options: tf },
        ]} />
      </Panel>
    </div>
  );
}
