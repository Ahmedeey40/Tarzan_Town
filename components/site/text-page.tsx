import { PageHeader } from "@/components/site/ui";
import { getPage } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";
import { Markdown } from "@/lib/markdown";
import { formatDate } from "@/lib/format";

/** A page whose text the admin writes (Admin → Pages). */
export default async function TextPage({ slug, fallbackTitle }: { slug: string; fallbackTitle: string }) {
  const { locale, t } = getT();
  const page = await getPage(slug);
  const body = pick(page?.body, locale);
  const own = Boolean(page?.body && (page.body as Record<string, string>)[locale]?.trim());
  return (
    <>
      <PageHeader title={pick(page?.title, locale) || t(fallbackTitle)} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap">
          {!own && body && locale !== "en" && <p className="notice-info mb-6 max-w-3xl">{t("common.englishOnly")}</p>}
          {body ? <Markdown text={body} /> : <p className="text-muted">{t("common.empty")}</p>}
          {page?.updated_at && <p className="mt-10 text-xs text-muted">{t("common.updated")}: {formatDate(page.updated_at, locale)}</p>}
        </div>
      </section>
    </>
  );
}
