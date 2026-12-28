import Link from "next/link";
import { Bot, FlaskConical, ReceiptText, Wallet, Zap } from "lucide-react";
import { MachineSwitch } from "@/components/admin/machine-forms";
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

const TF_MS: Record<string, number> = { M5: 300_000, M15: 900_000, H1: 3_600_000, H4: 14_400_000 };
const FEED_TFS = ["M5", "M15", "H1", "H4"];

/** Words of the SignalNest-style overview: one 24/7 switch, the data table and the two machines side by side. */
const VIEW = {
  en: {
    h24: "Machine 24/7", working: "Running", off: "Off", paused: "Paused", marketClosed: "Market closed", noAnswer: "Not responding",
    lastAt: "last", never: "not yet", goldClosedBtcRuns: "XAUUSD closed · BTCUSD runs 24/7",
    data: "Market data", flowing: "Flowing", goldClosed: "Gold market closed", dataStopped: "Stopped", none: "None",
    h24Note: "The server runs the machine every minute. Your computer can be off.",
    stepCron: "Machine runs every minute", stepCronNote: "Supabase cron calls the machine.",
    stepData: "Market data (BiQuote)", stepXau: "XAUUSD scanner", stepBtc: "BTCUSD scanner (24/7)", stepTelegram: "Telegram",
    telegramOn: "Signals go to admins and active members.", telegramOff: "Off: signals are kept but not sent.",
    switchOn: "Turn on 24/7", switchOff: "Turn off", confirmOff: "Turn the machine off? No new signals will be sent.",
    feedTitle: "Data received", feedClosedNote: "Gold is closed now. BTCUSD keeps updating 24/7.",
    symbol: "Symbol", cellFlowing: "flowing", cellClosed: "closed", cellStopped: "stopped", cellNone: "none",
    strategiesOn: "strategies on", vote: "vote only", rules: "Rules", lastSignal: "Last signal", noSignal: "none yet",
    members: "Members", telegram: "Telegram", on: "ON", offShort: "OFF", execution: "Execution", ready: "READY", scanning: "SCANNING",
    xauFrames: "M5 entry · H1 setup · H4 context", btcFrames: "Day Trade: M15 · H1 · H4 — Scalp: M5 · M15 · H1",
    rulesText: (rr: number, cost: number | null, dir: string, cap: number | null) => `min RR ${rr} · cost ≤ ${cost ? Math.round(cost * 100) + "%" : "off"} · ${dir === "off" ? "each strategy alone" : "one direction"} · ${cap ? cap + " a day" : "no daily limit"}`,
  },
  so: {
    h24: "Mashiinka 24/7", working: "Wuu shaqaynayaa", off: "Wuu damsan yahay", paused: "Waa la hakiyay", marketClosed: "Suuqu wuu xiran yahay", noAnswer: "Ma jawaabayo",
    lastAt: "ugu dambayn", never: "weli ma shaqayn", goldClosedBtcRuns: "XAUUSD waa xiran · BTCUSD 24/7 ayuu socdaa",
    data: "Xogta suuqa", flowing: "Way socotaa", goldClosed: "Dahabku wuu xiran yahay", dataStopped: "Way istaagtay", none: "Ma jirto",
    h24Note: "Server-ka ayaa mashiinka socodsiinaya daqiiqad kasta. Computer-kaaga waad damin kartaa.",
    stepCron: "Mashiinku daqiiqad kasta wuu shaqeeyaa", stepCronNote: "Cron-ka Supabase ayaa mashiinka waca.",
    stepData: "Xogta suuqa (BiQuote)", stepXau: "Scanner-ka XAUUSD", stepBtc: "Scanner-ka BTCUSD (24/7)", stepTelegram: "Telegram",
    telegramOn: "Signal-yada waxaa hela admin-ka iyo macaamiisha firfircoon.", telegramOff: "Wuu damsan yahay: signal-yada waa la kaydiyaa, lama diro.",
    switchOn: "Shid 24/7", switchOff: "Dami", confirmOff: "Mashiinka ma damisaa? Signal cusub lama dirayo.",
    feedTitle: "Xogta la helay", feedClosedNote: "Dahabku hadda wuu xiran yahay. BTCUSD 24/7 ayuu cusboonaanayaa.",
    symbol: "Calaamad", cellFlowing: "socota", cellClosed: "xiran", cellStopped: "istaagtay", cellNone: "ma jirto",
    strategiesOn: "strategy ayaa shidan", vote: "codeyn keliya", rules: "Xeerarka", lastSignal: "Signal-kii ugu dambeeyey", noSignal: "weli ma jiro",
    members: "Macaamiisha", telegram: "Telegram", on: "SHIDAN", offShort: "DAMSAN", execution: "Fulin", ready: "DIYAAR", scanning: "WUU BAARAYAA",
    xauFrames: "M5 entry · H1 setup · H4 context", btcFrames: "Day Trade: M15 · H1 · H4 — Scalp: M5 · M15 · H1",
    rulesText: (rr: number, cost: number | null, dir: string, cap: number | null) => `min RR ${rr} · kharash ≤ ${cost ? Math.round(cost * 100) + "%" : "off"} · ${dir === "off" ? "strategy kasta keligeed" : "hal jiho"} · ${cap ? cap + " maalintii" : "xad maalinle ah ma jiro"}`,
  },
  ar: {
    h24: "الآلة 24/7", working: "تعمل", off: "متوقفة", paused: "متوقفة مؤقتاً", marketClosed: "السوق مغلق", noAnswer: "لا تستجيب",
    lastAt: "آخر", never: "لم تعمل بعد", goldClosedBtcRuns: "XAUUSD مغلق · BTCUSD يعمل 24/7",
    data: "بيانات السوق", flowing: "تتدفق", goldClosed: "سوق الذهب مغلق", dataStopped: "توقفت", none: "لا توجد",
    h24Note: "الخادم يشغّل الآلة كل دقيقة. يمكنك إطفاء جهازك.",
    stepCron: "الآلة تعمل كل دقيقة", stepCronNote: "مهمة Supabase المجدولة تستدعي الآلة.",
    stepData: "بيانات السوق (BiQuote)", stepXau: "ماسح XAUUSD", stepBtc: "ماسح BTCUSD (24/7)", stepTelegram: "تيليجرام",
    telegramOn: "تصل الإشارات إلى المسؤولين والأعضاء النشطين.", telegramOff: "متوقف: تُحفظ الإشارات ولا تُرسل.",
    switchOn: "تشغيل 24/7", switchOff: "إيقاف", confirmOff: "إيقاف الآلة؟ لن تُرسل إشارات جديدة.",
    feedTitle: "البيانات المستلمة", feedClosedNote: "سوق الذهب مغلق الآن. BTCUSD يتحدث على مدار الساعة.",
    symbol: "الرمز", cellFlowing: "تتدفق", cellClosed: "مغلق", cellStopped: "توقفت", cellNone: "لا توجد",
    strategiesOn: "استراتيجيات مفعّلة", vote: "تصويت فقط", rules: "القواعد", lastSignal: "آخر إشارة", noSignal: "لا توجد بعد",
    members: "الأعضاء", telegram: "تيليجرام", on: "مفعل", offShort: "متوقف", execution: "التنفيذ", ready: "جاهز", scanning: "يفحص",
    xauFrames: "M5 دخول · H1 إعداد · H4 سياق", btcFrames: "تداول يومي: M15 · H1 · H4 — سكالب: M5 · M15 · H1",
    rulesText: (rr: number, cost: number | null, dir: string, cap: number | null) => `أدنى RR ${rr} · التكلفة ≤ ${cost ? Math.round(cost * 100) + "%" : "متوقف"} · ${dir === "off" ? "كل استراتيجية وحدها" : "اتجاه واحد"} · ${cap ? cap + " يومياً" : "بلا حد يومي"}`,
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
  const v = VIEW[locale as keyof typeof VIEW] ?? VIEW.en;
  const lastCandle = async (symbol: string, tf: string) => {
    let query = m.db.from("market_candles").select("t").eq("symbol", symbol).eq("tf", tf);
    if (symbol === "BTCUSD") query = query.eq("source", "biquote");
    const { data } = await query.order("t", { ascending: false }).limit(1).maybeSingle();
    return (data?.t as string | undefined) ?? null;
  };
  const lastSignal = async (symbol: string) => {
    const { data } = await m.db.from("trading_signals").select("direction, entry, created_at").eq("symbol", symbol).order("created_at", { ascending: false }).limit(1).maybeSingle();
    return data as { direction: string; entry: number; created_at: string } | null;
  };
  const [feedRows, strategyResult, lastXau, lastBtc] = await Promise.all([
    Promise.all(["XAUUSD", "BTCUSD"].map(async (symbol) => ({ symbol, cells: await Promise.all(FEED_TFS.map(async (tf) => ({ tf, at: await lastCandle(symbol, tf) }))) }))),
    m.db.from("strategies").select("key, name, enabled, implemented").order("sort"),
    lastSignal("XAUUSD"),
    lastSignal("BTCUSD"),
  ]);
  const market = marketState(m.settings.market_hours);
  const scanner = m.heartbeats.find((beat) => beat.worker === "signal_scanner");
  const live = (sources.data ?? []).filter((source) => source.kind === "live");
  const liveSource = live[0];
  const c = m.settings.controls;
  const scannerFresh = Boolean(scanner && m.fresh(scanner) && (market !== "open" ? scanner.status === (market === "break" ? "market_break" : "market_closed") : true));
  const regime = marketCondition((candleResult.data ?? []) as Candle[], nowDate);
  const candleFresh = Boolean(regime.at && nowDate.getTime() - (Date.parse(regime.at) + 5 * 60_000) < 10 * 60_000);
  const conditionKey = market !== "open" ? "marketClosedCondition" : candleFresh ? regime.key : "unavailable";
  const conditionText = l[conditionKey as keyof typeof l] ?? l.unavailable;
  const conditionTone: Tone = conditionKey === "normal" ? "ok" : conditionKey === "range" ? "info" : conditionKey === "unavailable" ? "muted" : "warn";
  const sessions = m.settings.sessions.list.map((session) => {
    const open = sessionOpen(session, nowDate);
    const next = nextSessionChange(session, nowDate);
    return { ...session, open, next };
  });
  const nextSession = sessions.filter((session) => session.next).sort((a, b) => a.next!.at.getTime() - b.next!.at.getTime())[0];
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
  const priceText = regime.price == null ? "—" : regime.price.toFixed(2);
  const spreadText = regime.spread == null ? "—" : regime.spread.toFixed(2);
  const cryptoScanner = m.heartbeats.find((beat) => beat.worker === "crypto_signal_scanner");
  const cryptoFresh = Boolean(cryptoScanner && m.fresh(cryptoScanner));
  const logRows = logsResult.data ?? [];
  // ---- SignalNest-style overview ----
  const running = c.master && c.auto && c.scanner && c.signals;
  const tickAlive = m.heartbeats.some((beat) => ["market_data", "machine_alerts"].includes(beat.worker) && m.fresh(beat));
  const xauScannerOk = Boolean(scanner && m.fresh(scanner));
  const cellState = (symbol: string, tf: string, at: string | null) => {
    if (!at) return "none";
    if (nowDate.getTime() - Date.parse(at) < 3 * TF_MS[tf] + 10 * 60_000) return "flowing";
    return symbol === "XAUUSD" && market !== "open" ? "closed" : "stopped";
  };
  const xauM5 = cellState("XAUUSD", "M5", feedRows[0].cells[0].at);
  const h24 = !c.master ? { value: v.off, tone: "muted" as Tone }
    : !running ? { value: v.paused, tone: "warn" as Tone }
    : !tickAlive ? { value: v.noAnswer, tone: "bad" as Tone }
    : market !== "open" ? (cryptoFresh ? { value: v.working, tone: "ok" as Tone, hint: v.goldClosedBtcRuns } : { value: v.marketClosed, tone: "warn" as Tone })
    : xauScannerOk ? { value: v.working, tone: "ok" as Tone } : { value: v.noAnswer, tone: "bad" as Tone };
  const h24Hint = ("hint" in h24 && h24.hint) || (scanner ? `${v.lastAt} ${twoZones(scanner.last_seen, zones, locale)}` : v.never);
  const dataState = market !== "open" ? { value: v.goldClosed, tone: "warn" as Tone } : xauM5 === "flowing" ? { value: v.flowing, tone: "ok" as Tone } : xauM5 === "none" ? { value: v.none, tone: "bad" as Tone } : { value: v.dataStopped, tone: "bad" as Tone };
  const strategies = (strategyResult.data ?? []) as { key: string; name: string; enabled: boolean; implemented: boolean }[];
  const xauOn = strategies.filter((row) => row.enabled && row.implemented && !["crypto_trend", "btc_setup", "news"].includes(row.key));
  const xauTrading = xauOn.filter((row) => row.key !== "technical");
  const btcSettings = m.settings.btc as unknown as Record<string, unknown>;
  const btcMembers = btcSettings.visibility === "public" && btcSettings.customer_delivery_enabled === true && btcSettings.member_telegram_enabled === true;
  const btcBeat = (worker: string) => {
    const beat = m.heartbeats.find((row) => row.worker === worker);
    const info = (beat?.info ?? {}) as Record<string, unknown>;
    const checks = Array.isArray(info.checks) ? (info.checks as { label: string; ok: boolean }[]) : [];
    return {
      status: beat?.status ?? "—", progress: Number(info.progress ?? checks.filter((x) => x.ok).length), required: Number(info.required ?? 7),
      direction: typeof info.direction === "string" ? info.direction.toUpperCase() : "", missing: checks.filter((x) => !x.ok).map((x) => x.label).slice(0, 2),
    };
  };
  const btcDay = btcBeat("btc_day_trade"), btcScalp = btcBeat("btc_scalp");
  const risk = m.settings.risk as unknown as Record<string, unknown>;
  const rulesText = v.rulesText(Number(risk.min_rr ?? 2), typeof risk.max_cost_r === "number" ? risk.max_cost_r : null, String(risk.direction_rule ?? "off"), typeof risk.max_signals_per_day === "number" ? risk.max_signals_per_day : null);
  const steps = [
    { done: tickAlive, title: v.stepCron, note: v.stepCronNote },
    { done: market !== "open" || xauM5 === "flowing", title: v.stepData, note: liveSource?.name ?? "BiQuote" },
    { done: market !== "open" || xauScannerOk, title: v.stepXau, note: scanner ? `${v.lastAt} ${twoZones(scanner.last_seen, zones, locale)}` : v.never },
    { done: cryptoFresh, title: v.stepBtc, note: cryptoScanner ? `${v.lastAt} ${twoZones(cryptoScanner.last_seen, zones, locale)}` : v.never },
    { done: c.telegram, title: v.stepTelegram, note: c.telegram ? v.telegramOn : v.telegramOff },
  ];
  const cellTone: Record<string, Tone> = { flowing: "ok", closed: "muted", stopped: "bad", none: "bad" };
  const cellWord: Record<string, string> = { flowing: v.cellFlowing, closed: v.cellClosed, stopped: v.cellStopped, none: v.cellNone };
  const signalLine = (row: { direction: string; entry: number; created_at: string } | null, digits: number) =>
    row ? `${row.direction.toUpperCase()} · ${Number(row.entry).toFixed(digits)} · ${twoZones(row.created_at, zones, locale)}` : v.noSignal;
  return (
    <div className="space-y-6">
      <PageTitle title={t("admin.machine")} text={twoZones(nowDate, zones, locale)} />
      {product.data && !product.data.published && (
        <p className="notice-info">{l.productHidden} <Link className="underline" href={`/products/${product.data.slug}`}>{l.openProduct}</Link></p>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={v.h24} value={h24.value} tone={h24.tone} hint={h24Hint} />
        <Stat label={v.data} value={dataState.value} tone={dataState.tone} hint={`XAUUSD ${priceText} · spread ${spreadText}`} />
        <Stat label="🥇 XAUUSD · Scalp (M5)" value={`${xauTrading.length} ${v.strategiesOn}`} tone={!running ? "muted" : market !== "open" ? "warn" : xauScannerOk ? "ok" : "bad"} hint={scannerHint} />
        <Stat label="🪙 BTCUSD · Day Trade / Scalp" value={`☀️ ${btcDay.progress}/${btcDay.required} · ⚡ ${btcScalp.progress}/${btcScalp.required}`} tone={cryptoFresh ? "ok" : "bad"} hint={cryptoScanner ? `${v.lastAt} ${twoZones(cryptoScanner.last_seen, zones, locale)}` : v.never} />
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="24/7" note={v.h24Note}>
          <ol className="space-y-3">
            {steps.map((step, index) => (
              <li key={step.title} className="flex items-start gap-3">
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-bold ${step.done ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200" : "border-rose-500/40 bg-rose-500/10 text-rose-200"}`}>{step.done ? "✓" : index + 1}</span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">{step.title}</p>
                  <p className="text-xs leading-5 text-muted">{step.note}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <MachineSwitch on={running} labels={{ on: v.switchOn, off: v.switchOff, confirmOff: v.confirmOff }} />
            <Pill tone={c.telegram ? "ok" : "muted"}>{`${v.telegram}: ${c.telegram ? v.on : v.offShort}`}</Pill>
          </div>
        </Panel>

        <Panel title={v.feedTitle} note={market !== "open" ? v.feedClosedNote : undefined}>
          <div className="-mx-5 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[420px] text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
                  <th className="px-3 py-2 text-start font-semibold first:ps-5 sm:first:ps-3">{v.symbol}</th>
                  {FEED_TFS.map((tf) => <th key={tf} className="px-3 py-2 text-start font-semibold">{tf}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {feedRows.map((row) => (
                  <tr key={row.symbol}>
                    <td className="px-3 py-3 font-semibold text-white first:ps-5 sm:first:ps-3">{row.symbol}</td>
                    {row.cells.map((cell) => {
                      const state = cellState(row.symbol, cell.tf, cell.at);
                      return <td key={cell.tf} className="px-3 py-3" title={cell.at ? twoZones(cell.at, zones, locale) : ""}><Pill tone={cellTone[state]}>{cellWord[state]}</Pill></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="🥇 XAUUSD">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={!running ? "muted" : market !== "open" ? "warn" : xauScannerOk ? "ok" : "bad"}>{!running ? v.off : market !== "open" ? v.marketClosed : xauScannerOk ? v.working : v.noAnswer}</Pill>
            <Pill tone={c.telegram ? "ok" : "muted"}>{`${v.members}: ${c.telegram ? v.on : v.offShort}`}</Pill>
            <Pill tone={conditionTone}>{conditionText}</Pill>
          </div>
          <p className="mt-3 font-mono text-xs text-amber-200">{v.xauFrames}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {xauOn.map((row) => <Pill key={row.key} tone={row.key === "technical" ? "muted" : "ok"}>{row.key === "technical" ? `${row.name} · ${v.vote}` : row.name}</Pill>)}
          </div>
          <p className="mt-3 text-xs text-muted">{v.rules}: {rulesText}</p>
          <p className="mt-2 text-sm text-slate-300">{v.lastSignal}: <span className="text-white">{signalLine(lastXau, 2)}</span></p>
        </Panel>

        <Panel title="🪙 BTCUSD">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={cryptoFresh ? "ok" : "bad"}>{cryptoFresh ? v.working : v.noAnswer}</Pill>
            <Pill tone={btcMembers ? "ok" : "muted"}>{`${v.members}: ${btcMembers ? v.on : v.offShort}`}</Pill>
            <Pill tone="muted">{`${v.execution}: ${v.offShort}`}</Pill>
          </div>
          <p className="mt-3 font-mono text-xs text-amber-200">{v.btcFrames}</p>
          <ul className="mt-3 space-y-2 text-sm">
            {[["☀️ Day Trade", btcDay, btcSettings.day_trade_enabled !== false], ["⚡ Scalp", btcScalp, btcSettings.scalp_enabled !== false]].map(([label, beat, on]) => {
              const b = beat as ReturnType<typeof btcBeat>;
              return (
                <li key={String(label)} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-white">{String(label)}</span>
                  <Pill tone={!on ? "muted" : b.progress >= b.required ? "ok" : "info"}>{!on ? v.offShort : `${b.progress}/${b.required}${b.direction ? " " + b.direction : ""} · ${b.progress >= b.required ? v.ready : v.scanning}`}</Pill>
                  {on && b.missing.length > 0 && <span className="text-xs text-muted">⏳ {b.missing.join(" · ")}</span>}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-sm text-slate-300">{v.lastSignal}: <span className="text-white">{signalLine(lastBtc, 2)}</span></p>
        </Panel>
      </div>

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
