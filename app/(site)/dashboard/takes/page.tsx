import { TakeForm } from "@/components/forms/account-forms";
import { DeleteOwn } from "@/components/forms/community-forms";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";
import { ownRows } from "@/lib/own";

export default async function MyTakes() {
  const { t } = getT();
  const { user } = await getViewer();
  if (!user) return null;
  const takes = await ownRows<{ id: string; title: string; image_url: string; status: string }>("takes", user.id, "id, title, image_url, status");
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
      <div className="card p-6 sm:p-8">
        <h2 className="font-display text-xl font-bold text-white">{t("dash.sendTake")}</h2>
        <p className="mb-6 mt-2 text-sm text-muted">{t("dash.takeHelp")}</p>
        <TakeForm userId={user.id} labels={{ upload: t("form.upload"), uploading: t("form.uploading"), imageRules: t("form.imageRules"), title: t("takes.title"), prompt: t("takes.prompt"), send: t("common.send"), sending: t("common.sending") }} />
      </div>
      <ul className="space-y-3">
        {takes.map((take) => (
          <li key={take.id} className="card flex items-center gap-4 p-3">
            <img src={take.image_url} alt="" className="h-16 w-16 rounded-xl object-cover" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-white">{take.title}</p>
              <p className="text-xs text-muted">{t(`common.${take.status === "published" ? "published" : take.status}`)}</p>
            </div>
            {take.status === "pending" && <DeleteOwn kind="takes" id={take.id} label={t("common.delete")} confirm={t("admin.deleteConfirm")} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
