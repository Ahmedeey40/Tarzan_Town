import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, ShieldAlert } from "lucide-react";
import AdminNav from "@/components/admin/admin-nav";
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
  const groups = [
    { title: "", items: [{ href: "/admin", label: t("admin.overview"), icon: "overview" }, { href: "/admin/settings", label: t("admin.settings"), icon: "settings" }] },
    { title: t("admin.content"), items: ["products", "websites", "services", "skills", "designs", "takes", "videos", "faqs", "pages"].map((key) => ({ href: `/admin/${key}`, label: t(`admin.${key}`), icon: key })) },
    { title: t("admin.people"), items: ["messages", "testimonials", "posts", "comments", "users"].map((key) => ({ href: `/admin/${key}`, label: t(`admin.${key}`), icon: key })) },
  ];
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="border-b border-line bg-surface/80 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-b-0 lg:border-e">
        <div className="flex items-center justify-between gap-3 px-5 py-4 lg:py-6">
          <Link href="/admin" className="font-display text-lg font-bold text-white">Tarzan Town <span className="text-primary-300">{t("admin.title")}</span></Link>
        </div>
        <AdminNav groups={groups} />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-ink/85 px-5 py-3 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3 text-sm">
            <Avatar name={profile?.full_name || user.email || ""} url={profile?.avatar_url} size={32} />
            <span className="hidden text-muted sm:inline">{t("admin.signedInAs")}</span>
            <span className="font-medium text-white">{profile?.full_name || user.email}</span>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher locale={locale} label={t("nav.menu")} />
            <Link href="/" target="_blank" className="btn-ghost btn-sm"><ExternalLink size={14} /> {t("admin.viewSite")}</Link>
          </div>
        </header>
        <main id="main" className="px-5 py-8 sm:px-8">{children}</main>
      </div>
    </div>
  );
}
