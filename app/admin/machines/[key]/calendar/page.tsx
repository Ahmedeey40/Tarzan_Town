import { notFound } from "next/navigation";
import { Empty, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { ZONES } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";
import { NEWS_TIER, newsTier } from "@/lib/machine/news";
import { twoZones } from "@/lib/machine/time";

export const dynamic = "force-dynamic";

type Event = { id: string; name: string; impact: string; scheduled_at: string; forecast: string | null; previous: string | null; actual: string | null; source: string | null };

/** Machine 3: upcoming USD releases (tier 1-2 are monitored), with forecast, previous and whether an assessment exists. */
export default async function NewsCalendar({ params }: { params: { key: string } }) {
  if (params.key !== "news") notFound();
  const { locale } = getT();
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  const from = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const [{ data }, { data: done }] = await Promise.all([
    admin.db.from("news_events").select("id,name,impact,scheduled_at,forecast,previous,actual,source").eq("country", "USD").in("impact", ["high", "medium"])
      .gte("scheduled_at", from).order("scheduled_at").limit(200),
    admin.db.from("news_assessments").select("news_event_id,phase").gte("scheduled_at", from),
  ]);
  const events = ((data ?? []) as Event[]).filter((e) => newsTier(e.name) <= 2);
  const phases = (id: string) => ((done ?? []) as { news_event_id: string; phase: string }[]).filter((d) => d.news_event_id === id).map((d) => d.phase);
  return (
    <Panel title={w.calendar}>
      {events.length === 0 ? <Empty text={w.noEvents} /> : (
        <Table head={[w.time, w.event, w.tier, w.forecast, w.previous, w.actual, w.monitor]}>
          {events.map((e) => {
            const tier = newsTier(e.name);
            const seen = phases(e.id);
            return (
              <tr key={e.id}>
                <Td className="whitespace-nowrap text-xs">{twoZones(e.scheduled_at, ZONES, locale)}</Td>
                <Td><p className="font-medium text-white">{e.name}</p><p className="text-xs text-muted">{e.source}</p></Td>
                <Td><Pill tone={tier === 1 ? "bad" : "warn"}>{NEWS_TIER[tier]}</Pill></Td>
                <Td>{e.forecast ?? "—"}</Td><Td>{e.previous ?? "—"}</Td><Td>{e.actual ?? "—"}</Td>
                <Td className="text-xs">{seen.length ? seen.map((p) => (p === "pre" ? w.pre : w.post)).join(" · ") : "—"}</Td>
              </tr>
            );
          })}
        </Table>
      )}
    </Panel>
  );
}
