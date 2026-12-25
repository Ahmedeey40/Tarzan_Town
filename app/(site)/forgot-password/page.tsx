import type { Metadata } from "next";
import Link from "next/link";
import { ForgotForm } from "@/components/forms/auth-forms";
import AuthShell from "@/components/site/auth-shell";
import { getT } from "@/lib/locale";

export function generateMetadata(): Metadata {
  return { title: getT().t("auth.forgotTitle"), robots: { index: false } };
}

export default function ForgotPage() {
  const { t } = getT();
  return (
    <AuthShell title={t("auth.forgotTitle")} text={t("auth.forgotText")} footer={<Link href="/login" className="text-primary-300 hover:text-primary-400">{t("nav.login")}</Link>}>
      <ForgotForm labels={{ email: t("form.email"), submit: t("auth.sendLink"), loading: t("common.loading"), sent: t("auth.forgotSent") }} />
    </AuthShell>
  );
}
