import Link from "next/link";
import { LayoutDashboard, ShieldCheck } from "lucide-react";
import { getSettings, getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";
import Avatar from "./avatar";
import LanguageSwitcher from "./language-switcher";
import MobileMenu from "./mobile-menu";
import NavLinks from "./nav-links";

export default async function SiteHeader() {
  const { locale, t } = getT();
  const [settings, viewer] = await Promise.all([getSettings(), getViewer()]);
  const home = { href: "/", label: t("nav.home") };
  const main = [
    { href: "/products", label: t("nav.products") },
    { href: "/websites", label: t("nav.websites") },
    { href: "/services", label: t("nav.services") },
    { href: "/takes", label: t("nav.takes") },
    { href: "/community", label: t("nav.community") },
    { href: "/contact", label: t("nav.contact") },
  ];
  const all = [
    home,
    ...main.slice(0, 5),
    { href: "/library", label: t("nav.library") },
    { href: "/about", label: t("nav.about") },
    { href: "/learn", label: t("nav.learn") },
    { href: "/help", label: t("nav.help") },
    main[5],
  ];
  const first = settings.site.brand_first || settings.site.name || "";
  const second = settings.site.brand_first ? settings.site.brand_second || "" : "";
  const name = viewer.profile?.full_name || viewer.user?.email || "";
  const account = viewer.user ? (
    <>
      {viewer.profile?.role === "admin" && (
        <Link href="/admin" className="btn-ghost h-10 px-3" title={t("nav.admin")}><ShieldCheck size={16} /> <span className="sr-only">{t("nav.admin")}</span></Link>
      )}
      <Link href="/dashboard" className="btn-ghost h-10 gap-2 px-2.5 pe-3" title={t("nav.dashboard")}>
        <Avatar name={name} url={viewer.profile?.avatar_url} size={26} />
        <span className="max-w-[7rem] truncate">{name.split(" ")[0] || t("nav.dashboard")}</span>
        <LayoutDashboard size={15} className="text-muted" />
      </Link>
    </>
  ) : (
    <>
      <Link href="/login" className="btn-ghost h-10 px-4">{t("nav.login")}</Link>
      <Link href="/register" className="btn-primary h-10 px-4">{t("nav.signup")}</Link>
    </>
  );

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-ink/80 backdrop-blur-xl">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-primary-500 focus:px-4 focus:py-2">{t("skip")}</a>
      <div className="wrap flex h-[68px] items-center justify-between gap-4">
        <Link href="/" className="shrink-0 font-display text-lg font-bold tracking-tight text-white" aria-label={settings.site.name || first || t("nav.home")}>
          {first} <span className="gradient-text">{second}</span>
        </Link>
        <NavLinks links={main} />
        <div className="hidden shrink-0 items-center gap-2 xl:flex">
          <LanguageSwitcher locale={locale} label={t("lang.label")} />
          {account}
        </div>
        <MobileMenu links={all} label={t("nav.menu")} closeLabel={t("common.close")}>
          <LanguageSwitcher locale={locale} label={t("lang.label")} />
          {account}
        </MobileMenu>
      </div>
    </header>
  );
}
