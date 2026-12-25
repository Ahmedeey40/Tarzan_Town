import { TelegramButtons } from "@/components/admin/machine-forms";
import { Empty, PageTitle, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { emailsById, machineAdmin } from "@/lib/machine/admin-data";
import { getBotUsername } from "@/lib/machine/data";
import { twoZones } from "@/lib/machine/time";
import { botToken, telegramConfigured, tg, webhookSecret } from "@/lib/telegram";
import { siteUrl } from "@/lib/supabase/env";
import { getT } from "@/lib/locale";

export const dynamic = "force-dynamic";

export default async function MachineTelegram() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const configured = telegramConfigured();
  const [username, hook, { data: links }, { data: deliveries }, people] = await Promise.all([
    getBotUsername(),
    configured ? tg<{ url: string; pending_update_count: number; last_error_message?: string }>("getWebhookInfo") : Promise.resolve(null),
    m.db.from("telegram_links").select("user_id, username, linked_at").order("linked_at", { ascending: false }).limit(200),
    m.db.from("telegram_deliveries").select("id, chat_id, status, error, created_at").order("created_at", { ascending: false }).limit(50),
    emailsById(m.db),
  ]);
  const hookOk = Boolean(hook?.ok && hook.result?.url === siteUrl("/api/telegram/webhook"));
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.telegram")} />
      <Panel title={username ? `@${username}` : t("m.telegram")} note={configured ? undefined : t("m.botNotSet")}>
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><p className="text-xs text-muted">{t("m.botToken")}</p><Pill tone={botToken() ? "ok" : "bad"}>{botToken() ? t("m.present") : t("m.missing")}</Pill></div>
          <div className="space-y-1"><p className="text-xs text-muted">{t("m.webhookSecret")}</p><Pill tone={webhookSecret() ? "ok" : "bad"}>{webhookSecret() ? t("m.present") : t("m.missing")}</Pill></div>
          <div className="space-y-1"><p className="text-xs text-muted">{t("m.webhook")}</p><Pill tone={hookOk ? "ok" : "warn"}>{hookOk ? t("m.webhookOk") : t("m.webhookBad")}</Pill>{hook?.result?.last_error_message && <p className="text-xs text-rose-300">{hook.result.last_error_message}</p>}</div>
        </div>
        <TelegramButtons configured={configured} labels={{ connect: t("m.connectBot"), test: t("m.sendTest") }} />
      </Panel>
      <Panel title={`${t("m.linkedUsers")} (${(links ?? []).length})`}>
        {(links ?? []).length === 0 ? <Empty text={t("m.nothing")} /> : (
          <Table head={[t("m.user"), "Telegram", t("m.time")]}>
            {((links ?? []) as { user_id: string; username: string | null; linked_at: string }[]).map((link) => (
              <tr key={link.user_id}>
                <Td><span className="block text-white">{people.get(link.user_id)?.full_name ?? "—"}</span><span className="text-xs text-muted">{people.get(link.user_id)?.email}</span></Td>
                <Td>{link.username ? `@${link.username}` : "—"}</Td>
                <Td className="text-xs">{twoZones(link.linked_at, zones, locale)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <Panel title={t("m.deliveries")}>
        {(deliveries ?? []).length === 0 ? <Empty text={t("m.noDeliveries")} /> : (
          <Table head={[t("m.time"), "Chat", t("admin.status"), ""]}>
            {((deliveries ?? []) as { id: number; chat_id: number; status: string; error: string | null; created_at: string }[]).map((row) => (
              <tr key={row.id}>
                <Td className="text-xs">{twoZones(row.created_at, zones, locale)}</Td>
                <Td className="font-mono text-xs">{row.chat_id}</Td>
                <Td><Pill tone={row.status === "sent" ? "ok" : row.status === "failed" ? "bad" : "muted"}>{row.status}</Pill></Td>
                <Td className="text-xs text-rose-300">{row.error}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
