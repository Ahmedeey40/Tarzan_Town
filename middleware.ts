import { createServerClient, type CookieOptions } from "@supabase/ssr";

type CookieList = { name: string; value: string; options: CookieOptions }[];
import { NextResponse, type NextRequest } from "next/server";
import { LEGACY } from "@/lib/legacy";
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/env";

/** Keeps the Supabase session fresh, and sends signed-out visitors of private pages to log in. */
export async function middleware(request: NextRequest) {
  let oldPath = request.nextUrl.pathname;
  try { oldPath = decodeURIComponent(oldPath); } catch { /* keep as is */ }
  const moved = LEGACY[oldPath];
  if (moved) {
    const url = request.nextUrl.clone();
    const [pathname, hash] = moved.split("#");
    url.pathname = pathname;
    url.hash = hash ? `#${hash}` : "";
    return NextResponse.redirect(url, 308);
  }

  let response = NextResponse.next({ request });
  if (!supabaseConfigured) return response;

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(list: CookieList) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  if (!data.user && (path.startsWith("/dashboard") || path.startsWith("/admin") || path.startsWith("/checkout"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|seed/|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|txt|xml|webmanifest)$).*)"],
};
