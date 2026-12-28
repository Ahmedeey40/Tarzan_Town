import Link from "next/link";
import { notFound } from "next/navigation";
import { BacktestButton } from "@/components/admin/machine-controls";
import { Empty, Panel, Pill, Table, Td, type Tone } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { isMachineKey, MACHINES, ZONES } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";
import { twoZones } from "@/lib/machine/time";

export const dynamic = "force-dynamic";

type Job = { id: string; name: string; symbol: string; status: string; progress: number; created_at: string; error: string | null };
const TONE: Record<string, Tone> = { done: "ok", running: "info", queued: "info", paused: "warn", failed: "bad", cancelled: "muted" };

export default async function MachineBacktests({ params }: { params: { key: string } }) {
  if (!isMachineKey(params.key)) notFound();
  const def = MACHINES[params.key];
  if (!def.tabs.includes("backtests")) notFound();
  const { locale } = getT();
  const w = machineWords(locale);
  if (!def.backtests.length) return <Panel title={w.backtests}><Empty text={w.newsResearch} /></Panel>;
  const admin = await adminDb();
  if (!admin) return null;
  const { data: jobs } = await admin.db.from("backtest_jobs").select("id,name,symbol,status,progress,created_at,error")
    .contains("strategy_keys", ["trend_pullback"]).order("created_at", { ascending: false }).limit(30);
  const ids = ((jobs ?? []) as Job[]).map((j) => j.id);
  const { data: results } = ids.length ? await admin.db.from("backtest_results").select("job_id, metrics").in("job_id", ids) : { data: [] };
  const metricsOf = (id: string) => (((results ?? []) as { job_id: string; metrics: Record<string, any> }[]).find((r) => r.job_id === id)?.metrics ?? null);
  return (
    <div className="space-y-6">
      <Panel title={w.runBacktest} note={w.runText}>
        <div className="space-y-3">
          {def.backtests.map((b) => <BacktestButton key={b.id} machine={params.key} id={b.id} label={b.label[locale]} start={w.start} />)}
        </div>
      </Panel>
      <Panel title={w.jobs}>
        {(jobs ?? []).length === 0 ? <Empty text={w.noJobs} /> : (
          <Table head={[w.time, "", w.status, w.trades, w.winRate, w.pf, w.net, ""]}>
            {((jobs ?? []) as Job[]).map((job) => {
              const m = metricsOf(job.id);
              return (
                <tr key={job.id}>
                  <Td className="whitespace-nowrap text-xs">{twoZones(job.created_at, ZONES, locale)}</Td>
                  <Td className="text-xs text-slate-300">{job.name}{job.error && <p className="mt-1 text-rose-300">{job.error}</p>}</Td>
                  <Td><Pill tone={TONE[job.status] ?? "muted"}>{job.status}{job.status === "running" ? ` ${Number(job.progress).toFixed(0)}%` : ""}</Pill></Td>
                  <Td>{m?.trades ?? "—"}</Td>
                  <Td>{m?.win_rate != null ? `${Number(m.win_rate).toFixed(1)}%` : "—"}</Td>
                  <Td>{m?.profit_factor != null ? Number(m.profit_factor).toFixed(2) : "—"}</Td>
                  <Td>{m?.total_r != null ? <Pill tone={m.total_r >= 0 ? "ok" : "bad"}>{m.total_r >= 0 ? "+" : ""}{Number(m.total_r).toFixed(1)}R</Pill> : "—"}</Td>
                  <Td>{job.status === "done" && <Link href={`/admin/machine/backtests/${job.id}`} className="btn-ghost btn-sm">{w.open}</Link>}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
    </div>
  );
}
