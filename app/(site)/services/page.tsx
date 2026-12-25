import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Empty, PageHeader, ServiceCard } from "@/components/site/ui";
import { getPage, getSettings, listServices } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("services");
  return { title: pick(page?.title, locale) || t("nav.services"), description: pick(page?.intro, locale) };
}

export default async function ServicesPage() {
  const { locale, t } = getT();
  const [page, services, settings] = await Promise.all([getPage("services"), listServices(), getSettings()]);
  const highlights = settings.about.highlights ?? [];
  return (
    <>
      <PageHeader eyebrow={t("nav.services")} title={pick(page?.title, locale) || t("nav.services")} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap space-y-16">
          {services.length ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{services.map((service) => <ServiceCard key={service.id} service={service} locale={locale} />)}</div>
          ) : (
            <Empty text={t("common.empty")} />
          )}
          {highlights.length > 0 && (
            <div className="grid gap-5 md:grid-cols-3">
              {highlights.map((item, i) => (
                <div key={i} className="flex gap-4 rounded-2xl border border-line p-6">
                  <Icon name={item.icon} size={22} className="mt-1 shrink-0 text-accent" />
                  <div><h3 className="font-semibold text-white">{pick(item.title, locale)}</h3><p className="mt-1 text-sm leading-6 text-muted">{pick(item.text, locale)}</p></div>
                </div>
              ))}
            </div>
          )}
          <div className="card flex flex-col items-center gap-4 px-6 py-10 text-center">
            <h2 className="font-display text-2xl font-bold text-white">{t("home.ctaTitle")}</h2>
            <p className="text-muted">{t("home.ctaText")}</p>
            <Link href="/contact" className="btn-primary">{t("home.ctaStart")} <ArrowRight size={16} className="rtl:-scale-x-100" /></Link>
          </div>
        </div>
      </section>
    </>
  );
}
