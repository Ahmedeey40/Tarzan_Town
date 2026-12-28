"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** The pages of one machine, each with its own layout. */
export default function MachineTabs({ base, tabs }: { base: string; tabs: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Machine" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {tabs.map((tab) => {
        const href = tab.href ? `${base}/${tab.href}` : base;
        const active = tab.href ? path.startsWith(href) : path === base;
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition ${active ? "bg-amber-400/15 text-white ring-1 ring-amber-400/40" : "text-slate-400 hover:bg-white/[0.04] hover:text-white"}`}>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
