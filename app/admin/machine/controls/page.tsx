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
          backtesting: t("m.ctlBacktesting"), on: t("m.on"), off: t("m.off"), emergency: t("m.emergency"), confirm: t("m.emergencyConfirm"),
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
