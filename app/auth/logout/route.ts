import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

async function logout(request: NextRequest) {
  await supabaseServer()?.auth.signOut();
  return NextResponse.redirect(new URL("/", request.nextUrl.origin), { status: 303 });
}

export const GET = logout;
export const POST = logout;
