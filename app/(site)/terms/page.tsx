import type { Metadata } from "next";
import TextPage from "@/components/site/text-page";
import { getPage } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("terms");
  return { title: pick(page?.title, locale) || t("nav.terms"), description: pick(page?.intro, locale) };
}

export default function Page() {
  return <TextPage slug="terms" fallbackTitle="nav.terms" />;
}
