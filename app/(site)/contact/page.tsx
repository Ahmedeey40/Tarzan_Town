import type { Metadata } from "next";
import { Clock, Mail, MapPin, MessageCircle, Phone, Send } from "lucide-react";
import ContactForm from "@/components/forms/contact-form";
import { PageHeader } from "@/components/site/ui";
import { getPage, getSettings, getViewer, listFaqs } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = getT();
  const page = await getPage("contact");
  return { title: pick(page?.title, locale) || t("nav.contact"), description: pick(page?.intro, locale) };
}

export default async function ContactPage() {
  const { locale, t } = getT();
  const [page, settings, faqs, viewer] = await Promise.all([getPage("contact"), getSettings(), listFaqs(), getViewer()]);
  const contact = settings.contact;
  const whatsapp = contact.whatsapp?.replace(/\D/g, "");
  const items = [
    contact.email && { icon: Mail, label: t("form.email"), value: contact.email, href: `mailto:${contact.email}` },
    contact.phone && { icon: Phone, label: t("contact.phone"), value: contact.phone, href: `tel:${contact.phone.replace(/[^\d+]/g, "")}` },
    whatsapp && { icon: MessageCircle, label: t("contact.whatsapp"), value: `+${whatsapp}`, href: `https://wa.me/${whatsapp}` },
    contact.telegram && { icon: Send, label: t("contact.telegram"), value: contact.telegram.replace(/^https?:\/\/t\.me\//, "@"), href: contact.telegram },
    pick(contact.location, locale) && { icon: MapPin, label: t("contact.location"), value: pick(contact.location, locale), href: "" },
  ].filter(Boolean) as { icon: typeof Mail; label: string; value: string; href: string }[];
  const general = faqs.filter((faq) => faq.category === "general" || faq.category === "services").slice(0, 4);

  return (
    <>
      <PageHeader eyebrow={t("nav.contact")} title={pick(page?.title, locale) || t("nav.contact")} text={pick(page?.intro, locale)} />
      <section className="section">
        <div className="wrap grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="card p-6 sm:p-8">
            <h2 className="mb-6 font-display text-2xl font-bold text-white">{t("contact.formTitle")}</h2>
            <ContactForm
              labels={{ name: t("form.name"), email: t("form.email"), subject: t("form.subject"), message: t("form.message"), send: t("common.send"), sending: t("common.sending"), optional: t("form.optional") }}
              defaults={{ name: viewer.profile?.full_name, email: viewer.user?.email }}
            />
          </div>
          <aside className="space-y-4">
            {items.map((item) => {
              const body = (
                <>
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-500/10 text-primary-300"><item.icon size={19} /></span>
                  <span className="min-w-0"><span className="block text-xs uppercase tracking-wider text-muted">{item.label}</span><span className="block truncate font-medium text-white" dir="ltr">{item.value}</span></span>
                </>
              );
              return item.href ? (
                <a key={item.label} href={item.href} target={item.href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" className="card card-hover flex items-center gap-4 p-4">{body}</a>
              ) : (
                <div key={item.label} className="card flex items-center gap-4 p-4">{body}</div>
              );
            })}
            {pick(contact.response_time, locale) && <p className="flex items-center gap-2 px-1 text-sm text-muted"><Clock size={15} /> {pick(contact.response_time, locale)}</p>}
          </aside>
        </div>
        {general.length > 0 && (
          <div className="wrap mt-16">
            <h2 className="h-section mb-6 text-white">{t("contact.faq")}</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {general.map((faq) => (
                <details key={faq.id} className="card group p-5">
                  <summary className="cursor-pointer list-none font-semibold text-white marker:hidden">{pick(faq.question, locale)}</summary>
                  <p className="mt-3 text-sm leading-7 text-muted">{pick(faq.answer, locale)}</p>
                </details>
              ))}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
