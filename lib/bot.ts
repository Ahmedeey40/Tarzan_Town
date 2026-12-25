import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase/env";

/**
 * The Telegram bot runs on Supabase as the Edge Function "telegram-bot".
 * The bot token and webhook secret live only in Supabase → Edge Functions → Secrets;
 * the website never sees them. Admin pages call the function with the signed-in admin's session,
 * and the function checks again that the person is an admin.
 */
export type BotStatus = {
  ok: boolean; token?: boolean; secret?: boolean; username?: string | null; webhook?: boolean; last_error?: string | null; reachable?: boolean; code?: string;
};

export async function callBot<T extends { ok: boolean; code?: string }>(db: SupabaseClient, body: Record<string, unknown>): Promise<T> {
  const { data } = await db.auth.getSession();
  const jwt = data.session?.access_token;
  if (!jwt) return { ok: false, code: "unauthorized" } as T;
  try {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/telegram-bot`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jwt}`, apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    if (response.status === 404) return { ok: false, code: "no_function" } as T;
    const json = (await response.json().catch(() => null)) as T | null;
    return json ?? ({ ok: false, code: "no_function" } as T);
  } catch (error) {
    console.error("BOT FUNCTION:", (error as Error).message);
    return { ok: false, code: "no_function" } as T;
  }
}
