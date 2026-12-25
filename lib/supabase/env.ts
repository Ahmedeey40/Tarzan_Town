export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export function siteUrl(path = "/") {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://globamart.online";
  return new URL(path, new URL(base).origin).toString();
}
