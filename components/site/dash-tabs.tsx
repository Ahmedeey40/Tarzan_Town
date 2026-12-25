"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function DashTabs({ tabs }: { tabs: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Dashboard">
      {tabs.map((tab) => {
        const active = tab.href === "/dashboard" ? path === tab.href : path.startsWith(tab.href);
        return (
          <Link key={tab.href} href={tab.href} aria-current={active ? "page" : undefined} className={`shrink-0 rounded-xl border px-4 py-2 text-sm font-medium ${active ? "border-primary-500/50 bg-primary-500/15 text-white" : "border-line text-slate-400 hover:text-white"}`}>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
