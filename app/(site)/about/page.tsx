import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, Mail, MessageCircle, Phone, Send } from "lucide-react";
import { getSettings, listSkills } from "@/lib/data";
import { waDigits } from "@/lib/format";
import { pick } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const settings = await getSettings();
  return { title: t("nav.about"), description: pick(settings.about.bio, locale) };
}

export default async function AboutPage() {
  const { locale, t } = getT();
  const [settings, skills] = await Promise.all([getSettings(), listSkills()]);
  const about = settings.about;
  const contact = settings.contact;
  return (
    <section className="section">
      <div className="wrap space-y-16">
        <div className="grid items-center gap-10 lg:grid-cols-[320px_1fr]">
          {about.image_url && <img src={about.image_url} alt={about.name || ""} className="card aspect-square w-full max-w-xs rounded-3xl object-cover" />}
          <div className="space-y-5">
            <p className="eyebrow">{t("nav.about")}</p>
            <h1 className="h-display flex flex-wrap items-center gap-3 text-white">{about.name} <span className="chip border-emerald-500/40 font-sans tracking-normal text-emerald-300"><BadgeCheck size={14} /> {t("contact.verified")}</span></h1>
            {pick(about.role, locale) && <p className="text-lg font-medium text-primary-300">{pick(about.role, locale)}</p>}
            <p className="lead">{pick(about.bio, locale)}</p>
            <div className="flex flex-wrap gap-3">
              {contact.telegram && <a href={contact.telegram} target="_blank" rel="noopener noreferrer" className="btn-primary"><Send size={16} /> Telegram</a>}
              <Link href="/contact" className="btn-ghost">{t("home.contactMe")}</Link>
            </div>
            {pick(about.verified_note, locale) && <p className="notice-info">{pick(about.verified_note, locale)}</p>}
          </div>
        </div>

        {(about.highlights ?? []).length > 0 && (
          <div className="grid gap-5 md:grid-cols-3">
            {(about.highlights ?? []).map((item, i) => (
              <div key={i} className="card p-6">
                <Icon name={item.icon} size={22} className="text-accent" />
                <h2 className="mt-4 font-display text-lg font-semibold text-white">{pick(item.title, locale)}</h2>
                <p className="mt-2 text-sm leading-6 text-muted">{pick(item.text, locale)}</p>
              </div>
            ))}
          </div>
        )}

        {skills.length > 0 && (
          <div>
            <h2 className="h-section mb-6 text-white">{t("home.skillsTitle")}</h2>
            <ul className="flex flex-wrap gap-2">{skills.map((skill) => <li key={skill.id} className="chip px-4 py-2 text-sm">{skill.name}</li>)}</ul>
          </div>
        )}

        <div className="card grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
          {contact.email && <a href={`mailto:${contact.email}`} className="flex items-center gap-3 text-sm text-slate-300 hover:text-white"><Mail size={18} className="text-primary-300" /> <span dir="ltr">{contact.email}</span></a>}
          {contact.telegram && <a href={contact.telegram} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 text-sm text-slate-300 hover:text-white"><Send size={18} className="text-primary-300" /> <span dir="ltr">{contact.telegram.replace(/^https?:\/\/t\.me\//, "@")}</span></a>}
          {contact.phone && <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="flex items-center gap-3 text-sm text-slate-300 hover:text-white"><Phone size={18} className="text-primary-300" /> <span dir="ltr">{contact.phone}</span></a>}
          {waDigits(contact.whatsapp) && <a href={`https://wa.me/${waDigits(contact.whatsapp)}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 text-sm text-slate-300 hover:text-white"><MessageCircle size={18} className="text-primary-300" /> <span dir="ltr">+{waDigits(contact.whatsapp)}</span></a>}
        </div>
      </div>
    </section>
  );
}
