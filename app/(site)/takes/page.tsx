import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import TakeGallery from "@/components/site/take-gallery";
import { Empty, PageHeader } from "@/components/site/ui";
import { getPage, listTakes } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("takes");
  return { title: pick(page?.title, locale) || t("nav.takes"), description: pick(page?.intro, locale) };
}

export default async function TakesPage() {
  const { locale, t } = getT();
  const [page, takes] = await Promise.all([getPage("takes"), listTakes()]);
  return (
    <>
      <PageHeader eyebrow={t("nav.takes")} title={pick(page?.title, locale) || t("nav.takes")} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap space-y-8">
          <div className="flex justify-end"><Link href="/dashboard/takes" className="btn-ghost"><Plus size={16} /> {t("dash.sendTake")}</Link></div>
          {takes.length ? (
            <TakeGallery
              takes={takes.map((take) => ({ id: take.id, title: take.title, prompt: take.prompt, image_url: take.image_url, author: take.author?.full_name ?? null }))}
              labels={{ copyPrompt: t("takes.copyPrompt"), copied: t("common.copied"), copyLink: t("common.copyLink"), share: t("common.share"), close: t("common.close"), open: t("takes.open"), by: t("takes.by") }}
            />
          ) : (
            <Empty text={t("common.empty")} />
          )}
        </div>
      </section>
    </>
  );
}
