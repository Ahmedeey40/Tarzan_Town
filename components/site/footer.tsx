import Link from "next/link";
import { Mail, MapPin, MessageCircle, Phone, Send } from "lucide-react";
import { getSettings } from "@/lib/data";
import { waDigits } from "@/lib/format";
import { pick } from "@/lib/i18n";
import { SocialIcon } from "@/lib/icons";
import { getT } from "@/lib/locale";

export default async function SiteFooter() {
  const { locale, t } = getT();
  const settings = await getSettings();
  const contact = settings.contact;
  const whatsapp = waDigits(contact.whatsapp);
  const socials = settings.socials.links ?? [];
  const groups = [
    { title: t("footer.navigate"), links: [["/", "nav.home"], ["/about", "nav.about"], ["/services", "nav.services"], ["/products", "nav.products"], ["/websites", "nav.websites"]] },
    { title: t("footer.learn"), links: [["/takes", "nav.takes"], ["/library", "nav.library"], ["/community", "nav.community"], ["/learn", "nav.learn"], ["/how-it-works", "nav.howItWorks"], ["/help", "nav.help"]] },
  ];
  return (
    <footer className="mt-10 border-t border-line bg-surface/60">
      <div className="wrap grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-4">
          <p className="font-display text-lg font-bold text-white">{settings.site.brand_first || settings.site.name} {settings.site.brand_first && <span className="gradient-text">{settings.site.brand_second}</span>}</p>
          <p className="text-sm leading-7 text-muted">{pick(settings.site.tagline, locale)}</p>
          {socials.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {socials.map((link) => (
                <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer" aria-label={link.label} className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line text-slate-300 transition hover:border-primary-500/50 hover:text-white">
                  <SocialIcon label={link.label} url={link.url} />
                </a>
              ))}
            </div>
          )}
        </div>
        {groups.map((group) => (
          <div key={group.title}>
            <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white">{group.title}</h3>
            <ul className="space-y-2.5 text-sm">
              {group.links.map(([href, key]) => (
                <li key={href}><Link href={href} className="text-muted transition hover:text-white">{t(key)}</Link></li>
              ))}
            </ul>
          </div>
        ))}
        <div>
          <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white">{t("footer.contact")}</h3>
          <ul className="space-y-3 text-sm text-muted">
            {contact.email && <li><a href={`mailto:${contact.email}`} className="inline-flex items-center gap-2 hover:text-white"><Mail size={15} /> <span dir="ltr">{contact.email}</span></a></li>}
            {contact.phone && <li><a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-2 hover:text-white"><Phone size={15} /> <span dir="ltr">{contact.phone}</span></a></li>}
            {whatsapp && <li><a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 hover:text-white"><MessageCircle size={15} /> <span dir="ltr">+{whatsapp}</span></a></li>}
            {contact.telegram && <li><a href={contact.telegram} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 hover:text-white"><Send size={15} /> <span dir="ltr">{contact.telegram.replace(/^https?:\/\/t\.me\//, "@")}</span></a></li>}
            {pick(contact.location, locale) && <li className="inline-flex items-center gap-2"><MapPin size={15} /> {pick(contact.location, locale)}</li>}
            <li><Link href="/contact" className="text-primary-300 hover:text-primary-400">{t("contact.formTitle")} →</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="wrap flex flex-col gap-3 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} {settings.site.name ? `${settings.site.name}. ` : ""}{t("footer.rights")}</p>
          <p className="flex gap-4"><Link href="/terms" className="hover:text-white">{t("nav.terms")}</Link><Link href="/privacy" className="hover:text-white">{t("nav.privacy")}</Link></p>
        </div>
      </div>
    </footer>
  );
}
