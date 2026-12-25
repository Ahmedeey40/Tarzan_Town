import Link from "next/link";
import { ArrowUpRight, ExternalLink, Star } from "lucide-react";
import type { Design, Product, Service, Website } from "@/lib/data";
import { pick, type Locale, type Translate } from "@/lib/i18n";
import { Icon } from "@/lib/icons";

export function SectionHeading({ eyebrow, title, text, action }: { eyebrow?: string; title: string; text?: string; action?: { href: string; label: string } }) {
  return (
    <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl space-y-3">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2 className="h-section text-white">{title}</h2>
        {text && <p className="lead">{text}</p>}
      </div>
      {action && (
        <Link href={action.href} className="btn-ghost shrink-0">
          {action.label} <ArrowUpRight size={16} className="rtl:-scale-x-100" />
        </Link>
      )}
    </div>
  );
}

export function PageHeader({ eyebrow, title, text }: { eyebrow?: string; title: string; text?: string }) {
  return (
    <section className="relative overflow-hidden border-b border-line">
      <div className="bg-grid absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" aria-hidden="true" />
      <div className="absolute -top-32 start-1/3 h-72 w-72 rounded-full bg-primary-500/20 blur-3xl" aria-hidden="true" />
      <div className="wrap relative py-16 sm:py-20">
        {eyebrow && <p className="eyebrow mb-5">{eyebrow}</p>}
        <h1 className="h-display max-w-3xl text-white">{title}</h1>
        {text && <p className="lead mt-5 max-w-2xl">{text}</p>}
      </div>
    </section>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="card px-6 py-12 text-center text-muted">{text}</div>;
}

export function Price({ product, locale, t }: { product: Product; locale: Locale; t: Translate }) {
  if (product.price === null || product.price === undefined) return null;
  if (Number(product.price) === 0) return <span className="font-display text-xl font-bold text-white">{t("common.free")}</span>;
  const value = new Intl.NumberFormat(locale === "ar" ? "ar" : locale === "so" ? "so-SO" : "en-US", { style: "currency", currency: product.currency || "USD" }).format(Number(product.price));
  return <span className="font-display text-xl font-bold text-white">{value}</span>;
}

export function ProductCard({ product, locale, t }: { product: Product; locale: Locale; t: Translate }) {
  return (
    <article className="card card-hover group flex flex-col overflow-hidden">
      <Link href={`/products/${product.slug}`} className="relative block aspect-[16/10] overflow-hidden bg-surface">
        {product.image_url ? (
          <img src={product.image_url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
        ) : (
          <div className="flex h-full items-center justify-center bg-gradient-to-br from-primary-500/20 to-accent/10 font-display text-2xl font-bold text-white/70">{pick(product.name, locale).slice(0, 1)}</div>
        )}
        {product.featured && <span className="chip absolute start-3 top-3 border-primary-500/40 bg-ink/70 text-primary-300"><Star size={12} /> {t("common.featured")}</span>}
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-6">
        <h3 className="font-display text-lg font-semibold text-white"><Link href={`/products/${product.slug}`}>{pick(product.name, locale)}</Link></h3>
        <p className="flex-1 text-sm leading-6 text-muted">{pick(product.summary, locale)}</p>
        {product.tags.length > 0 && <div className="flex flex-wrap gap-2">{product.tags.slice(0, 4).map((tag) => <span key={tag} className="chip">{tag}</span>)}</div>}
        <div className="mt-2 flex items-center justify-between gap-3">
          <Price product={product} locale={locale} t={t} />
          {product.kind === "machine"
            ? <Link href={`/products/${product.slug}`} className="btn-primary btn-sm">{t("mp.getStarted")}</Link>
            : <Link href={`/products/${product.slug}`} className="btn-ghost btn-sm">{t("common.viewDetails")}</Link>}
        </div>
      </div>
    </article>
  );
}

export function WebsiteCard({ site, locale, t }: { site: Website; locale: Locale; t: Translate }) {
  let host = site.url;
  try { host = new URL(site.url).hostname.replace(/^www\./, ""); } catch { /* keep the url */ }
  return (
    <article className="card card-hover group flex flex-col overflow-hidden">
      <a href={site.url} target="_blank" rel="noopener noreferrer" className="relative block aspect-[16/10] overflow-hidden border-b border-line bg-surface">
        <div className="flex items-center gap-1.5 border-b border-line bg-ink/80 px-3 py-2" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-400/70" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
          <span className="ms-2 truncate text-[11px] text-muted" dir="ltr">{host}</span>
        </div>
        {site.image_url ? (
          <img src={site.image_url} alt="" loading="lazy" className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-[1.03]" />
        ) : (
          <div className="flex h-full items-center justify-center text-muted"><ExternalLink size={28} /></div>
        )}
      </a>
      <div className="flex flex-1 flex-col gap-3 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip border-accent/30 text-accent">{t(`kind.${site.kind}`)}</span>
          {site.year && <span className="chip">{site.year}</span>}
        </div>
        <h3 className="font-display text-lg font-semibold text-white">{pick(site.title, locale)}</h3>
        <p className="flex-1 text-sm leading-6 text-muted">{pick(site.description, locale)}</p>
        {site.tags.length > 0 && <div className="flex flex-wrap gap-2">{site.tags.map((tag) => <span key={tag} className="chip">{tag}</span>)}</div>}
        <a href={site.url} target="_blank" rel="noopener noreferrer" className="btn-primary mt-2 w-full">
          {t("websites.open")} <ExternalLink size={15} />
        </a>
      </div>
    </article>
  );
}

export function ServiceCard({ service, locale }: { service: Service; locale: Locale }) {
  return (
    <article className="card card-hover p-6">
      <span className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-primary-500/30 bg-primary-500/10 text-primary-300"><Icon name={service.icon} size={22} /></span>
      <h3 className="font-display text-lg font-semibold text-white">{pick(service.title, locale)}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{pick(service.description, locale)}</p>
    </article>
  );
}

export function DesignCard({ design, locale }: { design: Design; locale: Locale }) {
  const body = (
    <>
      <div className="aspect-[4/3] overflow-hidden bg-surface"><img src={design.image_url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" /></div>
      <div className="space-y-2 p-5">
        {pick(design.category, locale) && <p className="text-xs font-semibold uppercase tracking-wider text-accent">{pick(design.category, locale)}</p>}
        <h3 className="font-display text-base font-semibold text-white">{pick(design.title, locale)}</h3>
        <p className="text-sm leading-6 text-muted">{pick(design.description, locale)}</p>
      </div>
    </>
  );
  return design.link_url ? (
    <a href={design.link_url} target="_blank" rel="noopener noreferrer" className="card card-hover group block overflow-hidden">{body}</a>
  ) : (
    <article className="card group overflow-hidden">{body}</article>
  );
}

export function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex gap-0.5 text-amber-300" aria-label={`${value}/5`}>
      {Array.from({ length: 5 }, (_, i) => <Star key={i} size={14} fill={i < value ? "currentColor" : "none"} />)}
    </span>
  );
}
