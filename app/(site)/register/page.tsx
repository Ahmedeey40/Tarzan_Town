import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/forms/auth-forms";
import AuthShell from "@/components/site/auth-shell";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";

export function generateMetadata(): Metadata {
  return { title: getT().t("nav.signup") };
}

export default async function RegisterPage() {
  const { t } = getT();
  const { user } = await getViewer();
  if (user) redirect("/dashboard");
  return (
    <AuthShell title={t("auth.signupTitle")} text={t("auth.signupText")} footer={<>{t("auth.haveAccount")} <Link href="/login" className="text-primary-300 hover:text-primary-400">{t("nav.login")}</Link></>}>
      <RegisterForm labels={{ fullName: t("form.fullName"), email: t("form.email"), password: t("form.password"), passwordHint: t("form.passwordHint"), submit: t("nav.signup"), loading: t("common.loading"), error: t("common.error"), checkEmail: t("auth.checkEmail"), agree: t("auth.agree") }} />
    </AuthShell>
  );
}
