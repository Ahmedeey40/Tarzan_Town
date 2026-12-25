import type { Text } from "../i18n";

/** The groups of the Site settings page. Saved as one row each in the settings table. */
export type Kind = "text" | "email" | "number" | "url" | "i18n" | "i18n-long" | "image" | "badges" | "icon";
export type SettingSpec = { name: string; label: Text; type: Kind | "list"; max?: number; limit?: number; item?: SettingSpec[]; empty?: Record<string, unknown> };
export type SettingSection = { key: string; title: string; note?: string; fields: SettingSpec[] };

const L = (en: string, so: string, ar: string): Text => ({ en, so, ar });

export const SECTIONS = (title: (key: string) => string): SettingSection[] => [
  { key: "site", title: title("admin.secSite"), note: title("admin.statsNote"), fields: [
    { name: "name", label: L("Site name", "Magaca website-ka", "اسم الموقع"), type: "text", max: 60 },
    { name: "brand_first", label: L("Logo – first word", "Logo – erayga koowaad", "الشعار – الكلمة الأولى"), type: "text", max: 30 },
    { name: "brand_second", label: L("Logo – second word (coloured)", "Logo – erayga labaad (midab leh)", "الشعار – الكلمة الثانية (ملونة)"), type: "text", max: 30 },
    { name: "tagline", label: L("Short line about you (footer)", "Sadar gaaban oo adiga kugu saabsan (footer)", "سطر قصير عنك (التذييل)"), type: "i18n", max: 300 },
    { name: "start_year", label: L("Year you started", "Sannadkii aad bilowday", "سنة البداية"), type: "number" },
    { name: "clients", label: L("Number of clients", "Tirada macaamiisha", "عدد العملاء"), type: "number" },
    { name: "adsense_client", label: L("Google AdSense id (optional)", "Google AdSense id (ikhtiyaari)", "معرّف AdSense (اختياري)"), type: "text", max: 40 },
  ] },
  { key: "hero", title: title("admin.secHero"), fields: [
    { name: "eyebrow", label: L("Small line above the title", "Sadarka yar ee cinwaanka ka sarreeya", "السطر الصغير فوق العنوان"), type: "i18n", max: 60 },
    { name: "title_start", label: L("Title – start", "Cinwaanka – bilow", "العنوان – البداية"), type: "i18n", max: 60 },
    { name: "title_highlight", label: L("Title – coloured part", "Cinwaanka – qaybta midabka leh", "العنوان – الجزء الملوّن"), type: "i18n", max: 60 },
    { name: "title_end", label: L("Title – end", "Cinwaanka – dhammaad", "العنوان – النهاية"), type: "i18n", max: 80 },
    { name: "subtitle", label: L("Text under the title", "Qoraalka cinwaanka hoostiisa", "النص تحت العنوان"), type: "i18n-long", max: 400 },
    { name: "image_url", label: L("Photo", "Sawirka", "الصورة"), type: "image" },
    { name: "badges", label: L("Small labels on the photo (up to 3, comma separated)", "Calaamado yaryar (ilaa 3, comma)", "شارات صغيرة (حتى 3، مفصولة بفواصل)"), type: "badges" },
  ] },
  { key: "about", title: title("admin.secAbout"), fields: [
    { name: "name", label: L("Name", "Magaca", "الاسم"), type: "text", max: 60 },
    { name: "role", label: L("Role", "Shaqada", "الدور"), type: "i18n", max: 80 },
    { name: "bio", label: L("About text", "Qoraalka ku saabsan", "النبذة"), type: "i18n-long", max: 1500 },
    { name: "image_url", label: L("Photo", "Sawirka", "الصورة"), type: "image" },
    { name: "verified_note", label: L("Official profile note", "Qoraalka bogga rasmiga ah", "ملاحظة الملف الرسمي"), type: "i18n", max: 300 },
    { name: "highlights", label: L("Highlights", "Qodobada muhiimka ah", "أبرز النقاط"), type: "list", limit: 6, empty: { icon: "zap", title: {}, text: {} }, item: [
      { name: "icon", label: L("Icon", "Calaamad", "الأيقونة"), type: "icon" },
      { name: "title", label: L("Title", "Cinwaanka", "العنوان"), type: "i18n", max: 60 },
      { name: "text", label: L("Text", "Qoraalka", "النص"), type: "i18n", max: 200 },
    ] },
  ] },
  { key: "contact", title: title("admin.secContact"), note: title("admin.contactNote"), fields: [
    { name: "email", label: L("Email", "Email", "البريد الإلكتروني"), type: "email", max: 160 },
    { name: "phone", label: L("Phone (with country code)", "Telefoon (koodhka dalka ku dar)", "الهاتف (مع رمز الدولة)"), type: "text", max: 30 },
    { name: "whatsapp", label: L("WhatsApp number (optional)", "Lambarka WhatsApp (ikhtiyaari)", "رقم واتساب (اختياري)"), type: "text", max: 30 },
    { name: "telegram", label: L("Telegram link", "Link-ga Telegram", "رابط تيليجرام"), type: "url" },
    { name: "location", label: L("Location", "Goobta", "الموقع"), type: "i18n", max: 80 },
    { name: "response_time", label: L("Reply time note", "Qoraalka waqtiga jawaabta", "ملاحظة وقت الرد"), type: "i18n", max: 160 },
  ] },
  { key: "socials", title: title("admin.secSocials"), fields: [
    { name: "links", label: L("Links", "Links", "الروابط"), type: "list", limit: 10, empty: { label: "", url: "" }, item: [
      { name: "label", label: L("Name (Facebook, X, TikTok, Instagram, YouTube, LinkedIn, GitHub, Telegram)", "Magaca (Facebook, X, TikTok…)", "الاسم (Facebook وX وTikTok…)"), type: "text", max: 30 },
      { name: "url", label: L("Link", "Link", "الرابط"), type: "url" },
    ] },
  ] },
  { key: "seo", title: title("admin.secSeo"), fields: [
    { name: "title", label: L("Browser tab title", "Cinwaanka tab-ka browser-ka", "عنوان علامة التبويب"), type: "i18n", max: 80 },
    { name: "description", label: L("Description for Google", "Sharaxaadda Google", "الوصف لمحركات البحث"), type: "i18n", max: 200 },
  ] },
  { key: "build_types", title: title("admin.secBuild"), fields: [
    { name: "items", label: L("Items", "Qodobada", "العناصر"), type: "list", limit: 12, empty: { icon: "code", label: {} }, item: [
      { name: "icon", label: L("Icon", "Calaamad", "الأيقونة"), type: "icon" },
      { name: "label", label: L("Label", "Magaca", "الاسم"), type: "i18n", max: 40 },
    ] },
  ] },
];

