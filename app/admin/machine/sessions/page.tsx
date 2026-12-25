import { SessionsForm, SettingForm } from "@/components/admin/machine-forms";
import { Empty, PageTitle, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { clock, marketState, sessionOpen, todayAt } from "@/lib/machine/time";
import { getT } from "@/lib/locale";

export default async function MachineSessions() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const { sessions, market_hours: hours } = m.settings;
  const zones = [sessions.display_tz, sessions.second_tz];
  const city = (zone: string) => zone.split("/").pop()?.replace(/_/g, " ") ?? zone;
  const days = Array.from({ length: 7 }, (_, day) => ({ value: String(day), label: new Intl.DateTimeFormat(locale === "ar" ? "ar" : locale === "so" ? "so-SO" : "en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 4 + day))) }));
  const state = marketState(hours);
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.sessions")} text={t("m.sessionsNote")} />
      <Panel title={t("m.sessions")}>
        <Table head={[t("m.sessionName"), t("m.cityTz"), `${t("m.start")} / ${t("m.end")}`, city(zones[0]), city(zones[1]), ""]}>
          {sessions.list.map((session) => {
            const start = todayAt(session.start, session.tz);
            const end = todayAt(session.end, session.tz);
            const open = sessionOpen(session);
            return (
              <tr key={session.key}>
                <Td className="font-medium text-white">{session.name}</Td>
                <Td className="font-mono text-xs">{session.tz}</Td>
                <Td>{session.start}–{session.end}</Td>
                <Td>{clock(start, zones[0])}–{clock(end, zones[0])}</Td>
                <Td>{clock(start, zones[1])}–{clock(end, zones[1])}</Td>
                <Td><Pill tone={open ? "ok" : "muted"}>{open ? t("m.nowOpen") : t("m.nowClosed")}</Pill></Td>
              </tr>
            );
          })}
        </Table>
        <div className="mt-6 border-t border-line pt-6">
          <SessionsForm initial={sessions} labels={{
            displayTz: t("m.displayTz"), secondTz: t("m.secondTz"), sessionName: t("m.sessionName"), cityTz: t("m.cityTz"), start: t("m.start"), end: t("m.end"),
            remove: t("admin.remove"), addRow: t("admin.addRow"), save: t("common.save"), saving: t("common.saving"),
          }} />
          <p className="hint mt-3">{t("m.badTime")}</p>
        </div>
      </Panel>
      <Panel title={t("m.marketHours")} note={t("m.marketNote")}>
        <p className="mb-4"><Pill tone={state === "open" ? "ok" : "warn"}>{t(state === "open" ? "m.marketOpen" : state === "break" ? "m.marketBreak" : "m.marketClosed")}</Pill></p>
        <SettingForm settingKey="market_hours" initial={{ ...hours, open_day: String(hours.open_day), close_day: String(hours.close_day) }} labels={{ save: t("common.save"), saving: t("common.saving") }} fields={[
          { name: "tz", label: t("m.cityTz"), type: "text" },
          { name: "open_day", label: t("m.opensOn"), type: "day", options: days },
          { name: "open_time", label: `${t("m.opensOn")} (${t("m.start")})`, type: "time" },
          { name: "close_day", label: t("m.closesOn"), type: "day", options: days },
          { name: "close_time", label: `${t("m.closesOn")} (${t("m.end")})`, type: "time" },
          { name: "break_start", label: `${t("m.dailyBreak")} – ${t("m.start")}`, type: "time" },
          { name: "break_end", label: `${t("m.dailyBreak")} – ${t("m.end")}`, type: "time" },
        ]} />
      </Panel>
      <Panel title={t("m.seasonal")}>
        <Empty text={t("m.seasonalEmpty")} />
      </Panel>
    </div>
  );
}
