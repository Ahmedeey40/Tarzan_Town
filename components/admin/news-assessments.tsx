import { Empty, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import type { Locale } from "@/lib/i18n";
import { ZONES } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";
import { twoZones } from "@/lib/machine/time";

type Row = {
  id: string; event_name: string; tier: number; scheduled_at: string; phase: string; symbol: string; decision: string;
  forecast: string | null; previous: string | null; actual: string | null; market: Record<string, any>; reasons: string[]; created_at: string; strategy_version: string;
};

/** Machine 3 records: forward test (post-news with the measured reaction) or the full history (pre and post). */
export default async function NewsAssessments({ locale, phase, title }: { locale: Locale; phase?: "post"; title: string }) {
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  let q = admin.db.from("news_assessments").select("*").order("scheduled_at", { ascending: false }).limit(200);
  if (phase) q = q.eq("phase", phase);
  const { data } = await q;
  const rows = (data ?? []) as Row[];
  return (
    <Panel title={title}>
      {rows.length === 0 ? <Empty text={w.noAssessments} /> : (
        <Table head={[w.event, w.phase, w.symbol, `${w.forecast} / ${w.actual}`, phase ? "15m" : w.decision, ""]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <Td><p className="font-medium text-white">{r.event_name}</p><p className="text-xs text-muted">{twoZones(r.scheduled_at, ZONES, locale)} · T{r.tier}</p></Td>
              <Td><Pill tone="info">{r.phase === "pre" ? w.pre : w.post}</Pill></Td>
              <Td>{r.symbol}</Td>
              <Td className="text-xs">{r.forecast ?? "—"} / {r.actual ?? "—"}</Td>
              <Td>{phase
                ? (r.market?.reaction ? <Pill tone={r.market.typical_direction_held === false ? "warn" : "ok"}>{r.market.reaction.move_15m}</Pill> : "—")
                : <Pill tone={r.decision === "signal" ? "ok" : "muted"}>{r.decision === "signal" ? w.signalWord : r.decision === "watch" ? w.watch : w.noTrade}</Pill>}</Td>
              <Td className="text-xs leading-5">{r.reasons.slice(1).join(" ")}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}
