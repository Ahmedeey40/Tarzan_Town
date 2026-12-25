"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  BadgeCheck, Box, Clapperboard, FileText, Gauge, Globe2, HelpCircle, Images, Inbox, LayoutGrid, MessageSquare,
  MessagesSquare, Palette, Settings, Star, Users, Wrench, type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  overview: Gauge, settings: Settings, products: Box, websites: Globe2, services: Wrench, skills: BadgeCheck, designs: Palette,
  takes: Images, videos: Clapperboard, faqs: HelpCircle, pages: FileText, messages: Inbox, testimonials: Star,
  posts: MessagesSquare, comments: MessageSquare, users: Users,
};

type Group = { title: string; items: { href: string; label: string; icon: string }[] };

export default function AdminNav({ groups }: { groups: Group[] }) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    // On phones the menu is one scrolling row: bring the open page into view.
    const active = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (active && nav.current && nav.current.scrollWidth > nav.current.clientWidth) active.scrollIntoView({ block: "nearest", inline: "center" });
  }, [path]);
  return (
    <nav ref={nav} aria-label="Admin" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:block lg:space-y-5 lg:overflow-visible lg:pb-8">
      {groups.map((group, index) => (
        <div key={index} className="flex shrink-0 gap-1 lg:block lg:space-y-1">
          {group.title && <p className="hidden px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:block">{group.title}</p>}
          {group.items.map((item) => {
            const Icon = ICONS[item.icon] ?? LayoutGrid;
            const active = item.href === "/admin" ? path === "/admin" : path === item.href || path.startsWith(`${item.href}/`);
            return (
              <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
                className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${active ? "bg-primary-500/15 text-white" : "text-slate-400 hover:bg-white/[0.04] hover:text-white"}`}>
                <Icon size={17} className={active ? "text-primary-300" : ""} /> {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
