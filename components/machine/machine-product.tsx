import Link from "next/link";
import { ArrowRight, BellRing, LineChart, ShieldAlert, ShieldCheck } from "lucide-react";
import type { Product } from "@/lib/data";
import { listPlans } from "@/lib/machine/data";
import { getViewer } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";
import { Markdown } from "@/lib/markdown";
import PlanCards from "./plan-cards";

/** The page of the Trading Machine product: what it does, plans, honest evidence, risk. */
export default async function MachineProduct({ product }: { product: Product }) {
  const { locale, t } = getT();
  const [plans, { user }] = await Promise.all([listPlans(product.id), getViewer()]);
  const name = pick(product.name, locale);
  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div className="absolute inset-0 bg-grid opacity-60" aria-hidden="true" />
        <div className="absolute -top-40 start-1/2 h-96 w-[48rem] -translate-x-1/2 rounded-full bg-amber-400/10 blur-3xl rtl:translate-x-1/2" aria-hidden="true" />
        <div className="wrap relative grid gap-10 py-16 sm:py-24 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div className="space-y-6">
            <span className="eyebrow border-amber-400/30 bg-amber-400/10 text-amber-300">XAUUSD · Gold</span>
            <h1 className="h-display text-white">{name}</h1>
            <p className="lead max-w-xl">{pick(product.summary, locale)}</p>
            <div className="flex flex-wrap gap-3">
              <Link href={`/products/${product.slug}/pricing`} className="btn-primary">{t("mp.getStarted")} <ArrowRight size={16} className="rtl:-scale-x-100" /></Link>
              <a href="#plans" className="btn-ghost">{t("mp.plans")}</a>
            </div>
            <p className="flex items-start gap-2 text-xs leading-5 text-muted"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-300" /> {t("mp.signalsOnly")}</p>
          </div>
          <div className="card overflow-hidden">
            {product.image_url ? (
              <img src={product.image_url} alt="" className="aspect-[4/3] w-full object-cover" />
            ) : (
              <div className="grid aspect-[4/3] place-items-center bg-gradient-to-br from-amber-400/15 via-primary-500/10 to-transparent p-8">
                <div className="w-full max-w-xs space-y-3 rounded-2xl border border-line bg-ink/80 p-5 font-mono text-sm">
                  <p className="flex items-center gap-2 text-amber-300"><BellRing size={15} /> XAUUSD</p>
                  <p className="text-white">BUY / SELL</p>
                  <p className="text-muted">ENTRY · SL · TP1 · TP2 · TP3</p>
                  <p className="text-xs text-slate-500">STATUS</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <div>{pick(product.description, locale) && <Markdown text={pick(product.description, locale)} />}</div>
          <aside className="space-y-4">
            <div className="card space-y-3 p-6">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><LineChart size={18} className="text-amber-300" /> {t("mp.evidence")}</h2>
              <p className="text-sm leading-6 text-muted">{t("mp.noEvidence")}</p>
            </div>
            <div className="card space-y-3 border-rose-500/30 p-6">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><ShieldAlert size={18} className="text-rose-300" /> {t("mp.risk")}</h2>
              <p className="text-sm leading-6 text-muted">{t("mp.riskShort")}</p>
              <Link href="/risk-disclosure" className="text-sm font-medium text-primary-300 hover:text-primary-400">{t("mp.readRisk")} →</Link>
            </div>
          </aside>
        </div>
      </section>

      <section id="plans" className="section scroll-mt-20 border-t border-line">
        <div className="wrap space-y-8">
          <h2 className="h-section text-white">{t("mp.plans")}</h2>
          <PlanCards plans={plans} locale={locale} t={t} signedIn={Boolean(user)} />
        </div>
      </section>
    </>
  );
}
