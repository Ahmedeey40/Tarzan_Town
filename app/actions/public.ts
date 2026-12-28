"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getT } from "@/lib/locale";
import { supabaseServer } from "@/lib/supabase/server";

export type ActionResult = { ok: boolean; message: string };

const UUID = /^[0-9a-f-]{36}$/i;

/** Database messages that are safe to show (from our own limits), else a general error. */
function friendly(error: { message?: string } | null, fallback: string) {
  const text = error?.message ?? "";
  return /too many|too fast|already|waiting/i.test(text) ? text : fallback;
}

async function viewer() {
  const db = supabaseServer();
  if (!db) return { db: null, user: null };
  const { data } = await db.auth.getUser();
  return { db, user: data.user };
}

const messageSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  subject: z.string().trim().max(120).optional(),
  body: z.string().trim().min(10).max(4000),
  website: z.string().max(0).optional(), // a hidden field people leave empty; bots fill it
});

export async function sendMessage(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { t } = getT();
  const parsed = messageSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: t("common.error") };
  const { db, user } = await viewer();
  if (!db) return { ok: false, message: t("common.notConfigured") };
  const { website: _hp, ...row } = parsed.data;
  const { error } = await db.from("messages").insert({ ...row, subject: row.subject || null, user_id: user?.id ?? null });
  if (error) return { ok: false, message: friendly(error, t("common.error")) };
  return { ok: true, message: t("contact.sentOk") };
}

const postSchema = z.object({ title: z.string().trim().min(4).max(140), body: z.string().trim().min(10).max(5000) });

export async function createPost(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { t } = getT();
  const parsed = postSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: t("common.error") };
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("community.loginToPost") };
  const { error } = await db.from("posts").insert({ ...parsed.data, author_id: user.id });
  if (error) return { ok: false, message: friendly(error, t("common.error")) };
  revalidatePath("/community");
  return { ok: true, message: t("common.saved") };
}

export async function createComment(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { t } = getT();
  const postId = String(form.get("post_id") ?? "");
  const body = String(form.get("body") ?? "").trim();
  if (!UUID.test(postId) || body.length < 2 || body.length > 2000) return { ok: false, message: t("common.error") };
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("community.loginToPost") };
  const { error } = await db.from("comments").insert({ post_id: postId, body, author_id: user.id });
  if (error) return { ok: false, message: friendly(error, t("common.error")) };
  revalidatePath(`/community/${postId}`);
  return { ok: true, message: t("common.saved") };
}

export async function deleteOwn(kind: "posts" | "comments" | "takes", id: string): Promise<ActionResult> {
  const { t } = getT();
  if (!UUID.test(id)) return { ok: false, message: t("common.error") };
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("auth.loginNeeded") };
  // Row Level Security allows this only for the author (or an admin).
  const { error } = await db.from(kind).delete().eq("id", id);
  if (error) return { ok: false, message: t("common.error") };
  revalidatePath("/community");
  revalidatePath("/dashboard");
  return { ok: true, message: t("common.saved") };
}

const reviewSchema = z.object({
  name: z.string().trim().min(2).max(60),
  role: z.string().trim().max(60).optional(),
  body: z.string().trim().min(10).max(600),
  rating: z.coerce.number().int().min(1).max(5),
  product_id: z.union([z.literal(""), z.string().uuid()]).optional(),
});

export async function submitTestimonial(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { t } = getT();
  const parsed = reviewSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: t("common.error") };
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("auth.loginNeeded") };
  const { error } = await db.from("testimonials").insert({ ...parsed.data, role: parsed.data.role || null, product_id: parsed.data.product_id || null, user_id: user.id });
  if (error) return { ok: false, message: friendly(error, t("common.error")) };
  revalidatePath("/dashboard/review");
  return { ok: true, message: t("dash.reviewSent") };
}

const takeSchema = z.object({
  title: z.string().trim().min(2).max(120),
  prompt: z.string().trim().min(10).max(3000),
  image_url: z.string().url().max(500),
});

export async function submitTake(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { t } = getT();
  const parsed = takeSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: t("common.error") };
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("auth.loginNeeded") };
  // Only pictures the person uploaded to their own folder.
  if (!parsed.data.image_url.includes(`/storage/v1/object/public/uploads/${user.id}/`)) return { ok: false, message: t("common.error") };
  const { error } = await db.from("takes").insert({ ...parsed.data, author_id: user.id, status: "pending" });
  if (error) return { ok: false, message: friendly(error, t("common.error")) };
  revalidatePath("/dashboard/takes");
  return { ok: true, message: t("dash.takeSent") };
}

const profileSchema = z.object({
  full_name: z.string().trim().min(2).max(80),
  bio: z.string().trim().max(500).optional(),
  avatar_url: z.string().url().max(500).optional().or(z.literal("")),
  is_public: z.enum(["on"]).optional(),
});

export async function updateProfile(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { t } = getT();
  const parsed = profileSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: t("common.error") };
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("auth.loginNeeded") };
  const avatar = parsed.data.avatar_url || null;
  if (avatar && !avatar.includes(`/storage/v1/object/public/uploads/${user.id}/`)) return { ok: false, message: t("common.error") };
  const { error } = await db
    .from("profiles")
    .update({ full_name: parsed.data.full_name, bio: parsed.data.bio || null, avatar_url: avatar, is_public: parsed.data.is_public === "on" })
    .eq("id", user.id);
  if (error) return { ok: false, message: t("common.error") };
  revalidatePath("/", "layout");
  return { ok: true, message: t("common.saved") };
}
