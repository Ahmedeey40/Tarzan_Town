import type { Metadata } from "next";
import VideoGrid from "@/components/site/video-grid";
import { Empty, PageHeader } from "@/components/site/ui";
import { getPage, listVideos } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("library");
  return { title: pick(page?.title, locale) || t("nav.library"), description: pick(page?.intro, locale) };
}

export default async function LibraryPage() {
  const { locale, t } = getT();
  const [page, videos] = await Promise.all([getPage("library"), listVideos()]);
  return (
    <>
      <PageHeader eyebrow={t("nav.library")} title={pick(page?.title, locale) || t("nav.library")} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap">
          {videos.length ? <VideoGrid videos={videos.map((video) => ({ id: video.id, youtube_id: video.youtube_id, kind: video.kind, title: pick(video.title, locale) }))} /> : <Empty text={t("common.empty")} />}
        </div>
      </section>
    </>
  );
}
