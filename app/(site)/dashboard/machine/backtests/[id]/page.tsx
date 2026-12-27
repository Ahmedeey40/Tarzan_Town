import Link from "next/link";
import { notFound } from "next/navigation";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";
import { supabaseServer } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;
const num = (value: unknown, digits = 2) => {
  if (value == null || value === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(digits) : "—";
};
const pf = (value: unknown) => value == null ? "∞" : num(value);

type Summary = {
  trades?: number; wins?: number; losses?: number; breakeven?: number; win_rate?: number;
  profit_factor?: number | null; total_r?: number; expectancy_r?: number; max_drawdown_r?: number;
  avg_hold_minutes?: number; longest_losing_streak?: number;
};
type Metrics = {
  headline?: string; summary?: Summary; streams?: Record<string, Summary>;
  notes?: string[]; period?: { from?: string; to?: string }; data_source?: string;
  cost_model?: string; engine_version?: string; timeframes?: string[];
  news_coverage?: {
    events_loaded?: number; protected_events?: number; exact_time_events?: number; date_only_events?: number;
    first_event_at?: string | null; last_event_at?: string | null; sources?: string[];
    mode?: string; before_minutes?: number; after_minutes?: number;
  };
};
type Trade = {
  id: string; strategy: string; timeframe: string; direction: string; opened_at: string;
  closed_at: string | null; entry: number; sl: number; tp1: number | null; tp2: number | null;
  tp3: number | null; outcome: string | null; r_multiple: number | null;
  session: string | null; explanation: string | null; agree: string[] | null;
};

export default async function UserBacktestReport({ params }: { params: { id: string } }) {
  const { locale } = getT();
  const { user } = await getViewer();
  if (!user) return null;
  const db = supabaseServer();
  if (!db) return null;
  if (!UUID.test(params.id)) notFound();

  const [{ data: job }, { data: result }, { data: trades }] = await Promise.all([
    db.from("backtest_jobs").select("id,name,status,progress,error,symbol,strategy_keys,timeframes,date_from,date_to,created_at")
      .eq("id", params.id).eq("created_by", user.id).maybeSingle(),
    db.from("backtest_results").select("metrics,report").eq("job_id", params.id).maybeSingle(),
    db.from("backtest_trades").select("id,strategy,timeframe,direction,opened_at,closed_at,entry,sl,tp1,tp2,tp3,outcome,r_multiple,session,explanation,agree")
      .eq("job_id", params.id).order("opened_at", { ascending: false }).limit(200),
  ]);
  if (!job) notFound();
  const metrics = (result?.metrics ?? null) as Metrics | null;
  const summary = metrics?.summary;
  const streams = Object.entries(metrics?.streams ?? {});
  const rows = (trades ?? []) as Trade[];
  const so = locale === "so";
  const ar = locale === "ar";
  const label = (en: string, som: string, arabic: string) => so ? som : ar ? arabic : en;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">{job.name}</h1>
          <p className="mt-2 text-sm text-muted">XAUUSD · {job.strategy_keys.join(", ")} · {job.timeframes.join(", ")} · {job.date_from} → {job.date_to}</p>
          <p className="mt-1 text-xs text-muted">{label("Created", "La sameeyey", "تاريخ الإنشاء")}: {formatDate(job.created_at, locale)}</p>
        </div>
        <Link href="/dashboard/machine/backtests" className="btn-ghost btn-sm">{label("← Backtests", "← Backtest-yada", "← الاختبارات")}</Link>
      </div>

      <section className="card space-y-3 p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold uppercase text-amber-300">{job.status}</span>
          <span className="text-xs text-muted">{Math.round(Number(job.progress))}%</span>
        </div>
        {job.status === "running" && <div className="h-2 overflow-hidden rounded bg-white/10"><div className="h-full bg-amber-300" style={{ width: `${Math.max(0, Math.min(100, Number(job.progress)))}%` }} /></div>}
        {job.error && <p className="text-sm text-rose-300">{job.error}</p>}
        {summary && job.strategy_keys.length === 1 ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [label("Trades", "Trades", "الصفقات"), String(summary.trades ?? 0)],
              [label("Win rate", "Guusha", "نسبة الفوز"), `${num(summary.win_rate, 1)}%`],
              ["Profit factor", "PF " + pf(summary.profit_factor)],
              [label("Net result", "Natiijada", "الصافي"), num(summary.total_r) + "R"],
              [label("Expectancy", "Celcelis", "التوقع"), num(summary.expectancy_r) + "R"],
              [label("Max drawdown", "Drawdown ugu badan", "أقصى تراجع"), num(summary.max_drawdown_r) + "R"],
              [label("Wins / Losses", "Guulo / Khasaare", "فوز / خسارة"), `${summary.wins ?? 0} / ${summary.losses ?? 0}`],
              [label("Breakeven", "Eber", "تعادل"), String(summary.breakeven ?? 0)],
            ].map(([title, value]) => (
              <div key={title} className="rounded-lg border border-line p-3">
                <p className="text-xs text-muted">{title}</p>
                <p className="mt-1 font-display text-xl font-bold text-white">{value}</p>
              </div>
            ))}
          </div>
        ) : job.strategy_keys.length > 1 ? (
          <p className="text-sm text-muted">{label("Strategies are evaluated independently. The headline summary is not a combined portfolio result; use the per-strategy table below to compare them without double-counting overlapping trades.", "Strategy kasta si gooni ah ayaa loo xisaabiyaa. Summary-ga guud ma aha portfolio la isku daray; jadwalka hoose ayaa muujinaya natiijada strategy kasta.", "تُحسب كل استراتيجية بشكل مستقل. الملخص ليس نتيجة محفظة مجمعة؛ استخدم جدول النتائج أدناه للمقارنة دون احتساب الصفقات المتداخلة مرتين.")}</p>
        ) : null}
      </section>

      {streams.length > 0 && <section className="card space-y-3 p-6">
        <h2 className="font-display text-lg font-bold text-white">{label("Strategy results", "Natiijooyinka strategy-yada", "نتائج الاستراتيجيات")}</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="text-xs text-muted"><tr><th className="py-2">Strategy</th><th>Trades</th><th>Win %</th><th>PF</th><th>Net R</th><th>Max DD</th></tr></thead>
            <tbody className="divide-y divide-line">
              {streams.map(([name, value]) => <tr key={name}>
                <td className="py-3 font-semibold text-white">{name}</td><td>{value.trades ?? 0}</td><td>{num(value.win_rate, 1)}%</td><td>{pf(value.profit_factor)}</td><td>{num(value.total_r)}R</td><td>{num(value.max_drawdown_r)}R</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </section>}

      {metrics?.notes?.length ? <section className="card space-y-2 p-6">
        <h2 className="font-display text-lg font-bold text-white">{label("Test notes and limitations", "Qoraallada iyo xaddidaadaha", "ملاحظات وقيود الاختبار")}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">{metrics.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
        <p className="text-xs text-muted">{metrics.data_source ?? ""} · {metrics.cost_model ?? ""} · Engine {metrics.engine_version ?? "—"}</p>
      </section> : null}

      {metrics?.news_coverage && <section className="card space-y-2 p-6">
        <h2 className="font-display text-lg font-bold text-white">{label("News protection coverage", "Xogta news protection", "تغطية حماية الأخبار")}</h2>
        <p className="text-sm text-slate-200">
          {label("Events loaded", "Warar la helay", "الأحداث المحمّلة")}: {metrics.news_coverage.events_loaded ?? 0} ·
          {label("Protected events", "Warar la ilaaliyey", "الأحداث المحمية")}: {metrics.news_coverage.protected_events ?? 0} ·
          {label("Exact-time", "Waqti sax ah", "وقت دقيق")}: {metrics.news_coverage.exact_time_events ?? 0} ·
          {label("Date-only", "Taariikh keliya", "تاريخ فقط")}: {metrics.news_coverage.date_only_events ?? 0}
        </p>
        <p className="text-xs text-muted">
          {label("Mode", "Habka", "الوضع")}: {metrics.news_coverage.mode ?? "—"} ·
          {metrics.news_coverage.before_minutes ?? 0}m {label("before", "ka hor", "قبل")} / {metrics.news_coverage.after_minutes ?? 0}m {label("after", "ka dib", "بعد")}
        </p>
        <p className="text-xs text-muted">
          {metrics.news_coverage.first_event_at ? new Date(metrics.news_coverage.first_event_at).toLocaleString(locale) : "—"}
          {" → "}
          {metrics.news_coverage.last_event_at ? new Date(metrics.news_coverage.last_event_at).toLocaleString(locale) : "—"}
          {metrics.news_coverage.sources?.length ? " · " + metrics.news_coverage.sources.join(", ") : ""}
        </p>
      </section>}

      <section className="card space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-white">{label("Trade history", "Taariikhda trades-ka", "سجل الصفقات")}</h2>
          <span className="text-xs text-muted">{label("Latest 200 trades maximum", "Ugu badnaan 200 trade ee ugu dambeeyey", "آخر 200 صفقة كحد أقصى")}</span>
        </div>
        {rows.length === 0 ? <p className="text-sm text-muted">{job.status === "done" ? label("No trades were produced for this selection.", "Doorashadan wax trade ah ma soo saarin.", "لم تنتج هذه الاختيارات أي صفقات.") : label("Trade rows will appear when the backtest finishes.", "Trades-ku waxay soo muuqanayaan marka backtest-ku dhammaado.", "ستظهر الصفقات بعد اكتمال الاختبار.")}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="text-muted"><tr><th className="py-2">Strategy</th><th>TF</th><th>Side</th><th>Entry</th><th>SL</th><th>TP1</th><th>Outcome</th><th>R</th><th>Session</th><th>Opened</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((trade) => <tr key={trade.id}>
                  <td className="py-3 font-semibold text-white">{trade.strategy}</td><td>{trade.timeframe}</td><td className={trade.direction === "buy" ? "text-emerald-300" : "text-rose-300"}>{trade.direction.toUpperCase()}</td>
                  <td>{num(trade.entry, 3)}</td><td>{num(trade.sl, 3)}</td><td>{num(trade.tp1, 3)}</td><td>{trade.outcome ?? "OPEN"}</td><td>{num(trade.r_multiple)}R</td><td>{trade.session ?? "—"}</td><td>{new Date(trade.opened_at).toLocaleString(locale)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
        {rows.some((trade) => trade.explanation) && <div className="space-y-2 border-t border-line pt-3">
          <h3 className="text-sm font-semibold text-white">{label("Trade explanations", "Sharaxaadda trades-ka", "تفسيرات الصفقات")}</h3>
          {rows.filter((trade) => trade.explanation).slice(0, 20).map((trade) => <p key={trade.id} className="text-xs text-muted"><strong className="text-slate-200">{trade.strategy} · {trade.direction.toUpperCase()}:</strong> {trade.explanation}</p>)}
        </div>}
      </section>
    </div>
  );
}
