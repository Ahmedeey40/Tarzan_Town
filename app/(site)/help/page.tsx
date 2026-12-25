import type { Metadata } from "next";
import Link from "next/link";
import FaqSearch from "@/components/site/faq-search";
import { PageHeader } from "@/components/site/ui";
import { getPage, listFaqs } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("help");
  return { title: pick(page?.title, locale) || t("nav.help"), description: pick(page?.intro, locale) };
}

export default async function HelpPage() {
  const { locale, t } = getT();
  const [page, faqs] = await Promise.all([getPage("help"), listFaqs()]);
  const categories = ["general", "account", "services", "technical"].filter((c) => faqs.some((f) => f.category === c));
  return (
    <>
      <PageHeader eyebrow={t("nav.help")} title={pick(page?.title, locale) || t("nav.help")} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap max-w-4xl">
          <FaqSearch
            faqs={faqs.map((faq) => ({ id: faq.id, category: faq.category, question: pick(faq.question, locale), answer: pick(faq.answer, locale) }))}
            categories={categories.map((c) => ({ id: c, label: t(`faq.${c}`) }))}
            labels={{ search: t("help.searchPlaceholder"), all: t("admin.all"), none: t("help.noResults") }}
          />
          <p className="mt-10 text-sm text-muted">{t("help.stillNeed")} <Link href="/contact" className="text-primary-300 underline">{t("nav.contact")}</Link></p>
        </div>
      </section>
    </>
  );
}
