import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, ShieldAlert } from "lucide-react";
import AdminNav, { AdminMobileMenu, type NavGroup } from "@/components/admin/admin-nav";
import Avatar from "@/components/site/avatar";
import LanguageSwitcher from "@/components/site/language-switcher";
import { adminDb } from "@/lib/admin/guard";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";

export const metadata = { title: "Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { locale, t } = getT();
  const { user, profile } = await getViewer();
  if (!user) redirect("/login?next=/admin");
  const admin = await adminDb();
  if (!admin) {
    return (
      <main id="main" className="grid min-h-screen place-items-center p-6">
        <div className="card max-w-md space-y-4 p-8 text-center">
          <ShieldAlert className="mx-auto text-rose-300" size={36} />
          <p className="text-slate-200">{t("admin.notAllowed")}</p>
          <Link href="/" className="btn-ghost">{t("nav.home")}</Link>
        </div>
      </main>
    );
  }
  const groups: NavGroup[] = [
    { title: "", items: [{ href: "/admin", label: t("admin.overview"), icon: "overview" }, { href: "/admin/settings", label: t("admin.settings"), icon: "settings" }] },
    {
      title: t("admin.machine"), accent: true,
      items: [
        { href: "/admin/machine", label: t("m.overview"), icon: "machine" },
        { href: "/admin/machine/controls", label: t("m.controls"), icon: "controls" },
        { href: "/admin/machine/strategies", label: t("m.strategies"), icon: "strategies" },
        { href: "/admin/machine/backtests", label: t("m.backtests"), icon: "backtests" },
        { href: "/admin/machine/news", label: t("m.news"), icon: "news" },
        { href: "/admin/machine/sessions", label: t("m.sessions"), icon: "sessions" },
        { href: "/admin/machine/signals", label: t("m.signals"), icon: "signals" },
        { href: "/admin/machine/subscriptions", label: t("m.subscriptions"), icon: "subscriptions" },
        { href: "/admin/machine/payments", label: t("m.payments"), icon: "payments" },
        { href: "/admin/plans", label: t("m.plans"), icon: "plans" },
        { href: "/admin/payment-methods", label: t("m.methods"), icon: "payment-methods" },
        { href: "/admin/machine/telegram", label: t("m.telegram"), icon: "telegram" },
        { href: "/admin/data-sources", label: t("m.sources"), icon: "data-sources" },
        { href: "/admin/machine/system", label: t("m.system"), icon: "system" },
      ],
    },
    { title: t("admin.content"), items: ["products", "websites", "services", "skills", "designs", "takes", "videos", "faqs", "pages"].map((key) => ({ href: `/admin/${key}`, label: t(`admin.${key}`), icon: key })) },
    { title: t("admin.people"), items: ["messages", "testimonials", "posts", "comments", "users"].map((key) => ({ href: `/admin/${key}`, label: t(`admin.${key}`), icon: key })) },
  ];
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="hidden border-e border-line bg-surface/80 lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-y-auto">
        <div className="px-5 py-6">
          <Link href="/admin" className="font-display text-lg font-bold text-white">Tarzan Town <span className="text-primary-300">{t("admin.title")}</span></Link>
        </div>
        <AdminNav groups={groups} />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-ink/85 px-5 py-3 backdrop-blur sm:px-8">
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <AdminMobileMenu groups={groups} label={t("m.menu")} closeLabel={t("common.close")} />
            <Avatar name={profile?.full_name || user.email || ""} url={profile?.avatar_url} size={32} />
            <span className="hidden text-muted sm:inline">{t("admin.signedInAs")}</span>
            <span className="hidden truncate font-medium text-white sm:inline">{profile?.full_name || user.email}</span>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher locale={locale} label={t("nav.menu")} />
            <Link href="/" target="_blank" className="btn-ghost btn-sm" aria-label={t("admin.viewSite")}><ExternalLink size={14} /> <span className="hidden sm:inline">{t("admin.viewSite")}</span></Link>
          </div>
        </header>
        <main id="main" className="px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
