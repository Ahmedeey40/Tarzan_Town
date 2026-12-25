import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import RowForm from "@/components/admin/row-form";
import { DeleteButton } from "@/components/admin/row-actions";
import { adminDb } from "@/lib/admin/guard";
import { formLabels } from "@/lib/admin/labels";
import { resourceByKey } from "@/lib/admin/resources";
import { pick, type Text } from "@/lib/i18n";
import { getT } from "@/lib/locale";

const UUID = /^[0-9a-f-]{36}$/i;

export default async function ResourceEdit({ params }: { params: { resource: string; id: string } }) {
  const resource = resourceByKey(params.resource);
  if (!resource) notFound();
  const { locale, t } = getT();
  const admin = await adminDb();
  if (!admin) return null;
  const isNew = params.id === "new";
  if (isNew && !resource.canCreate) notFound();
  if (!isNew && resource.idField === "id" && !UUID.test(params.id)) notFound();

  let row: Record<string, unknown> | null = null;
  if (!isNew) {
    const { data } = await admin.db.from(resource.table).select("*").eq(resource.idField, params.id).maybeSingle();
    if (!data) notFound();
    row = data as Record<string, unknown>;
  }
  const title = row?.[resource.titleField];
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href={`/admin/${resource.key}`} className="inline-flex items-center gap-2 text-sm text-muted hover:text-white"><ArrowLeft size={15} className="rtl:rotate-180" /> {t(resource.label)}</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-white">
          {isNew ? t("admin.add") : (typeof title === "object" ? pick(title as Text, locale) : String(title ?? "")).slice(0, 80)}
        </h1>
        {!isNew && resource.canDelete && <DeleteButton resource={resource.key} id={params.id} label={t("common.delete")} confirm={t("admin.deleteConfirm")} after={`/admin/${resource.key}`} />}
      </div>
      <RowForm key={params.id} resourceKey={resource.key} id={params.id} row={row} locale={locale} labels={formLabels(t)} />
    </div>
  );
}
