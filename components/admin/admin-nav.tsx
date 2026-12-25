"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity, BadgeCheck, Bot, Box, BrainCircuit, CalendarClock, Clapperboard, Clock, CreditCard, Database, FileText, FlaskConical,
  Gauge, Globe2, HelpCircle, Images, Inbox, LayoutGrid, Menu, MessageSquare, MessagesSquare, Newspaper, Palette, ReceiptText,
  Settings, SlidersHorizontal, Star, Tags, Users, Wallet, Wrench, X, Zap, type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  overview: Gauge, settings: Settings, products: Box, websites: Globe2, services: Wrench, skills: BadgeCheck, designs: Palette,
  takes: Images, videos: Clapperboard, faqs: HelpCircle, pages: FileText, messages: Inbox, testimonials: Star,
  posts: MessagesSquare, comments: MessageSquare, users: Users,
  machine: Activity, controls: SlidersHorizontal, strategies: BrainCircuit, backtests: FlaskConical, news: Newspaper, "news-events": CalendarClock,
  sessions: Clock, signals: Zap, subscriptions: ReceiptText, payments: Wallet, plans: Tags, "payment-methods": CreditCard,
  telegram: Bot, "data-sources": Database, system: Activity,
};

export type NavGroup = { title: string; accent?: boolean; items: { href: string; label: string; icon: string }[] };

function isActive(path: string, href: string, all: string[]) {
  if (path === href) return true;
  if (!path.startsWith(`${href}/`)) return false;
  // The longest matching link wins (so /admin/machine does not light up on /admin/machine/news).
  return !all.some((other) => other !== href && other.startsWith(`${href}/`) && (path === other || path.startsWith(`${other}/`)));
}

function Links({ groups, onPick }: { groups: NavGroup[]; onPick?: () => void }) {
  const path = usePathname();
  const all = groups.flatMap((group) => group.items.map((item) => item.href));
  return (
    <div className="space-y-6">
      {groups.map((group, index) => (
        <div key={index} className="space-y-1">
          {group.title && <p className={`px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.16em] ${group.accent ? "text-amber-300" : "text-slate-500"}`}>{group.title}</p>}
          {group.items.map((item) => {
            const Icon = ICONS[item.icon] ?? LayoutGrid;
            const active = item.href === "/admin" ? path === "/admin" : isActive(path, item.href, all);
            return (
              <Link key={item.href} href={item.href} onClick={onPick} aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition lg:py-2 ${active ? (group.accent ? "bg-amber-400/15 text-white" : "bg-primary-500/15 text-white") : "text-slate-400 hover:bg-white/[0.04] hover:text-white"}`}>
                <Icon size={17} className={active ? (group.accent ? "text-amber-300" : "text-primary-300") : ""} /> {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The sidebar on large screens. */
export default function AdminNav({ groups }: { groups: NavGroup[] }) {
  return <nav aria-label="Admin" className="px-3 pb-8"><Links groups={groups} /></nav>;
}

/** On phones and tablets: a button that opens the whole menu. */
export function AdminMobileMenu({ groups, label, closeLabel }: { groups: NavGroup[]; label: string; closeLabel: string }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);
  const current = groups.flatMap((group) => group.items).filter((item) => path === item.href || path.startsWith(`${item.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-expanded={open} className="btn-ghost h-10 gap-2 px-3 lg:hidden">
        <Menu size={18} /> <span className="max-w-[9rem] truncate text-sm">{current?.label ?? label}</span>
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={label}>
          <button type="button" className="absolute inset-0 bg-black/60" aria-label={closeLabel} onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 start-0 flex w-[86%] max-w-xs flex-col border-e border-line bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="font-display font-bold text-white">{label}</span>
              <button type="button" onClick={() => setOpen(false)} className="btn-ghost h-9 w-9 p-0" aria-label={closeLabel}><X size={18} /></button>
            </div>
            <nav aria-label="Admin" className="flex-1 overflow-y-auto px-3 py-4"><Links groups={groups} onPick={() => setOpen(false)} /></nav>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
