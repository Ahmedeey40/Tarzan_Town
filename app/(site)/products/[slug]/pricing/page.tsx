import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import PlanCards from "@/components/machine/plan-cards";
import { PageHeader } from "@/components/site/ui";
import { getProduct, getViewer } from "@/lib/data";
import { getCatalog, listPlans } from "@/lib/machine/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

type Props = { params: { slug: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = getT();
  const product = await getProduct(params.slug);
  return product ? { title: `${t("mp.plans")} — ${pick(product.name, locale)}` } : {};
}

export default async function PricingPage({ params }: Props) {
  const { locale, t } = getT();
  const product = await getProduct(params.slug);
  if (!product || product.kind !== "machine") notFound();
  const [plans, { user }, catalog] = await Promise.all([listPlans(product.id), getViewer(), getCatalog()]);
  const machine = catalog.find((row) => row.product_id === product.id);
  return (
    <>
      <PageHeader eyebrow={pick(product.name, locale)} title={t("mp.plans")} text={user ? undefined : t("mp.loginToBuy")} />
      <section className="section">
        <div className="wrap space-y-8">
          <Link href={`/products/${product.slug}`} className="inline-flex items-center gap-2 text-sm text-muted hover:text-white"><ArrowLeft size={16} className="rtl:-scale-x-100" /> {pick(product.name, locale)}</Link>
          <PlanCards plans={plans} locale={locale} t={t} signedIn={Boolean(user)} open={machine ? machine.customer_open : true} until={machine?.evidence.until} />
          <p className="max-w-3xl text-xs leading-5 text-muted">{t("mp.riskShort")} <Link href="/risk-disclosure" className="text-primary-300">{t("mp.readRisk")}</Link></p>
        </div>
      </section>
    </>
  );
}
