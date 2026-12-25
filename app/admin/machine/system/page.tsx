import Link from "next/link";
import { Empty, PageTitle, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { emailsById, machineAdmin } from "@/lib/machine/admin-data";
import { twoZones } from "@/lib/machine/time";
import { getT } from "@/lib/locale";

export default async function MachineSystem() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const [{ data: sources }, { data: logs }, { data: audit }, people] = await Promise.all([
    m.db.from("market_data_sources").select("id, name, kind, enabled, last_ok_at, last_error").order("priority"),
    m.db.from("machine_logs").select("id, worker, level, message, created_at").order("created_at", { ascending: false }).limit(100),
    m.db.from("audit_logs").select("id, actor_id, action, target_type, target_id, created_at").order("created_at", { ascending: false }).limit(100),
    emailsById(m.db),
  ]);
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.system")} />
      <Panel title={t("m.heartbeats")}>
        {m.heartbeats.length === 0 ? <p className="notice-info">{t("m.noWorkers")}</p> : (
          <Table head={["Worker", t("admin.status"), t("m.lastSeen")]}>
            {m.heartbeats.map((beat) => (
              <tr key={beat.worker}>
                <Td className="font-mono text-xs">{beat.worker}</Td>
                <Td><Pill tone={m.fresh(beat) ? "ok" : "bad"}>{m.fresh(beat) ? t("m.workerOk") : t("m.workerOffline")}</Pill> <span className="text-xs text-muted">{beat.status}</span></Td>
                <Td className="text-xs">{twoZones(beat.last_seen, zones, locale)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <Panel title={t("m.sources")} note={t("m.sourcesNote")}>
        <div className="mb-4"><Link href="/admin/data-sources/new" className="btn-ghost btn-sm">+ {t("admin.add")}</Link></div>
        {(sources ?? []).length === 0 ? <Empty text={t("m.nothing")} /> : (
          <Table head={[t("m.sources"), "", t("admin.status"), t("m.lastSeen")]}>
            {((sources ?? []) as { id: string; name: string; kind: string; enabled: boolean; last_ok_at: string | null; last_error: string | null }[]).map((source) => (
              <tr key={source.id}>
                <Td><Link href={`/admin/data-sources/${source.id}`} className="text-white hover:text-primary-300">{source.name}</Link></Td>
                <Td className="text-xs">{source.kind}</Td>
                <Td><Pill tone={source.enabled ? "ok" : "muted"}>{source.enabled ? t("m.on") : t("m.off")}</Pill>{source.last_error && <span className="mt-1 block text-xs text-rose-300">{source.last_error}</span>}</Td>
                <Td className="text-xs">{source.last_ok_at ? twoZones(source.last_ok_at, zones, locale) : t("m.never")}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <Panel title={t("m.logs")}>
        {(logs ?? []).length === 0 ? <Empty text={t("m.nothing")} /> : (
          <Table head={[t("m.time"), "Worker", "", ""]}>
            {((logs ?? []) as { id: number; worker: string; level: string; message: string; created_at: string }[]).map((row) => (
              <tr key={row.id}>
                <Td className="whitespace-nowrap text-xs">{twoZones(row.created_at, zones, locale)}</Td>
                <Td className="font-mono text-xs">{row.worker}</Td>
                <Td><Pill tone={row.level === "error" ? "bad" : row.level === "warning" ? "warn" : "muted"}>{row.level}</Pill></Td>
                <Td className="text-xs">{row.message}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <Panel title={t("m.audit")}>
        {(audit ?? []).length === 0 ? <Empty text={t("m.nothing")} /> : (
          <Table head={[t("m.time"), t("m.user"), "", ""]}>
            {((audit ?? []) as { id: number; actor_id: string | null; action: string; target_type: string; target_id: string | null; created_at: string }[]).map((row) => (
              <tr key={row.id}>
                <Td className="whitespace-nowrap text-xs">{twoZones(row.created_at, zones, locale)}</Td>
                <Td className="text-xs">{row.actor_id ? people.get(row.actor_id)?.email ?? row.actor_id.slice(0, 8) : "system"}</Td>
                <Td className="font-mono text-xs">{row.action}</Td>
                <Td className="font-mono text-xs text-muted">{row.target_type}{row.target_id ? ` · ${row.target_id.slice(0, 12)}` : ""}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
