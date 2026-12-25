"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, X } from "lucide-react";

export default function MobileMenu({ links, label, closeLabel, children }: { links: { href: string; label: string }[]; label: string; closeLabel: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);
  return (
    <div className="xl:hidden">
      <button type="button" className="btn-ghost h-10 w-10 p-0" aria-expanded={open} aria-label={open ? closeLabel : label} onClick={() => setOpen(!open)}>
        {open ? <X size={18} /> : <Menu size={18} />}
      </button>
      {/* Rendered in <body>: the header's blur would otherwise trap this fixed panel inside the 68px header. */}
      {open && createPortal(
        <div className="fixed inset-x-0 bottom-0 top-[68px] z-40 overflow-y-auto border-t border-line bg-ink/95 backdrop-blur-xl">
          <nav className="wrap flex flex-col gap-1 py-6">
            {links.map((link) => (
              <Link key={link.href} href={link.href} className={`rounded-xl px-4 py-3 text-base font-medium ${path === link.href ? "bg-primary-500/15 text-white" : "text-slate-300 hover:bg-white/5"}`}>
                {link.label}
              </Link>
            ))}
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-5">{children}</div>
          </nav>
        </div>,
        document.body,
      )}
    </div>
  );
}
