import Link from "next/link";
import { JobButtons, JobForm } from "@/components/admin/machine-forms";
import { Empty, PageTitle, Panel, Pill, type Tone } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { formatDate } from "@/lib/format";
import { getT } from "@/lib/locale";

type Job = { id: string; name: string; symbol: string; strategy_keys: string[]; timeframes: string[]; date_from: string; date_to: string; status: string; progress: number; error: string | null; created_at: string };
const TONE: Record<string, Tone> = { queued: "info", running: "ok", paused: "warn", cancelled: "muted", done: "ok", failed: "bad" };

export default async function MachineBacktests() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const [{ data: jobs }, { data: strategies }, { data: results }] = await Promise.all([
    m.db.from("backtest_jobs").select("*").order("created_at", { ascending: false }).limit(100),
    m.db.from("strategies").select("key, name").order("sort"),
    m.db.from("backtest_results").select("job_id, metrics"),
  ]);
  const list = (jobs ?? []) as Job[];
  const active = list.filter((job) => ["queued", "running", "paused"].includes(job.status)).length;
  const metrics = new Map(((results ?? []) as { job_id: string; metrics: Record<string, unknown> }[]).map((row) => [row.job_id, row.metrics]));
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.backtests")} text={t("m.jobsNote")} action={<Pill tone={active >= 10 ? "warn" : "info"}>{active}/10 {t("m.jobSlots")}</Pill>} />
      {!m.online("backtester") && <p className="notice-info">{t("m.noBacktestWorker")}</p>}
      <Panel title={t("m.newJob")}>
        <JobForm strategies={(strategies ?? []) as { key: string; name: string }[]}
          labels={{
            name: t("m.jobName"), market: locale === "so" ? "Suuqa" : locale === "ar" ? "السوق" : "Market", strategies: t("m.strategies"), timeframes: t("m.timeframes"), from: t("m.jobFrom"), to: t("m.jobTo"),
            days: locale === "so" ? "maalmood" : locale === "ar" ? "أيام" : "days",
            cryptoWindow: locale === "so" ? "Crypto: xogta hadda la hayo waxay taageertaa ilaa 45 maalmood; M5/M15 iyo istaraatiijiyadda Crypto Trend Pullback ayaa la isticmaalayaa." : locale === "ar" ? "العملات الرقمية: البيانات الحالية تدعم حتى 45 يوماً؛ يستخدم M5/M15 واستراتيجية الارتداد مع الاتجاه." : "Crypto: current history supports up to 45 days; uses M5/M15 and Crypto Trend Pullback.",

            quickYear: locale === "so" ? "Sanad degdeg ah" : locale === "ar" ? "السنة بسرعة" : "Quick year",
            onlyM5: locale === "so" ? "BBR + FVG wuxuu ku shaqeeyaa M5 oo keliya. M5 si toos ah ayaa loo doortay." : locale === "ar" ? "استراتيجية BBR + FVG تعمل على M5 فقط. تم اختيار M5 تلقائياً." : "BBR + FVG is M5-only. M5 is selected automatically.",
            adminSettingsNote: locale === "so" ? "Backtest-ku wuxuu adeegsanayaa dejimaha Admin ee Risk, Trade iyo Strategy." : locale === "ar" ? "يستخدم الاختبار إعدادات المسؤول للمخاطر والتداول والاستراتيجية." : "Backtest uses the active Admin risk, trade and strategy settings.",
            start: locale === "so" ? "Bilow Backtest" : locale === "ar" ? "ابدأ الاختبار" : "Start Backtest",
            starting: locale === "so" ? "Wuu bilaabanayaa…" : locale === "ar" ? "جارٍ البدء…" : "Starting…",
            rr: locale === "so" ? "Risk / Reward (R)" : locale === "ar" ? "المخاطرة إلى العائد (R)" : "Risk / Reward (R)",
            expiryBars: locale === "so" ? "Dhammadka amarka sugaya (M5 bars)" : locale === "ar" ? "انتهاء الأمر المعلق (شموع M5)" : "Pending order expiry (M5 bars)",
          }} />
        <p className="mt-3 text-xs text-muted">{t("m.dataRange2")}</p>
      </Panel>
      <Panel title={t("m.jobs")}>
        {list.length === 0 ? <Empty text={t("m.noJobs")} /> : (
          <ul className="divide-y divide-line">
            {list.map((job) => {
              const result = metrics.get(job.id);
              return (
                <li key={job.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-white">{job.name} <Pill tone="info">{job.symbol || "XAUUSD"}</Pill> <Pill tone={TONE[job.status]}>{t(`m.st_${job.status}`)}</Pill></p>
                    <p className="text-xs text-muted">{job.strategy_keys.join(", ")} · {job.timeframes.join(", ")} · {job.date_from} → {job.date_to} · {formatDate(job.created_at, locale)}</p>
                    {job.status === "running" && <div className="h-1.5 w-48 overflow-hidden rounded bg-white/10"><div className="h-full bg-amber-300" style={{ width: `${job.progress}%` }} /></div>}
                    {job.error && <p className="text-xs text-rose-300">{job.error}</p>}
                    {result ? (
                      <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                        <span className="text-white">{String(result.headline ?? "")}</span>
                        <Pill tone="muted">{t("m.trades")}: {String(result.trades)}</Pill>
                        <Pill tone="muted">{t("m.winRate")}: {String(result.win_rate)}%</Pill>
                        <Pill tone={Number(result.profit_factor ?? 99) >= 1.2 ? "ok" : Number(result.profit_factor) >= 1 ? "warn" : "bad"}>PF {result.profit_factor === null ? "∞" : String(result.profit_factor)}</Pill>
                        <Pill tone={Number(result.total_r) > 0 ? "ok" : Number(result.total_r) < 0 ? "bad" : "muted"}>{String(result.total_r)} R</Pill>
                      </p>
                    ) : <p className="text-xs text-slate-400">{t("m.noResults")}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(result || ["running", "done", "failed"].includes(job.status)) && <Link href={`/admin/machine/backtests/${job.id}`} className="btn-primary btn-sm">{t("m.viewReport")}</Link>}
                    <JobButtons id={job.id} status={job.status} labels={{ pause: t("m.pause"), resume: t("m.resume"), cancel: t("m.cancel"), delete: t("m.deleteJob"), deleteConfirm: t("m.deleteConfirm") }} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
