import "server-only";
import { cache } from "react";
import type { Text } from "./i18n";
import { supabaseServer } from "./supabase/server";

/** Everything the public pages read. Each loader returns empty data if the database is not connected. */

export type Settings = {
  site: { name?: string; brand_first?: string; brand_second?: string; tagline?: Text; start_year?: number; clients?: number; adsense_client?: string };
  hero: { eyebrow?: Text; title_start?: Text; title_highlight?: Text; title_end?: Text; subtitle?: Text; image_url?: string; badges?: string[] };
  about: { name?: string; role?: Text; bio?: Text; image_url?: string; verified_note?: Text; highlights?: { icon?: string; title?: Text; text?: Text }[] };
  contact: { email?: string; phone?: string; whatsapp?: string; telegram?: string; location?: Text; response_time?: Text };
  socials: { links?: { label: string; url: string }[] };
  seo: { title?: Text; description?: Text };
  build_types: { items?: { icon?: string; label?: Text }[] };
};

export type Product = {
  id: string; slug: string; name: Text; summary: Text; description: Text; price: number | null; currency: string;
  image_url: string | null; buy_url: string | null; tags: string[]; featured: boolean; published: boolean; sort: number; kind?: "standard" | "machine";
};
export type Website = {
  id: string; title: Text; description: Text; url: string; image_url: string | null; client: string | null;
  kind: "built" | "redesigned" | "fixed"; tags: string[]; year: number | null; featured: boolean;
};
export type Service = { id: string; icon: string; title: Text; description: Text };
export type Skill = { id: string; category: string; name: string };
export type Design = { id: string; title: Text; description: Text; category: Text; image_url: string; link_url: string | null };
export type Take = { id: string; title: string; prompt: string; image_url: string; status: string; created_at: string; author: { full_name: string } | null };
export type Video = { id: string; youtube_id: string; title: Text; kind: string };
export type Testimonial = { id: string; name: string; role: string | null; body: string; rating: number; created_at: string };
export type Page = { slug: string; title: Text; intro: Text; body: Text; updated_at: string };
export type Faq = { id: string; category: string; question: Text; answer: Text };
export type Author = { id: string; full_name: string; avatar_url: string | null };
export type Post = { id: string; title: string; body: string; status: string; created_at: string; author: Author | null; comments: { count: number }[] };
export type Comment = { id: string; body: string; created_at: string; status: string; author: Author | null };
export type Profile = { id: string; full_name: string; avatar_url: string | null; bio: string | null; role: "user" | "admin"; is_public: boolean; created_at: string };

const EMPTY_SETTINGS: Settings = { site: {}, hero: {}, about: {}, contact: {}, socials: {}, seo: {}, build_types: {} };

export const getSettings = cache(async (): Promise<Settings> => {
  const db = supabaseServer();
  if (!db) return EMPTY_SETTINGS;
  const { data } = await db.from("settings").select("key, value");
  const out = { ...EMPTY_SETTINGS } as Record<string, unknown>;
  for (const row of data ?? []) out[row.key] = row.value ?? {};
  return out as Settings;
});

async function list<T>(table: string, columns: string, build?: (query: any) => any): Promise<T[]> {
  const db = supabaseServer();
  if (!db) return [];
  let query = db.from(table).select(columns);
  query = build ? build(query) : query;
  const { data, error } = await query;
  if (error) {
    console.error(`DATA ${table}:`, error.message);
    return [];
  }
  return (data ?? []) as T[];
}

export const listProducts = cache((featuredOnly = false) =>
  list<Product>("products", "*", (q) => {
    let query = q.eq("published", true);
    if (featuredOnly) query = query.eq("featured", true);
    return query.order("sort").order("created_at", { ascending: false });
  }),
);

export const getProduct = cache(async (slug: string) => {
  const rows = await list<Product>("products", "*", (q) => q.eq("slug", slug).eq("published", true).limit(1));
  return rows[0] ?? null;
});

export const listWebsites = cache((featuredOnly = false) =>
  list<Website>("websites", "*", (q) => {
    let query = q.eq("published", true);
    if (featuredOnly) query = query.eq("featured", true);
    return query.order("sort").order("created_at", { ascending: false });
  }),
);

export const listServices = cache(() => list<Service>("services", "id, icon, title, description", (q) => q.eq("published", true).order("sort")));
export const listSkills = cache(() => list<Skill>("skills", "id, category, name", (q) => q.eq("published", true).order("sort")));
export const listDesigns = cache(() => list<Design>("designs", "*", (q) => q.eq("published", true).order("sort")));
export const listVideos = cache(() => list<Video>("videos", "*", (q) => q.eq("published", true).order("sort")));
export const listFaqs = cache(() => list<Faq>("faqs", "*", (q) => q.eq("published", true).order("sort")));

export const listTakes = cache(() =>
  list<Take>("takes", "id, title, prompt, image_url, status, created_at, author:profiles(full_name)", (q) =>
    q.eq("status", "published").order("sort").order("created_at", { ascending: false }),
  ),
);

export const listTestimonials = cache(() =>
  list<Testimonial>("testimonials", "id, name, role, body, rating, created_at", (q) => q.eq("status", "approved").order("created_at", { ascending: false }).limit(12)),
);

export const getPage = cache(async (slug: string) => {
  const rows = await list<Page>("pages", "*", (q) => q.eq("slug", slug).limit(1));
  return rows[0] ?? null;
});

export const listPosts = cache((limit = 30) =>
  list<Post>("posts", "id, title, body, status, created_at, author:profiles(id, full_name, avatar_url), comments(count)", (q) =>
    q.eq("status", "published").order("created_at", { ascending: false }).limit(limit),
  ),
);

export const getPost = cache(async (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const rows = await list<Post>("posts", "id, title, body, status, created_at, author:profiles(id, full_name, avatar_url), comments(count)", (q) => q.eq("id", id).limit(1));
  return rows[0] ?? null;
});

export const listComments = cache((postId: string) =>
  list<Comment>("comments", "id, body, created_at, status, author:profiles(id, full_name, avatar_url)", (q) =>
    q.eq("post_id", postId).eq("status", "published").order("created_at"),
  ),
);

export const listMembers = cache(() =>
  list<Author>("profiles", "id, full_name, avatar_url", (q) => q.eq("is_public", true).order("created_at", { ascending: false }).limit(12)),
);

/** The signed-in person and their profile, or nulls. */
export const getViewer = cache(async () => {
  const db = supabaseServer();
  if (!db) return { user: null, profile: null };
  const { data } = await db.auth.getUser();
  if (!data.user) return { user: null, profile: null };
  const { data: profile } = await db.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  return { user: data.user, profile: (profile as Profile | null) ?? null };
});

/** Real numbers for the homepage. */
export const getStats = cache(async (settings: Settings) => {
  const db = supabaseServer();
  const count = async (table: string) => {
    if (!db) return 0;
    const { count: total } = await db.from(table).select("id", { count: "exact", head: true }).eq("published", true);
    return total ?? 0;
  };
  const [websites, skills] = await Promise.all([count("websites"), count("skills")]);
  const start = Number(settings.site.start_year) || 0;
  const years = start ? Math.max(1, new Date().getFullYear() - start) : 0;
  return { years, websites, skills, clients: Number(settings.site.clients) || 0 };
});
