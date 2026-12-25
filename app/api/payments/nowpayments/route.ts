import { NextResponse, type NextRequest } from "next/server";
import { getPayment, npIpnSecret, validSignature } from "@/lib/nowpayments";
import { supabaseAnon } from "@/lib/supabase/anon";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;

/** NOWPayments tells us when a payment changes. We check the signature, then ask NOWPayments again. */
export async function POST(request: NextRequest) {
  const raw = await request.text();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (!validSignature(body, request.headers.get("x-nowpayments-sig"))) return NextResponse.json({ ok: false }, { status: 401 });

  const order = String(body.order_id ?? "");
  const paymentId = String(body.payment_id ?? "");
  if (!UUID.test(order) || !/^\d{1,20}$/.test(paymentId)) return NextResponse.json({ ok: true });

  // Second check straight from NOWPayments, so a copied old callback cannot change anything.
  const live = await getPayment(paymentId);
  const source = live.ok && live.data ? live.data : null;
  if (!source || String(source.order_id) !== order) return NextResponse.json({ ok: false }, { status: 409 });

  const db = supabaseAnon();
  if (!db) return NextResponse.json({ ok: false }, { status: 503 });
  const { data, error } = await db.rpc("gateway_payment_event", {
    p_secret: npIpnSecret(),
    p_order: order,
    p_invoice: source.invoice_id ? String(source.invoice_id) : body.invoice_id ? String(body.invoice_id) : null,
    p_payment_id: paymentId,
    p_status: String(source.payment_status),
    p_price: Number(source.price_amount),
    p_price_currency: String(source.price_currency),
    p_paid: source.actually_paid === undefined ? null : Number(source.actually_paid),
    p_pay_currency: source.pay_currency ? String(source.pay_currency) : null,
  });
  if (error) {
    console.error("NOWPAYMENTS IPN", error.message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true, result: data });
}
