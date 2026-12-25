import type { Locale } from "./i18n";

const TAG: Record<Locale, string> = { en: "en-GB", so: "so-SO", ar: "ar" };

/** A date in Somalia time, in the reader's language. */
export function formatDate(date: string | Date, locale: Locale, withTime = false) {
  return new Intl.DateTimeFormat(TAG[locale], {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Africa/Mogadishu",
  }).format(new Date(date));
}

/** A WhatsApp number as wa.me wants it: digits only (the admin may type +, spaces or dashes). */
export const waDigits = (value?: string | null) => (value ?? "").replace(/\D/g, "");
