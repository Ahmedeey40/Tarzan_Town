import Link from "next/link";
import MessageActions from "@/components/admin/message-actions";
import { adminDb } from "@/lib/admin/guard";
import { formatDate } from "@/lib/format";
import { getT } from "@/lib/locale";

type Message = { id: string; name: string; email: string; subject: string | null; body: string; status: string; created_at: string };
const TABS = ["new", "read", "archived"] as const;

export default async function Messages({ searchParams }: { searchParams: { status?: string } }) {
  const { locale, t } = getT();
  const admin = await adminDb();
  if (!admin) return null;
  const status = TABS.find((tab) => tab === searchParams.status);
  let query = admin.db.from("messages").select("*").order("created_at", { ascending: false }).limit(200);
  query = status ? query.eq("status", status) : query.neq("status", "archived");
  const { data } = await query;
  const messages = (data ?? []) as Message[];
  const tabLabel: Record<string, string> = { new: t("admin.newMessages"), read: t("admin.tabRead"), archived: t("admin.tabArchived") };
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-bold text-white">{t("admin.messages")}</h1>
      <div className="flex flex-wrap gap-2">
        {[{ value: "", label: t("admin.all") }, ...TABS.map((tab) => ({ value: tab, label: tabLabel[tab] }))].map((tab) => (
          <Link key={tab.value} href={tab.value ? `/admin/messages?status=${tab.value}` : "/admin/messages"}
            className={`rounded-xl border px-3 py-1.5 text-sm ${(status ?? "") === tab.value ? "border-primary-500/50 bg-primary-500/15 text-white" : "border-line text-slate-400 hover:text-white"}`}>{tab.label}</Link>
        ))}
      </div>
      {!messages.length && <p className="card p-8 text-center text-muted">{t("admin.noMessages")}</p>}
      <ul className="space-y-4">
        {messages.map((message) => (
          <li key={message.id} className={`card space-y-3 p-5 ${message.status === "new" ? "border-primary-500/40" : ""}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold text-white">{message.subject || "—"}</p>
              <p className="text-xs text-muted">{formatDate(message.created_at, locale)} · {tabLabel[message.status] ?? message.status}</p>
            </div>
            <p className="text-sm text-slate-400">{t("admin.from")}: <span className="text-slate-200">{message.name}</span> · <a href={`mailto:${message.email}`} className="text-primary-300">{message.email}</a></p>
            <p className="whitespace-pre-line text-sm leading-7 text-slate-300">{message.body}</p>
            <MessageActions id={message.id} status={message.status} email={message.email} subject={message.subject ?? ""}
              labels={{ read: t("admin.markRead"), archive: t("admin.archive"), reply: t("admin.reply"), delete: t("common.delete"), confirm: t("admin.deleteConfirm") }} />
          </li>
        ))}
      </ul>
    </div>
  );
}
