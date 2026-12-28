import { ControlsPanel, SettingForm } from "@/components/admin/machine-forms";
import { BtcSettingsPanel } from "@/components/admin/machine/btc-settings-panel";
import { PageTitle, Panel } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { getT } from "@/lib/locale";

export default async function MachineControls() {
  const { t, locale } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const saveLabels = { save: t("common.save"), saving: t("common.saving") };
  const { data: strategyRows } = await m.db.from("strategies").select("key, name, implemented").eq("implemented", true).not("key", "in", "(crypto_trend,btc_setup,technical,news)").order("sort");
  const strategyOptions = ((strategyRows ?? []) as { key: string; name: string }[]).map((row) => ({ value: row.key, label: row.name }));
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.controls")} text={t("m.ctlNote")} />
      <Panel title="BTCUSD access & strategies" note="BTC-only controls. XAUUSD is unchanged. Public delivery remains locked until licensed data access is verified.">
        <BtcSettingsPanel initial={m.settings.btc} />
      </Panel>
      <Panel title={t("m.controls")}>
        <ControlsPanel initial={m.settings.controls} labels={{
          master: t("m.ctlMaster"), auto: t("m.ctlAuto"), scanner: t("m.ctlScanner"), signals: t("m.ctlSignals"), telegram: t("m.ctlTelegram"),
          backtesting: t("m.ctlBacktesting"), daily_backtest: locale === "so" ? "Backtest otomaatig ah maalin kasta" : locale === "ar" ? "اختبار خلفي تلقائي يومي" : "Automatic daily backtest", telegram_machine_alerts: locale === "so" ? "Digniinaha mashiinka Telegram" : locale === "ar" ? "تنبيهات الآلة عبر تيليجرام" : "Telegram machine warnings", on: t("m.on"), off: t("m.off"), emergency: t("m.emergency"), confirm: t("m.emergencyConfirm"),
        }} />
      </Panel>
      <Panel title={t("m.risk")} note={t("m.defaultsNote")}>
        <SettingForm settingKey="risk" initial={m.settings.risk} labels={saveLabels} fields={[
          { name: "min_rr", label: t("m.riskMinRR"), type: "number", step: 0.1, min: 0.5, max: 20 },
          { name: "max_signals_per_day", label: t("m.riskMaxDay") + (locale === "so" ? " (madhan = xad la'aan)" : locale === "ar" ? " (فارغ = بلا حد)" : " (empty = no limit)"), type: "number", step: 1, min: 1, max: 50, optional: true },
          { name: "max_cost_r", label: locale === "so" ? "Kharashka ugu badan (qayb ka mid ah risk-ka, 0.05 = 5%, madhan = off)" : locale === "ar" ? "أقصى تكلفة (جزء من المخاطرة، 0.05 = 5%، فارغ = إيقاف)" : "Max entry cost (share of risk, 0.05 = 5%, empty = off)", type: "number", step: 0.01, min: 0.01, max: 1, optional: true },
          { name: "review_mode", label: locale === "so" ? "Shaki-admin" : locale === "ar" ? "مراجعة المسؤول" : "Admin review", type: "select", options: [
            { value: "auto", label: locale === "so" ? "Auto: signal kasta iskiis ayuu u baxaa" : locale === "ar" ? "تلقائي: كل إشارة تُرسل وحدها" : "Auto: every signal goes out by itself" },
            { value: "doubtful", label: locale === "so" ? "Kuwa shakiga leh: admin-ka ayaa go'aamiya" : locale === "ar" ? "المشكوك فيها: يقرر المسؤول" : "Doubtful ones: the admin decides" },
            { value: "all", label: locale === "so" ? "Dhammaan: admin-ka ayaa go'aamiya" : locale === "ar" ? "الكل: يقرر المسؤول" : "All: the admin decides" },
          ] },
          { name: "review_minutes", label: locale === "so" ? "Daqiiqadaha jawaabta (kadib lama diro)" : locale === "ar" ? "دقائق الرد (بعدها لا تُرسل)" : "Minutes to answer (then not sent)", type: "number", step: 1, min: 1, max: 240 },
          { name: "review_strategies", label: locale === "so" ? "Strategy-yada had iyo jeer shakiga ah" : locale === "ar" ? "استراتيجيات تحتاج دائماً المراجعة" : "Strategies that always need review", type: "chips", options: strategyOptions },
          { name: "direction_rule", label: locale === "so" ? "Jihada strategy-yada" : locale === "ar" ? "اتجاه الاستراتيجيات" : "Strategy direction", type: "select", options: [
            { value: "one_direction", label: locale === "so" ? "Hal jiho: BUY iyo SELL isla mar ma furmaan" : locale === "ar" ? "اتجاه واحد: لا شراء وبيع معاً" : "One direction: never BUY and SELL together" },
            { value: "with_h4", label: locale === "so" ? "Hal jiho + raac trend-ka H4" : locale === "ar" ? "اتجاه واحد + اتجاه H4" : "One direction + follow the H4 trend" },
            { value: "off", label: locale === "so" ? "Off: strategy kasta keligeed" : locale === "ar" ? "إيقاف: كل استراتيجية وحدها" : "Off: each strategy on its own" },
          ] },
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
          { name: "tp_mode", label: locale === "so" ? "Qaabka TP2/TP3" : locale === "ar" ? "طريقة TP2/TP3" : "TP2/TP3 mode", type: "select", options: [
            { value: "capped", label: locale === "so" ? "R go'an, liquidity haddii ay ka horreyso" : locale === "ar" ? "R ثابت، أو السيولة إن جاءت أولاً" : "Fixed R, or liquidity if it comes first" },
            { value: "liquidity", label: locale === "so" ? "Liquidity-ga strategy-ga" : locale === "ar" ? "سيولة الاستراتيجية" : "Strategy liquidity" },
            { value: "fixed", label: locale === "so" ? "R go'an" : locale === "ar" ? "R ثابت" : "Fixed R" },
          ] },
          { name: "tp1_r", label: t("m.tp1R"), type: "number", step: 0.1, min: 0.1, max: 20 },
          { name: "tp2_r", label: t("m.tp2R"), type: "number", step: 0.1, min: 0.2, max: 50 },
          { name: "tp3_r", label: t("m.tp3R"), type: "number", step: 0.1, min: 0, max: 100, optional: true },
          { name: "tp_min_r", label: t("m.tpMinR"), type: "number", step: 0.05, min: 0, max: 10 },
          { name: "tp1_close_pct", label: t("m.tp1Pct"), type: "number", step: 1, min: 0, max: 100 },
          { name: "tp2_close_pct", label: t("m.tp2Pct"), type: "number", step: 1, min: 0, max: 100 },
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
          { name: "min_agree", label: t("m.consMinAgree"), type: "number", step: 1, min: 1, max: 20 },
        ]} />
      </Panel>
    </div>
  );
}
