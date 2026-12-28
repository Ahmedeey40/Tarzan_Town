import type { Locale } from "../i18n";

/** Words of the per-machine admin pages (Somali first). */
const so = {
  machines: "Mashiinada", machinesText: "Mashiin kasta waa product gooni ah oo leh admin u gaar ah, signals u gaar ah iyo macaamiil u gaar ah.",
  overview: "Guud", signals: "Signals", results: "Natiijooyin", backtests: "Backtest", strategy: "Strategy",
  running: "WUU SHAQEYNAYAA", stopped: "WUU DANSAN YAHAY", research: "RESEARCH", validated: "LA XAQIIJIYAY", validating: "TIJAABO SOCOTA", failed: "LA DIIDAY",
  version: "Version", product: "Product", hidden: "qarsoon", visible: "muuqda",
  controls: "Controls", controlsText: "Hal riix: ON ama OFF. Xeerarka strategy-ga lama beddeli karo halkan — waa kuwii la xaqiijiyay.",
  sw_master: "Mashiinka", sw_xauusd: "XAUUSD", sw_btcusd: "BTCUSD (macaamiisha subscription-ka leh)", sw_scalp: "SCALP signals", sw_normal: "NORMAL signals", sw_telegram: "Telegram", sw_backtesting: "Backtester",
  on: "ON", off: "OFF", start: "START", stop: "STOP", saving: "Waa la kaydinayaa…",
  lockedResearch: "Mashiinkan weli ma laha version la xaqiijiyay: lama shidi karo ilaa backtest iyo validation ay ka gudbaan.",
  streams: "Suuqyada iyo noocyada", streamsText: "Xaaladda dhabta ah ee scanner-ka, sida uu backend-ku u qoray.",
  waiting: "Setup sax ah ayaa la sugayaa", signal: "Signal ayaa la diray", marketClosed: "Suuqa wuu xiran yahay", off2: "OFF", error: "Cilad", newsWait: "Xogta news-ka ma diyaarsana", candleWait: "Candle-ka xiga ayaa la sugayaa", noScan: "Weli lama baarin",
  lastCandle: "Candle-kii u dambeeyay", rejected: "Waxa la diiday (daaqadda la baaray)", openTrades: "Trade furan",
  latestSignals: "Signals-kii u dambeeyay", noSignals: "Weli signal ma jiro. Mashiinku wuu sugaa ilaa setup sax ah yimaado — signal la'aan waa caadi.",
  time: "Waqti", symbol: "Suuq", kind: "Nooc", side: "Jiho", entry: "Entry", sl: "SL", tp: "TP", status: "Xaalad", r: "R",
  buy: "BUY", sell: "SELL", st_active: "Furan", st_tp1: "TP", st_tp2: "TP2", st_tp3: "TP3", st_stopped: "SL", st_breakeven: "Breakeven", st_closed: "Waqti / toddobaad", st_invalidated: "La buriyay",
  live: "Natiijada live-ka (forward test)", liveText: "Trade-yada dhabta ah ee mashiinku diray tan iyo markii la shiday, sida tracker-ku u xisaabiyay.",
  backtestResults: "Natiijada validation-ka (backtest)", trades: "Trades", winRate: "Win rate", pf: "PF", net: "Natiijo", dd: "Max DD", wins: "Guul", losses: "Khasaare",
  caveat: "Digniin", runBacktest: "Bilow backtest", runText: "Hal riix: mashiinku wuxuu isticmaalaa xeerarkiisa iyo timeframe-yadiisa. Natiijadu waxay ka muuqan doontaa liiska hoose.",
  jobs: "Backtest-yada", noJobs: "Weli backtest ma jiro.", progress: "Horumar", open: "Fur",
  rules: "Xeerarka strategy-ga", attempts: "Isku-dayada research-ka", noAttempts: "Weli ma jiro.",
  docs: "Dukumentiga oo dhan", classification: "Nooca", target: "Target",
};
type Words = typeof so;
const en: Words = {
  machines: "Machines", machinesText: "Each machine is a separate product with its own admin, signals and subscribers.",
  overview: "Overview", signals: "Signals", results: "Results", backtests: "Backtests", strategy: "Strategy",
  running: "RUNNING", stopped: "STOPPED", research: "RESEARCH", validated: "VALIDATED", validating: "TESTING", failed: "REJECTED",
  version: "Version", product: "Product", hidden: "hidden", visible: "visible",
  controls: "Controls", controlsText: "One tap: ON or OFF. The strategy's rules cannot be changed here — they are the validated ones.",
  sw_master: "Machine", sw_xauusd: "XAUUSD", sw_btcusd: "BTCUSD (subscribers)", sw_scalp: "SCALP signals", sw_normal: "NORMAL signals", sw_telegram: "Telegram", sw_backtesting: "Backtester",
  on: "ON", off: "OFF", start: "START", stop: "STOP", saving: "Saving…",
  lockedResearch: "This machine has no validated version yet: it cannot be switched on until backtesting and validation pass.",
  streams: "Markets and classifications", streamsText: "The scanner's real state, as the backend recorded it.",
  waiting: "Waiting for a valid setup", signal: "Signal sent", marketClosed: "Market closed", off2: "OFF", error: "Error", newsWait: "News calendar not ready", candleWait: "Waiting for the next candle", noScan: "Not scanned yet",
  lastCandle: "Last candle", rejected: "Rejected (scanned window)", openTrades: "Open trades",
  latestSignals: "Latest signals", noSignals: "No signal yet. The machine waits for a valid setup — no signal is normal.",
  time: "Time", symbol: "Market", kind: "Type", side: "Side", entry: "Entry", sl: "SL", tp: "TP", status: "Status", r: "R",
  buy: "BUY", sell: "SELL", st_active: "Open", st_tp1: "TP", st_tp2: "TP2", st_tp3: "TP3", st_stopped: "SL", st_breakeven: "Break-even", st_closed: "Time / week", st_invalidated: "Invalidated",
  live: "Live results (forward test)", liveText: "Real trades the machine sent since it was switched on, as the tracker measured them.",
  backtestResults: "Validation results (backtest)", trades: "Trades", winRate: "Win rate", pf: "PF", net: "Net", dd: "Max DD", wins: "Wins", losses: "Losses",
  caveat: "Caveat", runBacktest: "Run a backtest", runText: "One tap: the machine uses its own rules and timeframes. The result appears in the list below.",
  jobs: "Backtests", noJobs: "No backtest yet.", progress: "Progress", open: "Open",
  rules: "Strategy rules", attempts: "Research attempts", noAttempts: "None yet.",
  docs: "Full document", classification: "Type", target: "Target",
};
const ar: Words = { ...en, machines: "الآلات", overview: "نظرة عامة", signals: "الإشارات", results: "النتائج", backtests: "الاختبار", strategy: "الاستراتيجية", on: "تشغيل", off: "إيقاف", start: "ابدأ", stop: "أوقف" };

export const machineWords = (locale: Locale): Words => (locale === "so" ? so : locale === "ar" ? ar : en);
export type MachineWords = Words;
