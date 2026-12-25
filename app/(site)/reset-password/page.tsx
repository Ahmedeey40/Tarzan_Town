import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResetForm } from "@/components/forms/auth-forms";
import AuthShell from "@/components/site/auth-shell";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";

export function generateMetadata(): Metadata {
  return { title: getT().t("auth.resetTitle"), robots: { index: false } };
}

export default async function ResetPage() {
  const { t } = getT();
  const { user } = await getViewer();
  if (!user) redirect("/forgot-password");
  return (
    <AuthShell title={t("auth.resetTitle")} text={user.email ?? ""}>
      <ResetForm labels={{ password: t("form.newPassword"), passwordHint: t("form.passwordHint"), submit: t("common.save"), error: t("common.error"), done: t("auth.resetDone") }} />
    </AuthShell>
  );
}
