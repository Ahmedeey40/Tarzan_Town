import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Pencil } from "lucide-react";
import { DeleteButton, QuickButton } from "@/components/admin/row-actions";
import { adminDb } from "@/lib/admin/guard";
import { resourceByKey, type Field } from "@/lib/admin/resources";
import { formatDate } from "@/lib/format";
import { pick, type Locale, type Text, type Translate } from "@/lib/i18n";
import { getT } from "@/lib/locale";

type Row = Record<string, unknown> & { id?: string; slug?: string; author?: { full_name: string } | null; created_at?: string };

function cell(field: Field, value: unknown, locale: Locale, t: Translate) {
  if (value === null || value === undefined || value === "") return "—";
  if (field.type === "boolean") return value ? t("common.yes") : t("common.no");
  if (field.type === "select") return pick(field.options?.find((option) => option.value === value)?.label, locale) || String(value);
  if (field.type === "price") return Number(value) === 0 ? t("common.free") : String(value);
  if (field.type === "datetime") return new Date(String(value)).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  if (typeof value === "object") return pick(value as Text, locale);
  const text = String(value);
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}

const PUBLIC_LINK: Record<string, (row: Row) => string | null> = {
  products: (row) => `/products/${row.slug}`,
  pages: (row) => ({ learn: "/learn", "how-it-works": "/how-it-works", help: "/help", community: "/community", products: "/products", websites: "/websites", services: "/services", contact: "/contact", takes: "/takes", library: "/library", terms: "/terms", privacy: "/privacy", "risk-disclosure": "/risk-disclosure" } as Record<string, string>)[String(row.slug)] ?? null,
  posts: (row) => `/community/${row.id}`,
  comments: (row) => `/community/${row.post_id}`,
  websites: (row) => String(row.url),
};

export default async function ResourceList({ params, searchParams }: { params: { resource: string }; searchParams: { status?: string } }) {
  const resource = resourceByKey(params.resource);
  if (!resource) notFound();
  const { locale, t } = getT();
  const admin = await adminDb();
  if (!admin) return null;

  const withAuthor = ["takes", "posts", "comments"].includes(resource.key);
  let query = admin.db.from(resource.table).select(withAuthor ? "*, author:profiles(full_name)" : "*");
  const statusField = resource.statusField ? resource.fields.find((field) => field.name === resource.statusField) : undefined;
  const status = statusField?.options?.some((option) => option.value === searchParams.status) ? searchParams.status : undefined;
  if (status && statusField) query = query.eq(statusField.name, status);
  for (const order of resource.order) query = query.order(order.column, { ascending: order.ascending });
  const { data, error } = await query.limit(200);
  const rows = (data ?? []) as unknown as Row[];
  const columns = resource.fields.filter((field) => field.list);
  const idOf = (row: Row) => String(row[resource.idField]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold text-white">{t(resource.label)}</h1>
        {resource.canCreate && <Link href={`/admin/${resource.key}/new`} className="btn-primary">+ {t("admin.add")}</Link>}
      </div>

      {statusField && (
        <div className="flex flex-wrap gap-2">
          {[{ value: "", label: t("admin.all") }, ...(statusField.options ?? []).map((option) => ({ value: option.value, label: pick(option.label, locale) }))].map((option) => (
            <Link key={option.value} href={option.value ? `/admin/${resource.key}?status=${option.value}` : `/admin/${resource.key}`}
              className={`rounded-xl border px-3 py-1.5 text-sm ${(status ?? "") === option.value ? "border-primary-500/50 bg-primary-500/15 text-white" : "border-line text-slate-400 hover:text-white"}`}>{option.label}</Link>
          ))}
        </div>
      )}

      {error && <p className="notice-error">{t("common.error")}</p>}
      {!rows.length && !error && <p className="card p-8 text-center text-muted">{t("admin.noRows")}</p>}

      <ul className="space-y-3">
        {rows.map((row) => {
          const id = idOf(row);
          const title = row[resource.titleField];
          const image = resource.imageField ? (row[resource.imageField] as string | null) : null;
          const link = PUBLIC_LINK[resource.key]?.(row);
          const quick = (resource.quick ?? []).filter((item) => !item.when || Object.entries(item.when).every(([key, value]) => row[key] === value));
          return (
            <li key={id} className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
              {resource.imageField && (
                <div className="h-16 w-24 shrink-0 overflow-hidden rounded-lg border border-line bg-surface">{image && <img src={image} alt="" className="h-full w-full object-cover" />}</div>
              )}
              <div className="min-w-0 flex-1">
                <Link href={`/admin/${resource.key}/${id}`} className="block truncate font-semibold text-white hover:text-primary-300">
                  {(typeof title === "object" ? pick(title as Text, locale) : String(title ?? "")) || id}
                </Link>
                <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  {resource.key === "pages" && <span className="font-mono">/{row.slug}</span>}
                  {columns.map((field) => <span key={field.name}><span className="text-slate-500">{pick(field.label, locale)}:</span> {cell(field, row[field.name], locale, t)}</span>)}
                  {row.author && <span>{t("takes.by")} {row.author.full_name}</span>}
                  {row.created_at && <span>{formatDate(row.created_at, locale)}</span>}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {quick.map((item) => <QuickButton key={item.label} resource={resource.key} id={id} set={item.set} label={t(item.label)} tone={item.label === "admin.approve" ? "primary" : "ghost"} />)}
                {link && <a href={link} target="_blank" rel="noreferrer" className="btn-ghost btn-sm" aria-label={t("admin.openOnSite")} title={t("admin.openOnSite")}><ExternalLink size={14} /></a>}
                <Link href={`/admin/${resource.key}/${id}`} className="btn-ghost btn-sm"><Pencil size={14} /> {t("common.edit")}</Link>
                {resource.canDelete && <DeleteButton resource={resource.key} id={id} label={t("common.delete")} confirm={t("admin.deleteConfirm")} />}
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length === 200 && <p className="text-center text-xs text-muted">{t("admin.lastRows")}</p>}
    </div>
  );
}
