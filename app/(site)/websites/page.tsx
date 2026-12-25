import type { Metadata } from "next";
import { Empty, PageHeader, WebsiteCard } from "@/components/site/ui";
import { getPage, listWebsites } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("websites");
  return { title: pick(page?.title, locale) || t("nav.websites"), description: pick(page?.intro, locale) };
}

export default async function WebsitesPage() {
  const { locale, t } = getT();
  const [page, websites] = await Promise.all([getPage("websites"), listWebsites()]);
  return (
    <>
      <PageHeader eyebrow={t("nav.websites")} title={pick(page?.title, locale) || t("home.websitesTitle")} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap">
          {websites.length ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{websites.map((site) => <WebsiteCard key={site.id} site={site} locale={locale} t={t} />)}</div>
          ) : (
            <Empty text={t("common.empty")} />
          )}
        </div>
      </section>
    </>
  );
}
