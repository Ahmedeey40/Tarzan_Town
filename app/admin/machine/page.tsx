import Link from "next/link";
import { Bot, FlaskConical, ReceiptText, Wallet, Zap } from "lucide-react";
import { PageTitle, Panel, Pill, Stat } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { countdown, marketState, nextSessionChange, sessionOpen, twoZones } from "@/lib/machine/time";
import { formatDate } from "@/lib/format";
import { getT } from "@/lib/locale";

type Candle = { t: string; o: number; h: number; l: number; c: number; sp: number };
type Tone = "ok" | "warn" | "bad" | "info" | "muted";

function marketCondition(rows: Candle[], now: Date) {
  const bars = [...rows].reverse().filter((bar) => Date.parse(bar.t) + 5 * 60_000 <= now.getTime());
  if (bars.length < 40) return { key: "unavailable", reason: "Not enough closed M5 candles to measure market conditions.", price: bars.at(-1)?.c ?? null, spread: bars.at(-1)?.sp ?? null, at: bars.at(-1)?.t ?? null };
  const last = bars.at(-1)!;
  const tr = bars.map((bar, i) => {
    const previousClose = bars[i - 1]?.c ?? bar.o;
    return Math.max(bar.h - bar.l, Math.abs(bar.h - previousClose), Math.abs(bar.l - previousClose));
  });
  const baselineValues = tr.slice(-96, -12);
  const recentValues = tr.slice(-12);
  const sorted = [...baselineValues].sort((a, b) => a - b);
  const baseline = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const recentAtr = recentValues.reduce((sum, value) => sum + value, 0) / recentValues.length;
  const latestRatio = baseline > 0 ? tr.at(-1)! / baseline : 0;
  const atrRatio = baseline > 0 ? recentAtr / baseline : 0;
  const window = bars.slice(-12);
  const netMove = Math.abs(window.at(-1)!.c - window[0].o);
  const pathMove = window.reduce((sum, bar) => sum + Math.abs(bar.c - bar.o), 0);
  const efficiency = pathMove > 0 ? netMove / pathMove : 0;
  let key = "normal";
  if (latestRatio >= 2.5) key = "unusual";
  else if (atrRatio >= 1.6) key = "heavy";
  else if (efficiency <= 0.2 && atrRatio < 1.3) key = "range";
  return {
    key, price: last.c, spread: last.sp, at: last.t,
    reason: `Latest M5 range ${latestRatio.toFixed(2)}× baseline · 12-bar ATR ${atrRatio.toFixed(2)}× · efficiency ${efficiency.toFixed(2)}`,
    metrics: { latestRatio, atrRatio, efficiency, baseline, recentAtr },
  };
}

