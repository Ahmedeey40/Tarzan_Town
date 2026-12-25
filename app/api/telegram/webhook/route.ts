import { NextResponse, type NextRequest } from "next/server";
import { botLang, botText } from "@/lib/machine/bot-texts";
import { supabaseAnon } from "@/lib/supabase/anon";
import { esc, sendMessage, webhookSecret } from "@/lib/telegram";

export const dynamic = "force-dynamic";

type Update = { message?: { text?: string; chat?: { id: number; type?: string }; from?: { id: number; username?: string; language_code?: string; is_bot?: boolean } } };

/** Telegram sends every message to the bot here. Telegram proves itself with the secret header. */
export async function POST(request: NextRequest) {
  const secret = webhookSecret();
  if (!secret || request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const update = (await request.json().catch(() => null)) as Update | null;
  const message = update?.message;
  if (!message?.from || message.from.is_bot || !message.chat || message.chat.type !== "private") return NextResponse.json({ ok: true });

  const lang = botLang(message.from.language_code);
  const text = (message.text ?? "").trim();
  const db = supabaseAnon();
  const reply = (body: string) => sendMessage(message.chat!.id, body);
  if (!db) {
    await reply(botText("error", lang));
    return NextResponse.json({ ok: true });
  }

  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/.exec(text);
  if (start && start[1]) {
    const { data, error } = await db.rpc("telegram_link_account", {
      p_secret: secret, p_token: start[1], p_tg_user: message.from.id, p_chat: message.chat.id, p_username: message.from.username ?? null,
    });
    if (error) console.error("TELEGRAM LINK", error.message);
    await reply(botText(error ? "error" : String(data), lang));
  } else if (/^\/status(?:@\w+)?$/.test(text)) {
    const { data, error } = await db.rpc("telegram_account_status", { p_secret: secret, p_tg_user: message.from.id });
    const status = data as { linked?: boolean; active?: boolean; ends_at?: string } | null;
    if (error || !status) await reply(botText("error", lang));
    else if (!status.linked) await reply(botText("notLinked", lang));
    else if (status.active && status.ends_at) await reply(`${botText("active", lang)} <b>${esc(new Date(status.ends_at).toUTCString().slice(5, 22))} UTC</b>`);
    else await reply(botText("inactive", lang));
  } else {
    await reply(botText("help", lang));
  }
  return NextResponse.json({ ok: true });
}
