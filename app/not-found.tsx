import Link from "next/link";
import { getT } from "@/lib/locale";

export default function NotFound() {
  const { t } = getT();
  return (
    <main id="main" className="grid min-h-[70vh] place-items-center px-6 text-center">
      <div className="space-y-5">
        <p className="font-display text-7xl font-bold gradient-text">404</p>
        <h1 className="font-display text-2xl font-bold text-white">{t("notFound.title")}</h1>
        <p className="text-muted">{t("notFound.text")}</p>
        <Link href="/" className="btn-primary">{t("nav.home")}</Link>
      </div>
    </main>
  );
}