const words = {
  en: {
    engine: "Machine status", running: "RUNNING", stopped: "STOPPED", offline: "OFFLINE", warning: "WARNING",
    market: "Gold market", marketOpen: "MARKET OPEN", marketClosed: "MARKET CLOSED", marketBreak: "DAILY BREAK", marketSchedule: "Based on the Admin-configured trading hours; confirm against the broker symbol specification.",
    data: "Market data", fresh: "FRESH", stale: "STALE", marketClosedData: "MARKET CLOSED", waitingOpen: "WAITING FOR MARKET OPEN", lastScan: "Last scanner activity", waitingSetup: "WAITING FOR VALID SETUP", signalCreated: "SIGNAL CREATED", telegramNotDelivered: "SIGNAL CREATED · TELEGRAM NOT DELIVERED", newsBlocked: "NEWS CALENDAR NOT READY", historyMissing: "NOT ENOUGH CANDLE HISTORY", dailyLimit: "DAILY SIGNAL LIMIT REACHED", scannerStale: "WAITING FOR FRESH M5 DATA", strategyOff: "STRATEGY DISABLED", scannerError: "SCANNER ERROR",
    sessions: "Trading sessions", open: "OPEN", closed: "CLOSED", next: "Next change", opensIn: "opens in", closesIn: "closes in",
    condition: "Live XAUUSD market condition", marketClosedCondition: "MARKET CLOSED", normal: "NORMAL", unusual: "UNUSUAL MOVEMENT", heavy: "HEAVY MARKET", range: "RANGE MARKET", unavailable: "NO FRESH DATA",
    reason: "Measured from closed XAUUSD M5 candles. It does not change the strategy or force a signal.",
    alerts: "Telegram signal delivery", alertsOn: "ON", alertsOff: "OFF", alertsNote: "Signal delivery and machine warning alerts use separate switches.",
    workers: "Workers", noWorkers: "No worker heartbeat has been recorded yet.", workerOk: "ONLINE", workerOffline: "OFFLINE",
    issues: "Recent machine warnings", noIssues: "No recent warnings or errors.", pendingPayments: "Pending payments", activeSubs: "Active subscriptions", linkedTelegram: "Linked Telegram", jobs: "Backtest jobs", activeSignals: "Active signals",
    noSource: "No live source", never: "Never", productHidden: "The machine product is hidden.", openProduct: "Open product",
    price: "Last closed price", spread: "Spread", measured: "Last candle",
  },
  so: {
    engine: "Xaaladda mashiinka", running: "WUU SOCDAA", stopped: "WUU DANSAN YAHAY", offline: "OFFLINE", warning: "DIGNIIN",
    market: "Suuqa dahabka", marketOpen: "SUUQA WUU FURAN YAHAY", marketClosed: "SUUQA WUU XIRAN YAHAY", marketBreak: "NASASHADA MAALINTA", marketSchedule: "Waxaa lagu saleeyay saacadaha Admin-ka lagu dejiyey; broker-ka XAUUSD saacaddiisa rasmiga ah waa in la xaqiijiyaa.",
    data: "Xogta suuqa", fresh: "CUSUB", stale: "DUUG AH", marketClosedData: "SUUQA WUU XIRAN YAHAY", waitingOpen: "SUGAYA FURITAANKA SUUQA", lastScan: "Baaritaankii ugu dambeeyay", waitingSetup: "SETUP SAX AH AYAA LA SUGAYAA", signalCreated: "SIGNAL WAA LA ABUURAY", telegramNotDelivered: "SIGNAL WAA LA ABUURAY · TELEGRAM MA DIRMIN", newsBlocked: "XOGTA NEWS-KA MA DIYAARSANA", historyMissing: "CANDLE HISTORY KU FILAN MA JIRO", dailyLimit: "XADKA SIGNAL-KA MAALINTA WAA DHAMMAADAY", scannerStale: "XOG M5 CUSUB AYAA LA SUGAYAA", strategyOff: "STRATEGY-GA WAA DANSAN YAHAY", scannerError: "SCANNER-KA CILAD AYAA KA JIRTA",
    sessions: "Waqtiyada suuqa", open: "FURAN", closed: "XIRAN", next: "Isbeddelka xiga", opensIn: "wuxuu furmayaa", closesIn: "wuxuu xir mayaa",
    condition: "Xaaladda XAUUSD ee hadda", marketClosedCondition: "SUUQA WUU XIRAN YAHAY", normal: "CAADI", unusual: "DHAQDHAQAAQ AAN CAADI AHAYN", heavy: "SUUQ CULUS", range: "SUUQ RANGE AH", unavailable: "XOG CUSUB MA JIRTO",
    reason: "Waxaa laga xisaabiyey candles M5 oo xirmay. Ma beddelayso strategy-ga mana khasbayso signal.",
    alerts: "Dirista signal-ka Telegram", alertsOn: "SHIDAN", alertsOff: "DANSAN", alertsNote: "Dirista signal-ka iyo digniinaha mashiinka waa laba dejin oo kala duwan.",
    workers: "Shaqaalaha mashiinka", noWorkers: "Weli lama helin heartbeat shaqaale.", workerOk: "ONLINE", workerOffline: "OFFLINE",
    issues: "Digniinihii ugu dambeeyay", noIssues: "Digniin ama qalad cusub ma jiro.", pendingPayments: "Lacag-bixin sugaysa", activeSubs: "Rukunnada firfircoon", linkedTelegram: "Telegram ku xiran", jobs: "Shaqooyinka backtest", activeSignals: "Signals firfircoon",
    noSource: "Live source ma jiro", never: "Weli ma dhicin", productHidden: "Badeecadda mashiinka waa qarsoon tahay.", openProduct: "Fur badeecadda",
    price: "Qiimihii candle-kii xirmay", spread: "Spread", measured: "Candle-kii ugu dambeeyay",
  },
  ar: {
    engine: "حالة الآلة", running: "تعمل", stopped: "متوقفة", offline: "غير متصلة", warning: "تحذير",
    market: "سوق الذهب", marketOpen: "السوق مفتوح", marketClosed: "السوق مغلق", marketBreak: "استراحة يومية", marketSchedule: "حسب ساعات التداول المضبوطة في الإدارة؛ يجب تأكيدها وفق مواصفات الوسيط.",
    data: "بيانات السوق", fresh: "حديثة", stale: "قديمة", marketClosedData: "السوق مغلق", waitingOpen: "بانتظار افتتاح السوق", lastScan: "آخر فحص", waitingSetup: "بانتظار إعداد صالح", signalCreated: "تم إنشاء الإشارة", telegramNotDelivered: "تم إنشاء الإشارة · لم يتم إرسال تيليجرام", newsBlocked: "تقويم الأخبار غير جاهز", historyMissing: "بيانات الشموع غير كافية", dailyLimit: "تم بلوغ حد الإشارات اليومي", scannerStale: "بانتظار بيانات M5 حديثة", strategyOff: "الاستراتيجية متوقفة", scannerError: "خطأ في الماسح",
    sessions: "جلسات التداول", open: "مفتوحة", closed: "مغلقة", next: "التغيير التالي", opensIn: "تفتح خلال", closesIn: "تغلق خلال",
    condition: "حالة XAUUSD الحالية", marketClosedCondition: "السوق مغلق", normal: "طبيعي", unusual: "حركة غير معتادة", heavy: "سوق نشط جداً", range: "سوق عرضي", unavailable: "لا توجد بيانات حديثة",
    reason: "تم القياس من شموع M5 المغلقة. لا يغير ذلك الاستراتيجية ولا يفرض إشارة.",
    alerts: "إرسال إشارات تيليجرام", alertsOn: "مفعل", alertsOff: "متوقف", alertsNote: "إرسال الإشارات وتنبيهات الآلة لهما مفتاحان منفصلان.",
    workers: "عمليات الآلة", noWorkers: "لم يتم تسجيل نبضات العمليات بعد.", workerOk: "متصل", workerOffline: "غير متصل",
    issues: "أحدث تحذيرات الآلة", noIssues: "لا توجد تحذيرات أو أخطاء حديثة.", pendingPayments: "مدفوعات معلقة", activeSubs: "اشتراكات نشطة", linkedTelegram: "تيليجرام مرتبط", jobs: "مهام الاختبار", activeSignals: "إشارات نشطة",
    noSource: "لا يوجد مصدر مباشر", never: "أبداً", productHidden: "منتج الآلة مخفي.", openProduct: "فتح المنتج",
    price: "آخر سعر إغلاق", spread: "الفارق", measured: "آخر شمعة",
  },
};

