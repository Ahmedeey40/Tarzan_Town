import { SubscriptionButtons } from "@/components/admin/machine-forms";
import { Empty, PageTitle, Panel, Pill, Table, Td, type Tone } from "@/components/admin/machine-ui";
import { emailsById, machineAdmin } from "@/lib/machine/admin-data";
import { subState } from "@/lib/machine/data";
import { twoZones } from "@/lib/machine/time";
import { pick, type Text } from "@/lib/i18n";
import { getT } from "@/lib/locale";

type Sub = { id: string; user_id: string; status: string; starts_at: string; ends_at: string; note: string | null; plan: { name: Text } | null };
const TONE: Record<string, Tone> = { active: "ok", scheduled: "info", expired: "muted", suspended: "warn", cancelled: "bad" };

export default async function MachineSubscriptions() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const [{ data }, people, { data: links }] = await Promise.all([
    m.db.from("subscriptions").select("id, user_id, status, starts_at, ends_at, note, plan:machine_plans(name)").order("ends_at", { ascending: false }).limit(300),
    emailsById(m.db),
    m.db.from("telegram_links").select("user_id, username"),
  ]);
  const linked = new Map(((links ?? []) as { user_id: string; username: string | null }[]).map((row) => [row.user_id, row.username]));
  const subs = (data ?? []) as unknown as Sub[];
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.subscriptions")} text={t("m.subsNote")} />
      <Panel>
        {subs.length === 0 ? <Empty text={t("m.noSubs")} /> : (
          <Table head={[t("m.user"), t("m.plan"), t("m.startsAt"), t("m.endsAt"), "Telegram", t("admin.status"), ""]}>
            {subs.map((sub) => {
              const state = subState(sub);
              const person = people.get(sub.user_id);
              return (
                <tr key={sub.id}>
                  <Td><span className="block font-medium text-white">{person?.full_name || "—"}</span><span className="text-xs text-muted">{person?.email}</span></Td>
                  <Td>{pick(sub.plan?.name, locale) || "—"}</Td>
                  <Td className="whitespace-nowrap text-xs">{twoZones(sub.starts_at, zones, locale)}</Td>
                  <Td className="whitespace-nowrap text-xs">{twoZones(sub.ends_at, zones, locale)}</Td>
                  <Td className="text-xs">{linked.has(sub.user_id) ? `@${linked.get(sub.user_id) ?? "—"}` : "—"}</Td>
                  <Td><Pill tone={TONE[state]}>{t(`m.sub_${state}`)}</Pill>{sub.note && <span className="mt-1 block text-xs text-muted">{sub.note}</span>}</Td>
                  <Td><SubscriptionButtons id={sub.id} state={state} labels={{
                    suspend: t("m.suspend"), resume: t("m.resumeSub"), cancel: t("m.cancelSub"), extend: t("m.extend"), extendPrompt: t("m.extendPrompt"), notePrompt: t("m.notePrompt"),
                  }} /></Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
    </div>
  );
}
