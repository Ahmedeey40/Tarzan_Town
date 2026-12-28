import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import Avatar from "@/components/site/avatar";
import DashTabs from "@/components/site/dash-tabs";
import { TimezoneSync } from "@/components/machine/live-bits";
import { getViewer } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { getT } from "@/lib/locale";

export const metadata = { robots: { index: false } };

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { locale, t } = getT();
  const { user, profile } = await getViewer();
  if (!user) redirect("/login?next=/dashboard");
  const name = profile?.full_name || user.email || "";
  return (
    <section className="section">
      <div className="wrap space-y-8">
        <TimezoneSync saved={(profile as { timezone?: string | null } | null)?.timezone ?? null} />
        <div className="card flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={name} url={profile?.avatar_url} size={56} />
            <div>
              <p className="text-sm text-muted">{t("dash.hello")}</p>
              <h1 className="font-display text-2xl font-bold text-white">{name}</h1>
              {profile?.created_at && <p className="text-xs text-muted">{t("dash.memberSince")} {formatDate(profile.created_at, locale)}</p>}
            </div>
          </div>
          <form action="/auth/logout" method="post"><button className="btn-ghost"><LogOut size={16} /> {t("nav.logout")}</button></form>
        </div>
        <DashTabs tabs={[
          { href: "/dashboard", label: t("dash.overview") },
          { href: "/dashboard/machine", label: t("md.tab") },
          { href: "/dashboard/profile", label: t("dash.profile") },
          { href: "/dashboard/posts", label: t("dash.myPosts") },
          { href: "/dashboard/takes", label: t("dash.myTakes") },
          { href: "/dashboard/review", label: t("dash.myReview") },
          ...(profile?.role === "admin" ? [{ href: "/admin", label: t("nav.admin") }] : []),
        ]} />
        {children}
      </div>
    </section>
  );
}
