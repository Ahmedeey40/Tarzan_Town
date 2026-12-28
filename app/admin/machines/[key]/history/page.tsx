import { notFound } from "next/navigation";
import NewsAssessments from "@/components/admin/news-assessments";
import { getT } from "@/lib/locale";
import { machineWords } from "@/lib/machine/machines-words";

export const dynamic = "force-dynamic";

/** Machine 3 history: every PRE-NEWS and POST-NEWS record, including NO TRADE and its reasons. */
export default function NewsHistory({ params }: { params: { key: string } }) {
  if (params.key !== "news") notFound();
  const { locale } = getT();
  return <NewsAssessments locale={locale} title={machineWords(locale).history} />;
}
