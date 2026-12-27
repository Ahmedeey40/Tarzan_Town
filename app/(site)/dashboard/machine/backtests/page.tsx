import Link from "next/link";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";
import { supabaseServer } from "@/lib/supabase/server";
import { TIMEFRAMES } from "@/lib/machine/settings";
import { createUserBacktestJob } from "@/app/actions/machine";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type Job = {
  id: string; name: string; status: string; progress: number; error: string | null;
  symbol: string; strategy_keys: string[]; timeframes: string[]; date_from: string; date_to: string; created_at: string;
};
type Summary = {
  trades?: number; win_rate?: number; profit_factor?: number | null; total_r?: number;
  expectancy_r?: number; max_drawdown_r?: number;
};
type Metrics = { headline?: string; summary?: Summary };

const number = (value: unknown, digits = 2) => {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(digits) : "—";
};

export default async function UserBacktests({ searchParams }: { searchParams: { queued?: string; error?: string } }) {
  const { locale } = getT();
  const { user } = await getViewer();
  if (!user) return null;
  const db = supabaseServer();
  if (!db) return null;

  const [{ data: strategies }, { data: jobs }] = await Promise.all([
    db.from("strategies").select("key,name,enabled").eq("implemented", true).neq("key", "crypto_trend").order("sort"),
    db.from("backtest_jobs").select("id,name,status,progress,error,symbol,strategy_keys,timeframes,date_from,date_to,created_at")
      .eq("created_by", user.id).eq("symbol", "XAUUSD").order("created_at", { ascending: false }).limit(30),
  ]);
  const list = (jobs ?? []) as Job[];
  const { data: results } = list.length
    ? await db.from("backtest_results").select("job_id,metrics").in("job_id", list.map((job) => job.id))
    : { data: [] as { job_id: string; metrics: unknown }[] };
  const metrics = new Map((results ?? []).map((row) => [row.job_id, row.metrics as Metrics]));
  const today = new Date().toISOString().slice(0, 10);
  const so = locale === "so";
  const ar = locale === "ar";
  const label = (en: string, som: string, arabic: string) => so ? som : ar ? arabic : en;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">{label("XAUUSD Backtesting", "Backtest-ka XAUUSD", "اختبار XAUUSD")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">{label(
            "Run research backtests on every implemented XAUUSD strategy, even when it is OFF for live signals. No machine subscription is required. Live signal delivery remains limited to active machine subscribers.",
            "Ku samee backtest dhammaan strategies-ka XAUUSD ee la hirgeliyey, xitaa haddii live-ka OFF yihiin. Subscription looma baahna. Signal live ah waxaa hela macaamiisha rukunkoodu firfircoon yahay oo keliya.",
            "اختبر جميع استراتيجيات XAUUSD المنفذة حتى إن كانت متوقفة للإشارات المباشرة. لا يلزم اشتراك للاختبار؛ الإشارات المباشرة للمشتركين النشطين فقط."
          )}</p>
        </div>
        <Link href="/dashboard" className="btn-ghost btn-sm">{label("← Dashboard", "← Dashboard", "← لوحة التحكم")}</Link>
      </div>
      <p className="text-xs text-muted">{label(
        "Historical coverage varies by timeframe and provider. Only verified candles are used; incomplete date ranges are rejected rather than filled with synthetic data. News-calendar history currently starts on 2026-09-28, so older tests show the missing-news coverage explicitly.",
        "Xogta taariikhiga ahi way ku kala duwan tahay timeframe-ka iyo provider-ka. Waxaa la adeegsadaa candles la xaqiijiyey oo keliya; xog aan dhammaystirnayn laguma buuxiyo xog la sameeyey. Taariikhda news calendar-ku hadda waxay ka bilaabataa 28 Sep 2026; backtest-yada ka horreeya waxay muujinayaan in news-ku maqan yahay.",
        "تختلف التغطية التاريخية حسب الإطار الزمني ومصدر البيانات. تُستخدم الشموع الموثقة فقط؛ وتُرفض الفترات غير المكتملة. يبدأ سجل الأخبار المتاح حالياً في 28 سبتمبر 2026، وتُظهر الاختبارات الأقدم نقص تغطية الأخبار."
      )}</p>

      {searchParams.queued === "1" && <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{label("Backtest queued. The worker will fetch missing history where the provider has it, then verify coverage before running.", "Backtest waa la safay. Worker-ku wuxuu soo dejinayaa xogta maqan halka provider-ku hayo, kadibna wuxuu hubinayaa coverage-ka.", "تمت إضافة الاختبار. سيجلب العامل البيانات المتاحة ثم يتحقق من التغطية قبل التشغيل.")}</p>}
      {searchParams.error && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">{label(
        searchParams.error === "strategy" ? "One or more selected strategies are not implemented for XAUUSD backtesting." : searchParams.error === "queue" ? "The job could not be queued. Check the active job limit or try again." : "Check the selected strategies, timeframes and date range.",
        searchParams.error === "strategy" ? "Mid ka mid ah strategies-ka la doortay lama hirgelin si backtest loogu sameeyo." : searchParams.error === "queue" ? "Backtest-ka lama safayn. Hubi tirada shaqooyinka socda ama mar kale isku day." : "Hubi strategies-ka, timeframes-ka iyo taariikhaha.",
        "تحقق من الاستراتيجيات والأطر الزمنية ونطاق التاريخ."
      )}</p>}

      <section className="card space-y-5 p-6">
        <div>
          <h2 className="font-display text-lg font-bold text-white">{label("New backtest", "Backtest cusub", "اختبار جديد")}</h2>
          <p className="mt-1 text-xs text-muted">{label("Choose at least one setup strategy. Technical and News are filters; select at least one setup strategy to create trades.", "Dooro ugu yaraan hal strategy oo setup sameeya. Technical iyo News waa filters; dooro setup strategy si trades loo abuuro.", "اختر استراتيجية إعداد واحدة على الأقل. Technical وNews عوامل تصفية؛ اختر استراتيجية إعداد لإنشاء الصفقات.")}</p>
        </div>
        <form action={createUserBacktestJob} className="space-y-5">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-slate-200">{label("Backtest name", "Magaca Backtest-ka", "اسم الاختبار")}</span>
            <input name="name" required minLength={2} maxLength={120} defaultValue={`XAUUSD research ${today}`} className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-white" />
          </label>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-200">{label("Implemented strategies", "Strategies-ka la hirgeliyey", "الاستراتيجيات المنفذة")}</legend>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(strategies ?? []).map((strategy) => (
                <label key={strategy.key} className="flex items-center gap-2 rounded-lg border border-line p-3 text-sm text-slate-200">
                  <input type="checkbox" name="strategy_keys" value={strategy.key} defaultChecked className="accent-amber-400" />
                  <span>{strategy.name}{strategy.enabled ? " · " + label("LIVE ON", "LIVE ON", "مباشر يعمل") : " · " + label("BACKTEST ONLY · LIVE OFF", "BACKTEST KELIYA · LIVE OFF", "اختبار فقط · مباشر متوقف")}{["technical", "news"].includes(strategy.key) ? " · " + label("filter", "filter", "مرشح") : ""}</span>
                </label>
              ))}
            </div>
            {(!strategies || strategies.length === 0) && <p className="text-xs text-muted">{label("No implemented XAUUSD strategies are currently available.", "Hadda ma jiraan strategies XAUUSD oo la hirgeliyey oo la heli karo.", "لا توجد استراتيجيات مفعّلة حالياً.")}</p>}
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-200">{label("Entry timeframes", "Timeframes-ka gelitaanka", "الأطر الزمنية للدخول")}</legend>
            <div className="flex flex-wrap gap-2">
              {TIMEFRAMES.map((tf) => (
                <label key={tf} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-slate-200">
                  <input type="checkbox" name="timeframes" value={tf} defaultChecked={tf === "M5"} className="accent-amber-400" />
                  {tf}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted">{label("BBR + FVG must run on M5 only. Uncheck BBR + FVG to test other entry timeframes.", "BBR + FVG wuxuu ku shaqeeyaa M5 oo keliya. Ka saar BBR + FVG haddii aad rabto timeframe kale.", "تعمل BBR + FVG على M5 فقط. أزل تحديدها لاختبار إطار زمني آخر.")}</p>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-sm font-medium text-slate-200">{label("From", "Laga bilaabo", "من")}</span>
              <input type="date" name="date_from" required defaultValue="2025-01-01" min="2017-01-19" className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-white" />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium text-slate-200">{label("To", "Ilaa", "إلى")}</span>
              <input type="date" name="date_to" required max={today} defaultValue="2025-12-31" className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-white" />
            </label>
          </div>
          <button type="submit" className="btn-primary btn-sm">{label("Start backtest", "Bilow Backtest", "ابدأ الاختبار")}</button>
        </form>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-display text-lg font-bold text-white">{label("Your backtests", "Backtest-yadaada", "اختباراتك")}</h2>
        {list.length === 0 ? <p className="text-sm text-muted">{label("No backtests yet. Create one above.", "Weli backtest ma samayn. Mid cusub ka bilow kore.", "لا توجد اختبارات بعد. أنشئ اختباراً أعلاه.")}</p> : (
          <ul className="divide-y divide-line">
            {list.map((job) => {
              const summary = metrics.get(job.id)?.summary;
              const tone = job.status === "done" ? "text-emerald-300" : job.status === "failed" ? "text-rose-300" : job.status === "running" ? "text-amber-300" : "text-slate-300";
              return (
                <li key={job.id} className="space-y-2 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/dashboard/machine/backtests/${job.id}`} className="font-semibold text-white hover:text-amber-200">{job.name}</Link>
                    <span className={`text-xs font-semibold uppercase ${tone}`}>{job.status}</span>
                    <span className="text-xs text-muted">{Math.round(Number(job.progress))}%</span>
                  </div>
                  <p className="text-xs text-muted">{job.strategy_keys.join(", ")} · {job.timeframes.join(", ")} · {job.date_from} → {job.date_to} · {formatDate(job.created_at, locale)}</p>
                  {job.status === "running" && <div className="h-1.5 max-w-sm overflow-hidden rounded bg-white/10"><div className="h-full bg-amber-300" style={{ width: `${Math.max(0, Math.min(100, Number(job.progress)))}%` }} /></div>}
                  {job.error && <p className="text-sm text-rose-300">{job.error}</p>}
                  {job.strategy_keys.length > 1 ? <p className="text-xs text-muted">{label("Multiple strategies run independently. Open the report for per-strategy results; totals are not combined.", "Strategies badan mid walba si gooni ah ayaa loo tijaabiyaa. Fur report-ka si aad u aragto natiijada mid kasta.", "تُختبر الاستراتيجيات المتعددة بشكل مستقل. افتح التقرير لعرض نتائج كل استراتيجية دون جمعها.")}</p> : summary && <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
                    <span>{label("Trades", "Trades", "الصفقات")}: {summary.trades ?? 0}</span>
                    <span>{label("Win rate", "Guusha", "نسبة الفوز")}: {number(summary.win_rate, 1)}%</span>
                    <span>PF: {summary.profit_factor == null ? "∞" : number(summary.profit_factor)}</span>
                    <span>{label("Net", "Natiijo", "الصافي")}: {number(summary.total_r)}R</span>
                    <span>{label("Max DD", "Drawdown", "أقصى تراجع")}: {number(summary.max_drawdown_r)}R</span>
                  </p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
