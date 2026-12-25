import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, MessageCircle } from "lucide-react";
import MachineProduct from "@/components/machine/machine-product";
import { Price } from "@/components/site/ui";
import { getProduct, getSettings } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";
import { Markdown } from "@/lib/markdown";

type Props = { params: { slug: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = getT();
  const product = await getProduct(params.slug);
  if (!product) return {};
  return { title: pick(product.name, locale), description: pick(product.summary, locale), openGraph: { images: product.image_url ? [product.image_url] : [] } };
}

export default async function ProductPage({ params }: Props) {
  const { locale, t } = getT();
  const [product, settings] = await Promise.all([getProduct(params.slug), getSettings()]);
  if (!product) notFound();
  if (product.kind === "machine") return <MachineProduct product={product} />;
  const name = pick(product.name, locale);
  const telegram = settings.contact.telegram;
  const whatsapp = settings.contact.whatsapp?.replace(/\D/g, "");
  const ask = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(name)}` : telegram || (settings.contact.email ? `mailto:${settings.contact.email}?subject=${encodeURIComponent(name)}` : "/contact");
  return (
    <section className="section">
      <div className="wrap">
        <Link href="/products" className="mb-8 inline-flex items-center gap-2 text-sm text-muted hover:text-white"><ArrowLeft size={16} className="rtl:-scale-x-100" /> {t("nav.products")}</Link>
        <div className="grid gap-10 lg:grid-cols-2">
          <div className="card overflow-hidden">
            {product.image_url ? <img src={product.image_url} alt={name} className="aspect-[4/3] w-full object-cover" /> : <div className="aspect-[4/3] bg-gradient-to-br from-primary-500/20 to-accent/10" />}
          </div>
          <div className="space-y-6">
            <h1 className="h-section text-white">{name}</h1>
            <p className="lead">{pick(product.summary, locale)}</p>
            <Price product={product} locale={locale} t={t} />
            {product.tags.length > 0 && <div className="flex flex-wrap gap-2">{product.tags.map((tag) => <span key={tag} className="chip">{tag}</span>)}</div>}
            <div className="flex flex-wrap gap-3">
              {product.buy_url && <a href={product.buy_url} target="_blank" rel="noopener noreferrer" className="btn-primary">{t("common.buy")} <ExternalLink size={15} /></a>}
              <a href={ask} target={ask.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" className={product.buy_url ? "btn-ghost" : "btn-primary"}><MessageCircle size={16} /> {t("common.askToBuy")}</a>
            </div>
            {pick(product.description, locale) && <Markdown text={pick(product.description, locale)} />}
          </div>
        </div>
      </div>
    </section>
  );
}
