import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms/auth-forms";
import { safeNext } from "@/lib/safe-next";
import AuthShell from "@/components/site/auth-shell";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";

export function generateMetadata(): Metadata {
  return { title: getT().t("nav.login"), robots: { index: false } };
}

export default async function LoginPage({ searchParams }: { searchParams: { next?: string } }) {
  const { t } = getT();
  const { user } = await getViewer();
  if (user) redirect(safeNext(searchParams.next));
  return (
    <AuthShell title={t("auth.loginTitle")} text={t("auth.loginText")} footer={<>{t("auth.noAccount")} <Link href={searchParams.next ? `/register?next=${encodeURIComponent(safeNext(searchParams.next))}` : "/register"} className="text-primary-300 hover:text-primary-400">{t("nav.signup")}</Link></>}>
      <LoginForm next={searchParams.next} labels={{ email: t("form.email"), password: t("form.password"), forgot: t("auth.forgot"), submit: t("nav.login"), loading: t("common.loading"), badLogin: t("auth.badLogin") }} />
    </AuthShell>
  );
}
