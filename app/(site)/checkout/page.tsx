import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import CheckoutForm from "@/components/machine/checkout-form";
import { PageHeader } from "@/components/site/ui";
import { getViewer } from "@/lib/data";
import { listMethods, money, type Plan, planOpen } from "@/lib/machine/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";
import { supabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = { robots: { index: false } };
const UUID = /^[0-9a-f-]{36}$/i;

export default async function CheckoutPage({ searchParams }: { searchParams: { plan?: string } }) {
  const { locale, t } = getT();
  const { user } = await getViewer();
  const planId = searchParams.plan ?? "";
  if (!user) redirect(`/login?next=${encodeURIComponent(`/checkout?plan=${planId}`)}`);
  if (!UUID.test(planId)) notFound();
  const db = supabaseServer();
  const { data: plan } = db ? await db.from("machine_plans").select("*, product:products(name, slug)").eq("id", planId).eq("published", true).maybeSingle() : { data: null };
  if (!plan) notFound();
  if (!(await planOpen(planId))) redirect(`/products/${(plan as unknown as { product: { slug: string } | null }).product?.slug ?? ""}#plans`);
  const methods = await listMethods();
  const product = (plan as unknown as { product: { name: Record<string, string>; slug: string } | null }).product;
  const amount = money((plan as Plan).price, (plan as Plan).currency, locale);
  return (
    <>
      <PageHeader eyebrow={pick(product?.name, locale)} title={t("mp.checkout")} />
      <section className="section">
        <div className="wrap grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <aside className="card h-fit space-y-3 p-6">
            <p className="text-xs uppercase tracking-wider text-muted">{t("mp.yourPlan")}</p>
            <h2 className="font-display text-xl font-bold text-white">{pick((plan as Plan).name, locale)}</h2>
            <p><span className="font-display text-2xl font-bold text-white">{amount}</span> <span className="text-sm text-muted">/ {(plan as Plan).duration_days} {t("mp.days")}</span></p>
            {product && <Link href={`/products/${product.slug}/pricing`} className="text-sm text-primary-300">← {t("mp.plans")}</Link>}
            <p className="border-t border-line pt-3 text-xs leading-5 text-muted">{t("mp.riskShort")}</p>
          </aside>
          <div className="card p-6 sm:p-8">
            <CheckoutForm planId={planId} amount={amount} methods={methods.map((method) => ({
              id: method.id, kind: method.kind, name: pick(method.name, locale), instructions: pick(method.instructions, locale), account_name: method.account_name, account_number: method.account_number,
            }))} labels={{
              payWith: t("mp.payWith"), sendTo: t("mp.sendTo"), afterPaying: t("mp.afterPaying"), reference: t("m.reference"), payerPhone: t("m.payerPhone"),
              optional: t("form.optional"), submit: t("mp.submitPayment"), sending: t("common.sending"), noMethods: t("mp.noMethods"), copy: t("common.copy"),
              copied: t("common.copied"), dashboard: t("md.tab"), payCrypto: t("mp.payCrypto"), redirecting: t("mp.redirecting"),
            }} />
          </div>
        </div>
      </section>
    </>
  );
}
