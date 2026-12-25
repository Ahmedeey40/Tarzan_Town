import Link from "next/link";
import { ArrowRight, Quote } from "lucide-react";
import { DesignCard, ProductCard, SectionHeading, ServiceCard, Stars, WebsiteCard } from "@/components/site/ui";
import { getSettings, getStats, listDesigns, listProducts, listServices, listSkills, listTestimonials, listWebsites } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { Icon, SocialIcon } from "@/lib/icons";
import { getT } from "@/lib/locale";


const SKILL_GROUPS = ["frontend", "backend", "database", "systems", "design", "tools"];

export default async function HomePage() {
  const { locale, t } = getT();
  const [settings, products, websites, services, skills, designs, reviews] = await Promise.all([
    getSettings(),
    listProducts(true),
    listWebsites(true),
    listServices(),
    listSkills(),
    listDesigns(),
    listTestimonials(),
  ]);
  const stats = await getStats(settings);
  const hero = settings.hero;
  const socials = settings.socials.links ?? [];
  const groups = SKILL_GROUPS.map((group) => ({ group, items: skills.filter((skill) => skill.category === group) })).filter((g) => g.items.length);
  const numbers = [
    { value: stats.years, label: t("home.statsYears") },
    { value: stats.websites, label: t("home.statsWebsites") },
    { value: stats.skills, label: t("home.statsTech") },
    { value: stats.clients, label: t("home.statsClients") },
  ].filter((item) => item.value > 0);

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" aria-hidden="true" />
        <div className="absolute -start-24 top-10 h-80 w-80 rounded-full bg-primary-500/25 blur-3xl" aria-hidden="true" />
        <div className="absolute -end-24 bottom-0 h-80 w-80 rounded-full bg-accent/15 blur-3xl" aria-hidden="true" />
        <div className="wrap relative grid items-center gap-14 py-16 sm:py-24 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            {pick(hero.eyebrow, locale) && <p className="eyebrow mb-6"><span className="h-1.5 w-1.5 rounded-full bg-accent" />{pick(hero.eyebrow, locale)}</p>}
            <h1 className="h-display text-white">
              {pick(hero.title_start, locale)} <span className="gradient-text">{pick(hero.title_highlight, locale)}</span> {pick(hero.title_end, locale)}
            </h1>
            <p className="lead mt-6 max-w-xl">{pick(hero.subtitle, locale)}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/websites" className="btn-primary">{t("home.viewWork")} <ArrowRight size={16} className="rtl:-scale-x-100" /></Link>
              <Link href="/contact" className="btn-ghost">{t("home.contactMe")}</Link>
            </div>
            {socials.length > 0 && (
              <div className="mt-8 flex gap-2">
                {socials.map((link) => (
                  <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer" aria-label={link.label} className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line text-slate-300 transition hover:border-primary-500/50 hover:text-white">
                    <SocialIcon label={link.label} url={link.url} />
                  </a>
                ))}
              </div>
            )}
          </div>
          {hero.image_url && (
            <div className="relative mx-auto w-full max-w-sm">
              <div className="absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-primary-500/30 to-accent/20 blur-2xl" aria-hidden="true" />
              <div className="card relative overflow-hidden rounded-[2rem] p-2">
                <img src={hero.image_url} alt={settings.about.name || ""} className="aspect-[4/5] w-full rounded-[1.6rem] object-cover" />
              </div>
              {(hero.badges ?? []).slice(0, 3).map((badge, i) => (
                <span key={badge} className={`chip absolute bg-ink/90 px-3 py-1.5 text-sm text-white shadow-card ${["start-3 top-6 sm:-start-6 sm:top-10", "end-3 top-1/2 sm:-end-6", "start-3 bottom-6 sm:-start-4 sm:bottom-10"][i]}`}>{badge}</span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* What I build */}
      {(settings.build_types.items ?? []).length > 0 && (
        <section className="border-y border-line bg-surface/50 py-12">
          <div className="wrap text-center">
            <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">{t("home.buildTitle")}</h2>
            <p className="lead mx-auto mt-3 max-w-2xl">{t("home.buildText")}</p>
            <ul className="mt-8 flex flex-wrap justify-center gap-3">
              {(settings.build_types.items ?? []).map((item, i) => (
                <li key={i} className="chip px-4 py-2 text-sm"><Icon name={item.icon} size={15} className="text-primary-300" /> {pick(item.label, locale)}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Products */}
      {products.length > 0 && (
        <section className="section">
          <div className="wrap">
            <SectionHeading title={t("home.productsTitle")} text={t("home.productsText")} action={{ href: "/products", label: t("common.viewAll") }} />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{products.slice(0, 6).map((product) => <ProductCard key={product.id} product={product} locale={locale} t={t} />)}</div>
          </div>
        </section>
      )}

      {/* Websites I built */}
      {websites.length > 0 && (
        <section className="section" id="websites">
          <div className="wrap">
            <SectionHeading title={t("home.websitesTitle")} text={t("home.websitesText")} action={{ href: "/websites", label: t("common.viewAll") }} />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{websites.slice(0, 6).map((site) => <WebsiteCard key={site.id} site={site} locale={locale} t={t} />)}</div>
          </div>
        </section>
      )}

      {/* Services */}
      {services.length > 0 && (
        <section className="section border-t border-line">
          <div className="wrap">
            <SectionHeading title={t("home.servicesTitle")} text={t("home.servicesText")} action={{ href: "/services", label: t("common.viewAll") }} />
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{services.slice(0, 6).map((service) => <ServiceCard key={service.id} service={service} locale={locale} />)}</div>
          </div>
        </section>
      )}

      {/* Skills */}
      {groups.length > 0 && (
        <section className="section border-t border-line">
          <div className="wrap">
            <SectionHeading title={t("home.skillsTitle")} text={t("home.skillsText")} />
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {groups.map(({ group, items }) => (
                <div key={group} className="card p-6">
                  <h3 className="mb-4 font-display text-base font-semibold text-white">{t(`skills.${group}`)}</h3>
                  <ul className="flex flex-wrap gap-2">{items.map((skill) => <li key={skill.id} className="chip">{skill.name}</li>)}</ul>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Designs */}
      {designs.length > 0 && (
        <section className="section border-t border-line" id="designs">
          <div className="wrap">
            <SectionHeading title={t("home.designsTitle")} text={t("home.designsText")} />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{designs.map((design) => <DesignCard key={design.id} design={design} locale={locale} />)}</div>
          </div>
        </section>
      )}

      {/* Numbers (counted from the database) */}
      {numbers.length > 0 && (
        <section className="border-y border-line bg-surface/50 py-12">
          <dl className="wrap grid grid-cols-2 gap-6 text-center lg:grid-cols-4">
            {numbers.map((item) => (
              <div key={item.label}>
                <dt className="order-2 text-sm text-muted">{item.label}</dt>
                <dd className="font-display text-4xl font-bold text-white">{item.value}+</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* Reviews */}
      <section className="section">
        <div className="wrap">
          <SectionHeading title={t("home.reviewsTitle")} text={t("home.reviewsText")} />
          {reviews.length ? (
            <div className="grid gap-5 md:grid-cols-3">
              {reviews.slice(0, 6).map((review) => (
                <figure key={review.id} className="card flex flex-col gap-4 p-6">
                  <Quote size={22} className="text-primary-400" />
                  <blockquote className="flex-1 text-sm leading-7 text-slate-300">{review.body}</blockquote>
                  <figcaption className="flex items-center justify-between gap-3">
                    <span><span className="block font-semibold text-white">{review.name}</span>{review.role && <span className="text-xs text-muted">{review.role}</span>}</span>
                    <Stars value={review.rating} />
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <div className="card flex flex-col items-center gap-4 px-6 py-10 text-center">
              <p className="text-muted">{t("home.reviewsEmpty")}</p>
              <Link href="/dashboard/review" className="btn-ghost btn-sm">{t("dash.writeReview")}</Link>
            </div>
          )}
        </div>
      </section>

      {/* Call to action */}
      <section className="pb-20">
        <div className="wrap">
          <div className="relative overflow-hidden rounded-3xl border border-primary-500/30 bg-gradient-to-br from-primary-600/30 via-surface to-accent/10 px-6 py-14 text-center sm:px-12">
            <h2 className="h-section text-white">{t("home.ctaTitle")}</h2>
            <p className="lead mx-auto mt-3 max-w-xl">{t("home.ctaText")}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/contact" className="btn-primary">{t("home.ctaStart")} <ArrowRight size={16} className="rtl:-scale-x-100" /></Link>
              {settings.contact.email && <a href={`mailto:${settings.contact.email}`} className="btn-ghost">{settings.contact.email}</a>}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
