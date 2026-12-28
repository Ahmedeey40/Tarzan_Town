import { Empty, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import type { Locale } from "@/lib/i18n";
import { ZONES } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";
import { NEWS_TIER, newsTier } from "@/lib/machine/news";
import { twoZones } from "@/lib/machine/time";

/** Machine 3 overview: next important release with countdown, monitoring status, latest assessments (all real data). */
export default async function NewsOverview({ locale }: { locale: Locale }) {
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  const now = Date.now();
  const [{ data: events }, { data: beat }, { data: rows }] = await Promise.all([
    admin.db.from("news_events").select("name,scheduled_at,forecast,previous").eq("country", "USD").eq("impact", "high")
      .gt("scheduled_at", new Date(now).toISOString()).order("scheduled_at").limit(30),
    admin.db.from("worker_heartbeats").select("status,last_seen,info").eq("worker", "news_monitor").maybeSingle(),
    admin.db.from("news_assessments").select("id,event_name,scheduled_at,phase,symbol,decision,reasons").order("created_at", { ascending: false }).limit(6),
  ]);
  const next = ((events ?? []) as { name: string; scheduled_at: string; forecast: string | null; previous: string | null }[]).find((e) => newsTier(e.name) <= 2);
  const minutes = next ? Math.max(0, Math.round((Date.parse(next.scheduled_at) - now) / 60_000)) : 0;
  const countdown = minutes >= 1440 ? `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  const fresh = beat?.last_seen && now - Date.parse(beat.last_seen) < 3 * 60_000;
  return (
    <>
      <Panel title={w.nextEvent}>
        {!next ? <Empty text={w.noEvents} /> : (
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-display text-xl font-bold text-white">{next.name}</p>
              <p className="mt-1 text-sm text-muted">{twoZones(next.scheduled_at, ZONES, locale)}</p>
              <p className="mt-2 text-sm text-slate-300">{w.forecast}: {next.forecast ?? "—"} · {w.previous}: {next.previous ?? "—"}</p>
            </div>
            <div className="text-end">
              <Pill tone={newsTier(next.name) === 1 ? "bad" : "warn"}>{NEWS_TIER[newsTier(next.name)]}</Pill>
              <p className="mt-2 font-display text-2xl font-bold text-amber-300">{w.startsIn} {countdown}</p>
            </div>
          </div>
        )}
      </Panel>
      <Panel title={w.monitor}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Pill tone={beat?.status === "ok" && fresh ? "ok" : beat?.status === "error" ? "bad" : "muted"}>{beat?.status ?? "—"}</Pill>
          {beat?.last_seen && <span className="text-muted">{twoZones(beat.last_seen, ZONES, locale)}</span>}
        </div>
      </Panel>
      <Panel title={w.assessments}>
        {(rows ?? []).length === 0 ? <Empty text={w.noAssessments} /> : (
          <Table head={[w.event, w.phase, w.symbol, w.decision, ""]}>
            {((rows ?? []) as { id: string; event_name: string; scheduled_at: string; phase: string; symbol: string; decision: string; reasons: string[] }[]).map((r) => (
              <tr key={r.id}>
                <Td><p className="font-medium text-white">{r.event_name}</p><p className="text-xs text-muted">{twoZones(r.scheduled_at, ZONES, locale)}</p></Td>
                <Td><Pill tone="info">{r.phase === "pre" ? w.pre : w.post}</Pill></Td>
                <Td>{r.symbol}</Td>
                <Td><Pill tone={r.decision === "signal" ? "ok" : "muted"}>{r.decision === "signal" ? w.signalWord : r.decision === "watch" ? w.watch : w.noTrade}</Pill></Td>
                <Td className="text-xs leading-5">{r.reasons?.[1] ?? ""}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  );
}
