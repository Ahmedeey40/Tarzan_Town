"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminDb } from "@/lib/admin/guard";
import { resourceByKey } from "@/lib/admin/resources";
import { cleanLink, cleanRow } from "@/lib/admin/sanitize";
import { LOCALES } from "@/lib/i18n";
import { getT } from "@/lib/locale";
import { ICON_NAMES } from "@/lib/icon-names";

export type AdminResult = { ok: boolean; message: string; id?: string };

const UUID = /^[0-9a-f-]{36}$/i;

function refresh() {
  revalidatePath("/", "layout");
}

function failure(t: (key: string) => string, error: { message?: string; code?: string } | null) {
  console.error("ADMIN SAVE:", error?.code, error?.message);
  if (error?.code === "23505") return { ok: false, message: "This web address (slug) is already used." };
  return { ok: false, message: t("common.error") };
}

export async function saveRow(resourceKey: string, id: string | null, input: Record<string, unknown>): Promise<AdminResult> {
  const { t } = getT();
  const admin = await adminDb();
  const resource = resourceByKey(resourceKey);
  if (!admin || !resource) return { ok: false, message: t("common.error") };
  const clean = cleanRow(resource, input);
  if (!clean.ok) {
    const field = resource.fields.find((f) => f.name === clean.field);
    return { ok: false, message: `${t("common.error")} (${(field?.label as Record<string, string>)?.en ?? clean.field})` };
  }
  const table = admin.db.from(resource.table);
  if (id && id !== "new") {
    if (resource.idField === "id" && !UUID.test(id)) return { ok: false, message: t("common.error") };
    const { error } = await table.update(clean.row).eq(resource.idField, id);
    if (error) return failure(t, error);
    refresh();
    return { ok: true, message: t("common.saved"), id };
  }
  if (!resource.canCreate) return { ok: false, message: t("common.error") };
  if (resource.key === "plans") {
    // Plans belong to the Trading Machine product.
    const { data: product } = await admin.db.from("products").select("id").eq("kind", "machine").order("created_at").limit(1).maybeSingle();
    if (!product) return { ok: false, message: t("common.error") };
    clean.row.product_id = product.id;
  }
  const { data, error } = await table.insert(clean.row).select(resource.idField).single();
  if (error) return failure(t, error);
  refresh();
  return { ok: true, message: t("common.saved"), id: String((data as Record<string, unknown>)[resource.idField]) };
}

export async function quickSet(resourceKey: string, id: string, set: Record<string, unknown>): Promise<AdminResult> {
  const { t } = getT();
  const admin = await adminDb();
  const resource = resourceByKey(resourceKey);
  if (!admin || !resource || !UUID.test(id)) return { ok: false, message: t("common.error") };
  // Only the changes this resource offers as buttons.
  const allowed = (resource.quick ?? []).some((quick) => JSON.stringify(quick.set) === JSON.stringify(set)) || (Object.keys(set).length === 1 && "published" in set && typeof set.published === "boolean");
  if (!allowed) return { ok: false, message: t("common.error") };
  const { error } = await admin.db.from(resource.table).update(set).eq("id", id);
  if (error) return failure(t, error);
  refresh();
  return { ok: true, message: t("common.saved") };
}

export async function deleteRow(resourceKey: string, id: string): Promise<AdminResult> {
  const { t } = getT();
  const admin = await adminDb();
  const resource = resourceByKey(resourceKey);
  if (!admin || !resource || !resource.canDelete || !UUID.test(id)) return { ok: false, message: t("common.error") };
  const { error } = await admin.db.from(resource.table).delete().eq("id", id);
  if (error) return failure(t, error);
  refresh();
  return { ok: true, message: t("common.saved") };
}

