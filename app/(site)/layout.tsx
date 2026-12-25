import type { ReactNode } from "react";
import SiteFooter from "@/components/site/footer";
import SiteHeader from "@/components/site/header";
import { supabaseConfigured } from "@/lib/supabase/env";
import { getT } from "@/lib/locale";

export default function SiteLayout({ children }: { children: ReactNode }) {
  const { t } = getT();
  return (
    <>
      <SiteHeader />
      {!supabaseConfigured && <p className="notice-info wrap mt-4 text-center">{t("common.notConfigured")}</p>}
      <main id="main">{children}</main>
      <SiteFooter />
    </>
  );
}