export default async function MachineOverview() {
  const { locale, t } = getT();
  const l = words[locale as keyof typeof words] ?? words.en;
  const m = await machineAdmin();
  if (!m) return null;
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const count = async (table: string, build?: (q: any) => any) => {
    let query = m.db.from(table).select("*", { count: "exact", head: true });
    if (build) query = build(query);
    const { count: total } = await query;
    return total ?? 0;
  };
  const [sources, product, waiting, activeSubs, linked, jobs, activeSignals, candleResult, logsResult] = await Promise.all([
    m.db.from("market_data_sources").select("name, kind, last_ok_at, last_error").eq("enabled", true).order("priority"),
    m.db.from("products").select("slug, published").eq("kind", "machine").limit(1).maybeSingle(),
    count("payments", (q) => q.eq("status", "submitted")),
    count("subscriptions", (q) => q.eq("status", "active").lte("starts_at", now).gt("ends_at", now)),
    count("telegram_links"),
    count("backtest_jobs", (q) => q.in("status", ["queued", "running", "paused"])),
    count("trading_signals", (q) => q.in("status", ["active", "tp1", "tp2"])),
    m.db.from("market_candles").select("t,o,h,l,c,sp").eq("symbol", "XAUUSD").eq("tf", "M5").order("t", { ascending: false }).limit(120),
    m.db.from("machine_logs").select("worker,level,message,created_at").in("level", ["warning", "error"]).order("created_at", { ascending: false }).limit(12),
  ]);
  const market = marketState(m.settings.market_hours);
  const scanner = m.heartbeats.find((beat) => beat.worker === "signal_scanner");
  const marketBeat = m.heartbeats.find((beat) => beat.worker === "market_data");
  const live = (sources.data ?? []).filter((source) => source.kind === "live");
  const liveSource = live[0];
  const sourceFresh = Boolean(liveSource?.last_ok_at && nowDate.getTime() - Date.parse(liveSource.last_ok_at) < 15 * 60_000);
  const marketBeatFresh = Boolean(marketBeat && m.fresh(marketBeat));
  const c = m.settings.controls;
  const scannerFresh = Boolean(scanner && m.fresh(scanner) && (market !== "open" ? scanner.status === (market === "break" ? "market_break" : "market_closed") : true));
  const regime = marketCondition((candleResult.data ?? []) as Candle[], nowDate);
  const candleFresh = Boolean(regime.at && nowDate.getTime() - (Date.parse(regime.at) + 5 * 60_000) < 10 * 60_000);
  const dataFresh = market !== "open" || (marketBeatFresh && sourceFresh && candleFresh);
  const engineState = !c.master ? "stopped" : !marketBeatFresh ? "offline" : market !== "open" ? (scannerFresh ? "running" : "offline") : !scannerFresh ? "offline" : scanner?.status === "error" || scanner?.status === "stale" || scanner?.status === "warning" || scanner?.status === "off" || !sourceFresh || !candleFresh ? "warning" : "running";
  const engineTone: Tone = engineState === "running" ? "ok" : engineState === "stopped" ? "muted" : "bad";
  const conditionKey = market !== "open" ? "marketClosedCondition" : candleFresh ? regime.key : "unavailable";
  const conditionText = l[conditionKey as keyof typeof l] ?? l.unavailable;
  const conditionTone: Tone = conditionKey === "normal" ? "ok" : conditionKey === "range" ? "info" : conditionKey === "unavailable" ? "muted" : "warn";
  const sessions = m.settings.sessions.list.map((session) => {
    const open = sessionOpen(session, nowDate);
    const next = nextSessionChange(session, nowDate);
    return { ...session, open, next };
  });
  const nextSession = sessions.filter((session) => session.next).sort((a, b) => a.next!.at.getTime() - b.next!.at.getTime())[0];
  const machineStatus = engineState === "running" ? l.running : engineState === "stopped" ? l.stopped : engineState === "offline" ? l.offline : l.warning;
  const dataLabel = market !== "open" ? l.marketClosedData : dataFresh ? l.fresh : l.stale;
  const scannerResult = String(scanner?.info?.result ?? "");
  const scannerReason = String(scanner?.info?.reason ?? "");
  const telegramResult = scanner?.info?.telegram as { sent?: number } | undefined;
  const scannerHint = market !== "open" ? l.waitingOpen
    : scannerResult === "no_setup" ? l.waitingSetup
    : scannerResult === "signal_created" ? (Number(telegramResult?.sent ?? 0) > 0 ? l.signalCreated : l.telegramNotDelivered)
    : scannerReason === "news_calendar_unavailable" ? l.newsBlocked
    : scannerReason === "insufficient_history" ? l.historyMissing
    : scannerReason === "daily_signal_limit" ? l.dailyLimit
    : scannerReason === "bbr_fvg_disabled" ? l.strategyOff
    : scannerReason === "no_m5_data" ? l.scannerStale
    : scanner?.status === "stale" ? l.scannerStale
    : scanner?.status === "error" ? l.scannerError
    : scannerFresh ? (scanner?.status ?? "online") : "offline";
  const marketLabel = l[market === "open" ? "marketOpen" : market === "break" ? "marketBreak" : "marketClosed"];
  const priceText = regime.price == null ? "—" : regime.price.toFixed(2);
  const spreadText = regime.spread == null ? "—" : regime.spread.toFixed(2);
  const cryptoScanner = m.heartbeats.find((beat) => beat.worker === "crypto_signal_scanner");
  const cryptoMarket = m.heartbeats.find((beat) => beat.worker === "crypto_market_data");
  const cryptoInfo = (cryptoScanner?.info ?? {}) as Record<string, unknown>;
  const cryptoBars = (cryptoInfo.bars ?? {}) as Record<string, number>;
  const cryptoAlert = (cryptoInfo.alert ?? {}) as Record<string, unknown>;
  const cryptoFresh = Boolean(cryptoScanner && m.fresh(cryptoScanner));
  const cryptoStatus = cryptoScanner?.status ?? "not_started";
  const cryptoTone: Tone = !cryptoFresh || cryptoStatus === "error" || cryptoStatus === "stale" || cryptoStatus === "warning" ? "bad"
    : cryptoStatus === "waiting_session" ? "warn" : "ok";
  const cryptoMarketInfo = (cryptoMarket?.info ?? {}) as Record<string, unknown>;
  const cryptoLastBar = typeof cryptoInfo.last_bar === "string" ? twoZones(cryptoInfo.last_bar, zones, locale) : "—";
  const cryptoAlertText = typeof cryptoAlert.sent === "number" ? `Admin Telegram: ${cryptoAlert.sent} sent`
    : typeof cryptoAlert.skipped === "string" ? `Admin Telegram: ${String(cryptoAlert.skipped).replaceAll("_", " ")}`
    : cryptoStatus === "waiting_session" ? `New York local time: ${String(cryptoInfo.local_time ?? "—")}`
    : "No new test signal";
  const logRows = logsResult.data ?? [];
  return (
    <div className="space-y-6">
      <PageTitle title={t("admin.machine")} text={twoZones(nowDate, zones, locale)} />
      {product.data && !product.data.published && (
        <p className="notice-info">{l.productHidden} <Link className="underline" href={`/products/${product.data.slug}`}>{l.openProduct}</Link></p>
      )}

      <Panel title={l.engine}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label={l.engine} value={machineStatus} tone={engineTone} hint={`Master: ${c.master ? "ON" : "OFF"} · Scanner: ${scannerHint}`} />
          <Stat label={l.market} value={marketLabel} tone={market === "open" ? "ok" : "warn"} hint={l.marketSchedule} />
          <Stat label={l.data} value={dataLabel} tone={market !== "open" ? "muted" : dataFresh ? "ok" : "bad"} hint={liveSource?.name ?? l.noSource} />
          <Stat label={l.lastScan} value={scanner ? twoZones(scanner.last_seen, zones, locale) : l.never} tone={scannerFresh ? "ok" : "bad"} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <Pill tone={c.telegram ? "ok" : "muted"}>{`Signals: ${c.telegram ? l.alertsOn : l.alertsOff}`}</Pill>
          <Pill tone={c.telegram_machine_alerts ? "ok" : "muted"}>{`Machine warnings: ${c.telegram_machine_alerts ? l.alertsOn : l.alertsOff}`}</Pill>
          <span className="text-xs text-muted">{l.alertsNote}</span>
        </div>
      </Panel>

      <Panel title={locale === "so" ? "BTCUSD · New York TEST scanner" : locale === "ar" ? "ماسح BTCUSD · جلسة نيويورك التجريبية" : "BTCUSD · New York TEST scanner"}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="BTC scanner" value={cryptoStatus.replaceAll("_", " ").toUpperCase()} tone={cryptoTone} hint={cryptoFresh ? "Heartbeat online" : "Heartbeat stale / missing"} />
          <Stat label="New York session" value={String(cryptoInfo.session ?? "New York")} tone={cryptoStatus === "waiting_session" ? "warn" : "ok"} hint={String(cryptoInfo.session_hours ?? "08:00–17:00 America/New_York")} />
          <Stat label="Coinbase BTCUSD candles" value={String(cryptoMarketInfo.stored ?? 0)} tone={cryptoMarket?.status === "ok" ? "ok" : "warn"} hint={String(cryptoMarketInfo.provider ?? "Coinbase Exchange BTC-USD")} />
          <Stat label="Scanner result" value={String(cryptoInfo.candidates ?? 0) + " candidate(s)"} tone={cryptoStatus === "test_signal_sent" ? "ok" : cryptoTone} hint={cryptoAlertText} />
        </div>
        <div className="mt-4 flex flex-wrap gap-4 text-xs text-muted">
          <span>Last closed M15: <strong className="text-slate-200">{cryptoLastBar}</strong></span>
          <span>History M15/H1/H4: <strong className="text-slate-200">{cryptoBars.M15 ?? "—"} / {cryptoBars.H1 ?? "—"} / {cryptoBars.H4 ?? "—"}</strong></span>
          <span>Customer delivery: <strong className="text-slate-200">OFF</strong></span>
          <span>Member Telegram: <strong className="text-slate-200">OFF</strong></span>
          <span>Execution: <strong className="text-slate-200">OFF</strong></span>
        </div>
      </Panel>

      <Panel title={l.sessions}>
        <div className="grid gap-3 sm:grid-cols-3">
          {sessions.map((session) => (
            <div key={session.key} className="rounded-xl border border-line bg-surface/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-white">{session.name}</p>
                <Pill tone={session.open ? "ok" : "muted"}>{session.open ? l.open : l.closed}</Pill>
              </div>
              <p className="mt-2 text-xs text-muted">{session.start}–{session.end} · {session.tz.replaceAll("_", " ")}</p>
              {session.next && <p className="mt-2 text-xs text-slate-300">{l.next}: {session.next.opens ? l.opensIn : l.closesIn} {countdown(session.next.at, nowDate)}</p>}
            </div>
          ))}
        </div>
        {nextSession?.next && <p className="mt-3 text-xs text-muted">{nextSession.name}: {nextSession.next.opens ? l.opensIn : l.closesIn} {countdown(nextSession.next.at, nowDate)} · {twoZones(nextSession.next.at, zones, locale)}</p>}
      </Panel>

      <Panel title={l.condition}>
        <div className="flex flex-wrap items-center gap-3">
          <Pill tone={conditionTone}>{conditionText}</Pill>
          <span className="text-sm text-muted">{l.price}: <strong className="text-white">{priceText}</strong></span>
          <span className="text-sm text-muted">{l.spread}: <strong className="text-white">{spreadText}</strong></span>
          {regime.at && <span className="text-xs text-muted">{l.measured}: {twoZones(regime.at, zones, locale)}</span>}
        </div>
        <p className="mt-3 text-xs text-muted">{regime.reason}</p>
        <p className="mt-1 text-xs text-muted">{l.reason}</p>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { href: "/admin/machine/payments", icon: Wallet, label: l.pendingPayments, value: waiting, warn: waiting > 0 },
          { href: "/admin/machine/subscriptions", icon: ReceiptText, label: l.activeSubs, value: activeSubs },
          { href: "/admin/machine/telegram", icon: Bot, label: l.linkedTelegram, value: linked },
          { href: "/admin/machine/backtests", icon: FlaskConical, label: l.jobs, value: `${jobs}/10` },
          { href: "/admin/machine/signals", icon: Zap, label: l.activeSignals, value: activeSignals },
        ].map((item) => (
          <Link key={item.href} href={item.href} className={`card card-hover flex items-center gap-3 p-4 ${item.warn ? "border-amber-400/50" : ""}`}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-400/10 text-amber-300"><item.icon size={18} /></span>
            <span className="min-w-0"><span className="block font-display text-xl font-bold text-white">{item.value}</span><span className="block truncate text-xs text-muted">{item.label}</span></span>
          </Link>
        ))}
      </div>

      <Panel title={l.workers}>
        {m.heartbeats.length === 0 ? (
          <p className="notice-info">{l.noWorkers}</p>
        ) : (
          <ul className="divide-y divide-line">
            {m.heartbeats.map((beat) => (
              <li key={beat.worker} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="font-mono text-slate-200">{beat.worker}</span>
                <span className="flex items-center gap-3 text-xs text-muted">{formatDate(beat.last_seen, locale)} <Pill tone={m.fresh(beat) && beat.status !== "error" ? "ok" : "bad"}>{m.fresh(beat) ? beat.status.toUpperCase() : l.workerOffline}</Pill></span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={l.issues}>
        {logRows.length ? (
          <ul className="divide-y divide-line">
            {logRows.map((entry, index) => (
              <li key={`${entry.worker}-${entry.created_at}-${index}`} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-2"><Pill tone={entry.level === "error" ? "bad" : "warn"}>{entry.level.toUpperCase()}</Pill><span className="font-mono text-xs text-muted">{entry.worker}</span></div>
                  <p className="mt-1 break-words text-slate-200">{entry.message}</p>
                </div>
                <span className="shrink-0 text-xs text-muted">{formatDate(entry.created_at, locale)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">{l.noIssues}</p>}
      </Panel>
    </div>
  );
}
