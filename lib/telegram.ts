import "server-only";

/** Telegram Bot API. The token and webhook secret live only in Vercel environment variables. */
const API = () => process.env.TELEGRAM_API_BASE?.trim() || "https://api.telegram.org";
export const botToken = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
export const webhookSecret = () => process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || "";
export const telegramConfigured = () => Boolean(botToken() && webhookSecret());

export type TgResult<T> = { ok: boolean; result?: T; description?: string };

export async function tg<T = unknown>(method: string, body: Record<string, unknown> = {}): Promise<TgResult<T>> {
  const token = botToken();
  if (!token) return { ok: false, description: "no token" };
  try {
    const response = await fetch(`${API()}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    return (await response.json()) as TgResult<T>;
  } catch (error) {
    console.error("TELEGRAM", method, (error as Error).message);
    return { ok: false, description: "network" };
  }
}

export const sendMessage = (chatId: number, text: string) =>
  tg("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true });

/** Text for Telegram's HTML mode. */
export const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
