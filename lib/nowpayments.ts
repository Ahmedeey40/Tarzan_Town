import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/** NOWPayments (crypto payments). The API key and IPN secret live only in Vercel environment variables. */
const base = () =>
  process.env.NOWPAYMENTS_API_BASE?.trim() ||
  (process.env.NOWPAYMENTS_SANDBOX?.trim() === "true" ? "https://api-sandbox.nowpayments.io" : "https://api.nowpayments.io");
export const npApiKey = () => process.env.NOWPAYMENTS_API_KEY?.trim() || "";
export const npIpnSecret = () => process.env.NOWPAYMENTS_IPN_SECRET?.trim() || "";
export const nowpaymentsConfigured = () => Boolean(npApiKey() && npIpnSecret());
export const nowpaymentsSandbox = () => process.env.NOWPAYMENTS_SANDBOX?.trim() === "true";

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<{ ok: boolean; data?: T; error?: string }> {
  try {
    const response = await fetch(`${base()}${path}`, {
      method,
      headers: { "x-api-key": npApiKey(), "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const data = (await response.json().catch(() => null)) as T | null;
    if (!response.ok || !data) return { ok: false, error: `HTTP ${response.status}` };
    return { ok: true, data };
  } catch (error) {
    console.error("NOWPAYMENTS", path, (error as Error).message);
    return { ok: false, error: "network" };
  }
}

export const npStatus = () => call<{ message: string }>("GET", "/v1/status");

export const createInvoice = (input: { price_amount: number; price_currency: string; order_id: string; order_description: string; ipn_callback_url: string; success_url: string; cancel_url: string }) =>
  call<{ id: string | number; invoice_url: string }>("POST", "/v1/invoice", input);

export type NpPayment = { payment_id: number | string; payment_status: string; order_id: string; invoice_id?: number | string | null; price_amount: number; price_currency: string; actually_paid?: number; pay_currency?: string };
export const getPayment = (id: string) => call<NpPayment>("GET", `/v1/payment/${encodeURIComponent(id)}`);

/** Keys sorted at every level, as NOWPayments signs them. */
function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    return Object.keys(value as Record<string, unknown>).sort().reduce<Record<string, unknown>>((out, key) => {
      out[key] = sortDeep((value as Record<string, unknown>)[key]);
      return out;
    }, {});
  }
  return value;
}

export function signBody(body: unknown, secret: string) {
  return createHmac("sha512", secret).update(JSON.stringify(sortDeep(body))).digest("hex");
}

/** Is x-nowpayments-sig the HMAC-SHA512 of the sorted body with our IPN secret? */
export function validSignature(body: unknown, signature: string | null) {
  const secret = npIpnSecret();
  if (!secret || !signature || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  const expected = Buffer.from(signBody(body, secret), "hex");
  const given = Buffer.from(signature.toLowerCase(), "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