// ---- settings --------------------------------------------------------------
const text = (max = 300) => z.string().trim().max(max).optional().default("");
const i18n = (max = 400) => z.object(Object.fromEntries(LOCALES.map((code) => [code, text(max)])) as Record<(typeof LOCALES)[number], ReturnType<typeof text>>).partial().default({});
const link = z.string().trim().max(500).optional().default("").transform((value, ctx) => {
  const clean = cleanLink(value);
  if (clean === null) { ctx.addIssue({ code: "custom", message: "link" }); return z.NEVER; }
  return clean;
});
const num = (min: number, max: number) => z.preprocess((value) => (value === "" || value === null ? undefined : value), z.coerce.number().int().min(min).max(max).optional());
const icon = z.string().optional().default("code").transform((value) => (ICON_NAMES.includes(value) ? value : "code"));

const SETTINGS = {
  site: z.object({ name: text(60), brand_first: text(30), brand_second: text(30), tagline: i18n(300), start_year: num(1990, 2100), clients: num(0, 100000), adsense_client: z.string().trim().regex(/^(ca-pub-\d{10,20})?$/).optional().default("") }),
  hero: z.object({ eyebrow: i18n(60), title_start: i18n(60), title_highlight: i18n(60), title_end: i18n(80), subtitle: i18n(400), image_url: link, badges: z.array(text(30)).max(3).default([]) }),
  about: z.object({ name: text(60), role: i18n(80), bio: i18n(1500), image_url: link, verified_note: i18n(300), highlights: z.array(z.object({ icon, title: i18n(60), text: i18n(200) })).max(6).default([]) }),
  contact: z.object({ email: z.string().trim().max(160).optional().default("").refine((value) => !value || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)), phone: text(30), whatsapp: text(30), telegram: link, location: i18n(80), response_time: i18n(160) }),
  socials: z.object({ links: z.array(z.object({ label: text(30), url: link })).max(10).default([]) }),
  seo: z.object({ title: i18n(80), description: i18n(200) }),
  build_types: z.object({ items: z.array(z.object({ icon, label: i18n(40) })).max(12).default([]) }),
};
export type SettingKey = keyof typeof SETTINGS;

export async function saveSetting(key: string, value: unknown): Promise<AdminResult> {
  const { t } = getT();
  const admin = await adminDb();
  const schema = SETTINGS[key as SettingKey];
  if (!admin || !schema) return { ok: false, message: t("common.error") };
  const parsed = schema.safeParse(value);
  if (!parsed.success) return { ok: false, message: `${t("common.error")} (${parsed.error.issues[0]?.path.join(".") || key})` };
  const { error } = await admin.db.from("settings").upsert({ key, value: parsed.data, updated_at: new Date().toISOString() });
  if (error) return failure(t, error);
  refresh();
  return { ok: true, message: t("admin.settingsSaved") };
}

// ---- users and messages ---------------------------------------------------------
export async function setRole(userId: string, role: "user" | "admin"): Promise<AdminResult> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(userId) || !["user", "admin"].includes(role)) return { ok: false, message: t("common.error") };
  if (userId === admin.user.id) return { ok: false, message: t("common.error") };
  const { error } = await admin.db.from("profiles").update({ role }).eq("id", userId);
  if (error) return failure(t, error);
  revalidatePath("/admin/users");
  return { ok: true, message: t("common.saved") };
}

export async function setMessageStatus(id: string, status: "new" | "read" | "archived"): Promise<AdminResult> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(id) || !["new", "read", "archived"].includes(status)) return { ok: false, message: t("common.error") };
  const { error } = await admin.db.from("messages").update({ status }).eq("id", id);
  if (error) return failure(t, error);
  revalidatePath("/admin/messages");
  revalidatePath("/admin");
  return { ok: true, message: t("common.saved") };
}

export async function deleteMessage(id: string): Promise<AdminResult> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(id)) return { ok: false, message: t("common.error") };
  const { error } = await admin.db.from("messages").delete().eq("id", id);
  if (error) return failure(t, error);
  revalidatePath("/admin/messages");
  return { ok: true, message: t("common.saved") };
}
