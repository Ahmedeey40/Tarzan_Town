import type { MetadataRoute } from "next";
import { listProducts, listPosts } from "@/lib/data";
import { siteUrl } from "@/lib/supabase/env";

export const revalidate = 3600;

const PAGES = ["", "/about", "/services", "/products", "/websites", "/takes", "/library", "/community", "/learn", "/how-it-works", "/help", "/contact", "/terms", "/privacy"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl("").replace(/\/$/, "");
  const [products, posts] = await Promise.all([listProducts(), listPosts(100)]);
  return [
    ...PAGES.map((path) => ({ url: `${base}${path}`, changeFrequency: "weekly" as const, priority: path ? 0.7 : 1 })),
    ...products.map((product) => ({ url: `${base}/products/${product.slug}`, changeFrequency: "weekly" as const, priority: 0.6 })),
    ...posts.map((post) => ({ url: `${base}/community/${post.id}`, lastModified: post.created_at, changeFrequency: "daily" as const, priority: 0.4 })),
  ];
}
