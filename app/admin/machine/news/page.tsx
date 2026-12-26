import Link from "next/link";
import { NewsProtectionControl } from "@/components/admin/machine-forms";
import { Empty, PageTitle, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { twoZones } from "@/lib/machine/time";
import { getT } from "@/lib/locale";

type Event = { id: string; name: string; country: string; impact: string; scheduled_at: string; forecast: string | null; previous: string | null; actual: string | null };

export default async function MachineNews() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const now = new Date().toISOString();
  const [upcoming, past, sourceResult] = await Promise.all([
    m.db.from("news_events").select("*").gte("scheduled_at", now).order("scheduled_at").limit(50),
    m.db.from("news_events").select("*").lt("scheduled_at", now).order("scheduled_at", { ascending: false }).limit(30),
    m.db.from("market_data_sources").select("enabled,last_ok_at,last_error").eq("kind", "news").eq("base_url", "https://nfs.faireconomy.media/ff_calendar_thisweek.json").maybeSingle(),
  ]);
  const calendarBeat = m.heartbeats.find((beat) => beat.worker === "news_calendar");
  const calendarSource = sourceResult.data;
  const rows = (list: Event[]) => list.map((event) => (
    <tr key={event.id}>
      <Td><Link href={`/admin/news-events/${event.id}`} className="font-medium text-white hover:text-primary-300">{event.name}</Link> <span className="text-xs text-muted">{event.country}</span></Td>
      <Td><Pill tone={event.impact === "high" ? "bad" : event.impact === "medium" ? "warn" : "muted"}>{t(`m.impact_${event.impact}`)}</Pill></Td>
      <Td className="whitespace-nowrap text-xs">{twoZones(event.scheduled_at, zones, locale)}</Td>
      <Td>{event.forecast ?? "—"}</Td>
      <Td>{event.previous ?? "—"}</Td>
      <Td>{event.actual ?? "—"}</Td>
    </tr>
  ));
  const head = [t("m.newsEvents"), t("m.impact"), t("m.time"), t("m.forecast"), t("m.previous"), t("m.actual")];
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.news")} />
      <Panel title="Economic calendar status">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Pill tone={calendarSource?.enabled && calendarBeat?.status === "ok" ? "ok" : "warn"}>{calendarSource?.enabled ? (calendarBeat?.status === "ok" ? "Feed healthy" : "Feed needs attention") : "Feed disabled"}</Pill>
          <span className="text-muted">Provider: Forex Factory · USD releases protect XAUUSD</span>
        </div>
        <p className="mt-2 text-sm text-muted">Last successful sync: {calendarSource?.last_ok_at ? twoZones(calendarSource.last_ok_at, zones, locale) : "Not synced yet"}</p>
        <p className="mt-1 text-sm text-muted">Upcoming saved events: {(upcoming.data ?? []).length}</p>
        {calendarSource?.last_error ? <p className="mt-2 text-sm text-red-300">Last error: {calendarSource.last_error}</p> : null}
        {calendarBeat?.info?.error ? <p className="mt-1 text-sm text-red-300">Calendar status: {String(calendarBeat.info.error)}</p> : null}
      </Panel>
      <Panel title="News protection">
        <NewsProtectionControl initial={m.settings.news} labels={{ on: "ON", off: "OFF", enabled: "News protection is enabled. The machine applies its built-in rules automatically.", disabled: "News protection is disabled. Signals are not blocked by the news calendar." }} />
      </Panel>
      <Panel title={t("m.upcoming")}>
        {(upcoming.data ?? []).length ? <Table head={head}>{rows(upcoming.data as Event[])}</Table> : <Empty text={t("m.noEvents")} />}
      </Panel>
      <Panel title={t("m.past")}>
        {(past.data ?? []).length ? <Table head={head}>{rows(past.data as Event[])}</Table> : <Empty text={t("m.nothing")} />}
      </Panel>
    </div>
  );
}
