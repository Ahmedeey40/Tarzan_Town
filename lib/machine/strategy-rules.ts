// What each XAUUSD strategy checks, written from the engine code (supabase/functions/machine/engine/strategies).
// Shown in the backtest report next to the strategy's results, so the report says which rules produced them.

type Words = { so: string; en: string; ar: string };

export type StrategyRole = "primary" | "vote" | "filter";

export const STRATEGY_RULES: Record<string, { role: StrategyRole; rules: Words }> = {
  ict: {
    role: "primary",
    rules: {
      so: "Kill zone London ama New York gudihiisa: qiimuhu wuxuu qaataa liquidity (sweep), kadib structure-ka ayuu ku beddelaa displacement wuxuuna reebaa FVG. Entry: limit order bartamaha FVG-ga. SL: sweep-ka gadaashiisa. Jihadu waa inay la mid tahay trend-ka H4.",
      en: "Inside the London or New York kill zone: price sweeps liquidity, then shifts structure with displacement and leaves a fair value gap. Entry: limit order in the middle of the gap. Stop: beyond the sweep. The direction must match the H4 trend.",
      ar: "داخل منطقة القتل في لندن أو نيويورك: يأخذ السعر السيولة، ثم يكسر الهيكل بإزاحة قوية ويترك فجوة قيمة عادلة. الدخول: أمر معلق في منتصف الفجوة. الوقف: خلف الاكتساح. يجب أن يوافق الاتجاه اتجاه H4.",
    },
  },
  smc: {
    role: "primary",
    rules: {
      so: "Trend-ka H4 iyo H1 waa isku jiho. H1 wuxuu jebiyaa structure (BOS) wuxuuna reebaa order block. Qiimuhu wuu ku soo noqdaa order block-ga, M5-na wuxuu xaqiijiyaa structure shift ama pattern.",
      en: "The H4 and H1 trends agree. H1 breaks structure (BOS) and leaves an order block. Price returns into the order block and M5 confirms with a structure shift or a pattern.",
      ar: "اتجاه H4 وH1 متوافقان. يكسر H1 الهيكل (BOS) ويترك كتلة أوامر. يعود السعر إلى الكتلة ويؤكد M5 بتغير في الهيكل أو بنموذج شموع.",
    },
  },
  amd: {
    role: "primary",
    rules: {
      so: "Range-ka Aasiya waa accumulation. London wuxuu jebiyaa hal dhinac (manipulation) kadibna gudaha ayuu dib ugu xirmaa. Trade-ku wuxuu u socdaa dhinaca kale ee range-ka (distribution).",
      en: "The Asian range is accumulation. London runs one side of it (manipulation) and closes back inside. The trade goes toward the other side (distribution).",
      ar: "نطاق آسيا هو التجميع. تكسر لندن أحد جانبيه (التلاعب) ثم تغلق داخله. تتجه الصفقة نحو الجانب الآخر (التوزيع).",
    },
  },
  sr: {
    role: "primary",
    rules: {
      so: "Heerar ay swing-yada H1 isku urursan yihiin (ugu yaraan 2 taabasho). Candle rejection ah oo heerka ku dhaca ayaa entry ah.",
      en: "Levels where H1 swings cluster (at least two touches). A rejection candle at a level is the entry.",
      ar: "مستويات تتجمع عندها قمم وقيعان H1 (لمستان على الأقل). شمعة رفض عند المستوى هي الدخول.",
    },
  },
  breakout: {
    role: "primary",
    rules: {
      so: "Heer horey loo yaqaan (S/R, ama high/low maalinta ama toddobaadka hore). Candle xoog leh ayaa dhinaca kale ku xirma. Retest-ka koowaad ma xirmo heerka gudihiisa. Candle xaqiijin ah kadib, entry waa furitaanka xiga. SL: retest-ka gadaashiisa.",
      en: "A level known before (S/R, or the previous day's or week's high/low). A strong candle closes beyond it. The first retest does not close back inside. After a confirmation candle, entry at the next open. Stop: beyond the retest.",
      ar: "مستوى معروف مسبقاً (دعم/مقاومة أو قمة/قاع اليوم أو الأسبوع السابق). تغلق شمعة قوية خلفه. لا تغلق إعادة الاختبار الأولى داخله. بعد شمعة تأكيد يكون الدخول عند الافتتاح التالي. الوقف: خلف إعادة الاختبار.",
    },
  },
  price_action: {
    role: "primary",
    rules: {
      so: "Jihada waxaa bixiya structure-ka H1. Pattern rejection ah ayaa ku dhaca heer muhiim ah (S/R, high/low maalinta ama toddobaadka hore, Aasiya). Candle-ka xiga waa inuu ka gudbaa pattern-ka; entry waa furitaanka xiga. Pattern keligiis trade ma sameeyo.",
      en: "H1 structure gives the direction. A rejection pattern forms at a key level (S/R, previous day or week high/low, Asian high/low). The next candle must close beyond the pattern; entry at the following open. A pattern alone never makes a trade.",
      ar: "يحدد هيكل H1 الاتجاه. يتشكل نموذج رفض عند مستوى مهم (دعم/مقاومة، قمة/قاع اليوم أو الأسبوع السابق، آسيا). يجب أن تغلق الشمعة التالية خلف النموذج، والدخول عند الافتتاح التالي. النموذج وحده لا يصنع صفقة.",
    },
  },
  bbr_fvg: {
    role: "primary",
    rules: {
      so: "M5, ka baxsan saacadaha London iyo New York: trend, dib ugu noqosho breaker block uu FVG la socdo, wick rejection, range yar, kadib ku xirmid range-ka dhankiisa kale. Entry: limit retest. SL: wick-ka gadaashiisa. TP: 3R.",
      en: "M5, outside London and New York hours: trend, a pullback into a breaker block with a fair value gap, wick rejection, a small range, then a close beyond the range. Entry: limit retest. Stop: beyond the wick. Target: 3R.",
      ar: "M5 خارج ساعات لندن ونيويورك: اتجاه، ثم ارتداد إلى كتلة كاسرة معها فجوة قيمة عادلة، ورفض بالذيل، ونطاق صغير، ثم إغلاق خلف النطاق. الدخول: إعادة اختبار بأمر معلق. الوقف: خلف الذيل. الهدف: 3R.",
    },
  },
  technical: {
    role: "vote",
    rules: {
      so: "EMA 20/50, RSI iyo MACD. Keligiis trade ma sameeyo; wuxuu codeeyaa oo keliya marka strategy-yo badan isku raacaan (consensus).",
      en: "EMA 20/50, RSI and MACD. Never trades alone; it only votes when several strategies agree (consensus).",
      ar: "EMA 20/50 وRSI وMACD. لا يتداول وحده؛ يصوّت فقط عند اتفاق عدة استراتيجيات.",
    },
  },
  news: {
    role: "filter",
    rules: {
      so: "Filter: jiho uma codeeyo. Ilaalinta wararka (Admin → News) ayaa xannibta signal-yada cusub ee ku dhow war high-impact ah.",
      en: "A filter: it never votes for a direction. News protection (Admin → News) blocks new signals around high-impact events.",
      ar: "مرشح: لا يصوّت لاتجاه. حماية الأخبار (الإدارة ← الأخبار) تمنع الإشارات الجديدة قرب الأخبار عالية التأثير.",
    },
  },
};

/** Setup and context timeframes the engine uses for each entry timeframe (engine/types.ts LADDER). */
export const TIMEFRAME_LADDER: Record<string, { setup: string; context: string }> = {
  M1: { setup: "M15", context: "H1" },
  M5: { setup: "H1", context: "H4" },
  M15: { setup: "H1", context: "H4" },
  M30: { setup: "H4", context: "D1" },
  H1: { setup: "H4", context: "D1" },
  H4: { setup: "D1", context: "D1" },
  D1: { setup: "D1", context: "D1" },
};

/** The live XAUUSD scanner's timeframe: M5 entry, H1 setup, H4 context. One-click backtests use the same. */
export const LIVE_ENTRY_TIMEFRAME = "M5";

/** First day of the XAUUSD history the backtester can load. */
export const HISTORY_START = "2017-01-19";
