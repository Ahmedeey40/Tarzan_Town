// Sends a machine message to Telegram. Only the database (pg_cron) may call it: it proves itself with the machine
// cron secret. audience "admins" (default): admins only. audience "members": admins and members with an active
// machine plan (the same people who receive the signals). Members' copies cannot be forwarded.
import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ ok: false }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: ok } = await db.rpc("machine_cron_ok", { p_secret: request.headers.get("x-machine-secret") ?? "" });
  if (ok !== true) return json({ ok: false }, 401);
  const { message, audience, machine, at } = (await request.json().catch(() => ({}))) as { message?: string; audience?: string; machine?: string; at?: string };
  if (!message || message.length > 3500) return json({ ok: false, code: "bad_request" }, 400);

  const { data: admins, error } = await db.from("profiles").select("id").in("role", ["admin", "super_admin"]);
  if (error) return json({ ok: false, code: "admin_lookup_failed" }, 500);
  const people = new Set((admins ?? []).map((a) => a.id as string));
  if (audience === "members") {
    const now = new Date().toISOString();
    const { data: subs, error: subError } = await db.from("subscriptions").select("user_id, plan_id")
      .eq("status", "active").lte("starts_at", now).gt("ends_at", now);
    if (subError) return json({ ok: false, code: "subscription_lookup_failed" }, 500);
    const planIds = [...new Set((subs ?? []).map((s) => s.plan_id as string).filter(Boolean))];
    if (planIds.length) {
      const { data: plans, error: planError } = await db.from("machine_plans").select("id, product_id").in("id", planIds);
      if (planError) return json({ ok: false, code: "plan_lookup_failed" }, 500);
      const productIds = [...new Set((plans ?? []).map((p) => p.product_id as string).filter(Boolean))];
      const { data: products, error: productError } = productIds.length
        ? await db.from("products").select("id").in("id", productIds).eq("kind", "machine")
        : { data: [], error: null };
      if (productError) return json({ ok: false, code: "product_lookup_failed" }, 500);
      const machineProducts = new Set((products ?? []).map((p) => p.id as string));
      // A machine's notes go only to that machine's subscribers (each machine is its own product).
      if (machine) {
        const { data: row } = await db.from("machines").select("product_id, switches").eq("key", machine).maybeSingle();
        if (row?.product_id) for (const id of [...machineProducts]) if (id !== row.product_id) machineProducts.delete(id);
        // Machines 2 and 3 reach their customers only once the admin opens them (switches.customer).
        if (machine !== "trend" && ((row?.switches ?? {}) as Record<string, boolean>).customer !== true) machineProducts.clear();
      }
      const machinePlans = new Set((plans ?? []).filter((p) => machineProducts.has(p.product_id as string)).map((p) => p.id as string));
      for (const s of subs ?? []) if (machinePlans.has(s.plan_id as string)) people.add(s.user_id as string);
    }
  }
  if (!people.size) return json({ ok: true, sent: 0, reason: "no_recipients" });

  const { data: links, error: linkError } = await db.from("telegram_links").select("user_id, chat_id").in("user_id", [...people]);
  if (linkError) return json({ ok: false, code: "link_lookup_failed" }, 500);
  const chats = [...new Set((links ?? []).map((l) => l.chat_id as number))];
  // With the event time (`at`), each person reads it on their own clock: the message's last line is the time line.
  const textFor = new Map<number, string>();
  if (at && Number.isFinite(Date.parse(at))) {
    const { data: zones } = await db.from("profiles").select("id, timezone").in("id", [...people]);
    const zoneOf = new Map((zones ?? []).map((z) => [z.id as string, z.timezone as string | null]));
    for (const link of links ?? []) {
      const tz = zoneOf.get(link.user_id as string);
      if (!tz) continue;
      try {
        const local = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at)).replace(",", "");
        const lines = message.split("\n");
        lines[lines.length - 1] = `${local} (${tz.split("/").pop()!.replace(/_/g, " ")})`;
        textFor.set(link.chat_id as number, lines.join("\n"));
      } catch { /* unknown zone: keep Somalia + New York */ }
    }
  }
  const token = (Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "").trim();
  let sent = 0, failed = 0;
  for (let i = 0; i < chats.length; i += 25) {
    const started = Date.now();
    await Promise.all(chats.slice(i, i + 25).map(async (chat) => {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text: textFor.get(chat) ?? message, protect_content: audience === "members" }), signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      if (response?.ok) sent++; else failed++;
    }));
    // Telegram allows about 30 messages a second.
    if (i + 25 < chats.length) await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - started))));
  }
  return json({ ok: failed === 0, sent, failed, people: people.size, linked: chats.length });
});
