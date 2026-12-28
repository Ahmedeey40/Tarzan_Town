import { notFound } from "next/navigation";
import NewsAssessments from "@/components/admin/news-assessments";
import { getT } from "@/lib/locale";
import { machineWords } from "@/lib/machine/machines-words";

export const dynamic = "force-dynamic";

/** Machine 3 forward test: post-news records with the measured reaction (admin only). */
export default function NewsForward({ params }: { params: { key: string } }) {
  if (params.key !== "news") notFound();
  const { locale } = getT();
  return <NewsAssessments locale={locale} phase="post" title={machineWords(locale).forward} />;
}
