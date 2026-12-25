"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Languages } from "lucide-react";
import { setLocale } from "@/app/actions/locale";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/lib/i18n";

export default function LanguageSwitcher({ locale, label }: { locale: Locale; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">{label}</span>
      <Languages size={16} className="pointer-events-none absolute start-3 text-muted" aria-hidden="true" />
      <select
        value={locale}
        disabled={pending}
        onChange={(event) => start(async () => { await setLocale(event.target.value); router.refresh(); })}
        className="h-10 cursor-pointer appearance-none rounded-xl border border-line bg-white/[0.03] pe-3 ps-9 text-sm font-medium text-slate-200 hover:border-primary-500/50 focus:outline-none focus:ring-2 focus:ring-primary-500/40"
      >
        {LOCALES.map((code) => (
          <option key={code} value={code} className="bg-surface">{LOCALE_NAMES[code]}</option>
        ))}
      </select>
    </label>
  );
}
