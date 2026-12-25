import type { Text } from "../i18n";

/** What the admin can manage, table by table. Shared by the server (checks) and the forms. */

export type FieldType =
  | "text" | "textarea" | "i18n" | "i18n-long" | "url" | "image" | "number" | "price"
  | "boolean" | "select" | "tags" | "youtube" | "slug" | "icon" | "datetime";

export type Field = {
  name: string;
  label: Text;
  type: FieldType;
  required?: boolean;
  options?: { value: string; label: Text }[];
  help?: Text;
  max?: number;
  min?: number;
  /** Shown as a column in the list. */
  list?: boolean;
  /** A full https:// address only (no /path on this site). */
  absolute?: boolean;
  /** Used when a number is left empty. */
  fallback?: number;
  /** A switch that starts on for new rows. */
  on?: boolean;
};

export type Resource = {
  key: string;
  table: string;
  label: string; // i18n key
  idField: "id" | "slug";
  order: { column: string; ascending: boolean }[];
  titleField: string;
  imageField?: string;
  /** Filter the list by this field's values (status lists). */
  statusField?: string;
  canCreate: boolean;
  canDelete: boolean;
  /** Buttons in the list that set one field: approve, publish, hide… */
  quick?: { label: string; set: Record<string, string | boolean>; when?: Record<string, string | boolean> }[];
  fields: Field[];
};

const L = (en: string, so: string, ar: string): Text => ({ en, so, ar });

const published: Field = { name: "published", label: L("Published", "La daabacay", "منشور"), type: "boolean", list: true, on: true };
const sort: Field = { name: "sort", label: L("Order (small first)", "Kala horreyn (yar ayaa hore)", "الترتيب (الأصغر أولاً)"), type: "number", min: 0, max: 9999, fallback: 0 };
const featured: Field = { name: "featured", label: L("Show on the homepage", "Ku muuji bogga hore", "اعرضه في الرئيسية"), type: "boolean", list: true };

export const RESOURCES: Resource[] = [
  {
    key: "products", table: "products", label: "admin.products", idField: "id", titleField: "name", imageField: "image_url",
    order: [{ column: "sort", ascending: true }, { column: "created_at", ascending: false }], canCreate: true, canDelete: true,
    quick: [{ label: "admin.hide", set: { published: false }, when: { published: true } }, { label: "admin.publish", set: { published: true }, when: { published: false } }],
    fields: [
      { name: "name", label: L("Name", "Magaca", "الاسم"), type: "i18n", required: true, max: 120 },
      { name: "slug", label: L("Web address (slug)", "Cinwaanka (slug)", "الرابط (slug)"), type: "slug", required: true, help: L("Used in the link: /products/your-slug", "Link-ga ayaa isticmaala: /products/slug", "يُستخدم في الرابط: /products/slug") },
      { name: "summary", label: L("Short summary", "Soo koobid gaaban", "ملخص قصير"), type: "i18n", max: 240 },
      { name: "description", label: L("Full description", "Sharaxaad buuxda", "الوصف الكامل"), type: "i18n-long" },
      { name: "price", label: L("Price (empty = no price, 0 = free)", "Qiimaha (bannaan = qiimo la'aan, 0 = bilaash)", "السعر (فارغ = بلا سعر، 0 = مجاني)"), type: "price", list: true },
      { name: "currency", label: L("Currency", "Lacagta", "العملة"), type: "select", options: ["USD", "EUR", "SOS", "KES", "AED", "SAR"].map((c) => ({ value: c, label: L(c, c, c) })) },
      { name: "image_url", label: L("Picture", "Sawirka", "الصورة"), type: "image" },
      { name: "buy_url", label: L("Buy or demo link (optional)", "Link iibsi ama demo (ikhtiyaari)", "رابط الشراء أو العرض (اختياري)"), type: "url" },
      { name: "tags", label: L("Tags (comma separated)", "Tags (comma ku kala saar)", "الوسوم (مفصولة بفواصل)"), type: "tags" },
      featured, published, sort,
    ],
  },
  {
    key: "websites", table: "websites", label: "admin.websites", idField: "id", titleField: "title", imageField: "image_url",
    order: [{ column: "sort", ascending: true }, { column: "created_at", ascending: false }], canCreate: true, canDelete: true,
    quick: [{ label: "admin.hide", set: { published: false }, when: { published: true } }, { label: "admin.publish", set: { published: true }, when: { published: false } }],
    fields: [
      { name: "title", label: L("Website name", "Magaca website-ka", "اسم الموقع"), type: "i18n", required: true, max: 120 },
      { name: "url", label: L("Website link", "Link-ga website-ka", "رابط الموقع"), type: "url", required: true, list: true, absolute: true },
      { name: "description", label: L("What was done", "Waxa la sameeyay", "ما تم إنجازه"), type: "i18n", max: 400 },
      { name: "kind", label: L("Work", "Shaqada", "نوع العمل"), type: "select", list: true, options: [
        { value: "built", label: L("Built", "La dhisay", "تم البناء") },
        { value: "redesigned", label: L("Redesigned", "Dib loo naqshadeeyay", "أعيد تصميمه") },
        { value: "fixed", label: L("Fixed & improved", "La hagaajiyay", "تم الإصلاح") },
      ] },
      { name: "image_url", label: L("Screenshot", "Sawirka shaashadda", "لقطة الشاشة"), type: "image" },
      { name: "client", label: L("Client (optional)", "Macmiilka (ikhtiyaari)", "العميل (اختياري)"), type: "text", max: 80 },
      { name: "year", label: L("Year", "Sannadka", "السنة"), type: "number", min: 2000, max: 2100 },
      { name: "tags", label: L("Technologies (comma separated)", "Tiknoolajiyadaha (comma)", "التقنيات (مفصولة بفواصل)"), type: "tags" },
      { ...featured, on: true }, published, sort,
    ],
  },
  {
    key: "services", table: "services", label: "admin.services", idField: "id", titleField: "title",
    order: [{ column: "sort", ascending: true }], canCreate: true, canDelete: true,
    fields: [
      { name: "title", label: L("Service", "Adeegga", "الخدمة"), type: "i18n", required: true, max: 120 },
      { name: "description", label: L("Description", "Sharaxaad", "الوصف"), type: "i18n", max: 300 },
      { name: "icon", label: L("Icon", "Calaamad", "الأيقونة"), type: "icon" },
      published, sort,
    ],
  },
  {
    key: "skills", table: "skills", label: "admin.skills", idField: "id", titleField: "name",
    order: [{ column: "sort", ascending: true }], canCreate: true, canDelete: true,
    fields: [
      { name: "name", label: L("Skill", "Xirfadda", "المهارة"), type: "text", required: true, max: 40 },
      { name: "category", label: L("Group", "Kooxda", "المجموعة"), type: "select", required: true, list: true, options: [
        { value: "frontend", label: L("Frontend", "Frontend", "الواجهة الأمامية") },
        { value: "backend", label: L("Backend", "Backend", "الخادم") },
        { value: "database", label: L("Database", "Database", "قواعد البيانات") },
        { value: "systems", label: L("Systems", "Nidaamyada", "الأنظمة") },
        { value: "design", label: L("Design", "Naqshad", "التصميم") },
        { value: "tools", label: L("Tools", "Qalab", "الأدوات") },
      ] },
      published, sort,
    ],
  },
  {
    key: "designs", table: "designs", label: "admin.designs", idField: "id", titleField: "title", imageField: "image_url",
    order: [{ column: "sort", ascending: true }], canCreate: true, canDelete: true,
    fields: [
      { name: "title", label: L("Title", "Cinwaanka", "العنوان"), type: "i18n", required: true, max: 120 },
      { name: "category", label: L("Category", "Nooca", "الفئة"), type: "i18n", max: 60 },
      { name: "description", label: L("Description", "Sharaxaad", "الوصف"), type: "i18n", max: 300 },
      { name: "image_url", label: L("Picture", "Sawirka", "الصورة"), type: "image", required: true },
      { name: "link_url", label: L("Link (optional)", "Link (ikhtiyaari)", "رابط (اختياري)"), type: "url" },
      published, sort,
    ],
  },
  {
    key: "takes", table: "takes", label: "admin.takes", idField: "id", titleField: "title", imageField: "image_url", statusField: "status",
    order: [{ column: "status", ascending: true }, { column: "sort", ascending: true }, { column: "created_at", ascending: false }], canCreate: true, canDelete: true,
    quick: [{ label: "admin.approve", set: { status: "published" }, when: { status: "pending" } }, { label: "admin.reject", set: { status: "rejected" }, when: { status: "pending" } }, { label: "admin.hide", set: { status: "rejected" }, when: { status: "published" } }],
    fields: [
      { name: "title", label: L("Title", "Cinwaanka", "العنوان"), type: "text", required: true, max: 120 },
      { name: "prompt", label: L("Prompt", "Prompt", "الوصف"), type: "textarea", required: true, max: 3000 },
      { name: "image_url", label: L("Picture", "Sawirka", "الصورة"), type: "image", required: true },
      { name: "status", label: L("Status", "Xaaladda", "الحالة"), type: "select", list: true, options: [
        { value: "published", label: L("Published", "La daabacay", "منشور") },
        { value: "pending", label: L("Waiting for review", "Sugaya", "بانتظار المراجعة") },
        { value: "rejected", label: L("Rejected", "La diiday", "مرفوض") },
      ] },
      sort,
    ],
  },
  {
    key: "videos", table: "videos", label: "admin.videos", idField: "id", titleField: "title",
    order: [{ column: "sort", ascending: true }], canCreate: true, canDelete: true,
    fields: [
      { name: "youtube_id", label: L("YouTube link or id", "Link-ga YouTube ama id", "رابط يوتيوب أو المعرّف"), type: "youtube", required: true, list: true },
      { name: "title", label: L("Title", "Cinwaanka", "العنوان"), type: "i18n", required: true, max: 120 },
      { name: "kind", label: L("Type", "Nooca", "النوع"), type: "select", options: [
        { value: "short", label: L("Short (vertical)", "Short (taagan)", "قصير (عمودي)") },
        { value: "video", label: L("Video", "Muuqaal", "فيديو") },
      ] },
      published, sort,
    ],
  },
  {
    key: "testimonials", table: "testimonials", label: "admin.testimonials", idField: "id", titleField: "name", statusField: "status",
    order: [{ column: "status", ascending: false }, { column: "created_at", ascending: false }], canCreate: false, canDelete: true,
    quick: [{ label: "admin.approve", set: { status: "approved" }, when: { status: "pending" } }, { label: "admin.reject", set: { status: "rejected" }, when: { status: "pending" } }, { label: "admin.hide", set: { status: "rejected" }, when: { status: "approved" } }],
    fields: [
      { name: "name", label: L("Name", "Magaca", "الاسم"), type: "text", required: true, max: 60 },
      { name: "role", label: L("Role", "Shaqada", "الدور"), type: "text", max: 60 },
      { name: "body", label: L("Review", "Faallada", "التقييم"), type: "textarea", required: true, max: 600, list: true },
      { name: "rating", label: L("Stars", "Xiddigaha", "النجوم"), type: "number", min: 1, max: 5, list: true, fallback: 5 },
      { name: "status", label: L("Status", "Xaaladda", "الحالة"), type: "select", list: true, options: [
        { value: "pending", label: L("Waiting for review", "Sugaya", "بانتظار المراجعة") },
        { value: "approved", label: L("Approved", "La oggolaaday", "مقبول") },
        { value: "rejected", label: L("Rejected", "La diiday", "مرفوض") },
      ] },
    ],
  },
  {
    key: "faqs", table: "faqs", label: "admin.faqs", idField: "id", titleField: "question",
    order: [{ column: "sort", ascending: true }], canCreate: true, canDelete: true,
    fields: [
      { name: "question", label: L("Question", "Su'aasha", "السؤال"), type: "i18n", required: true, max: 200 },
      { name: "answer", label: L("Answer", "Jawaabta", "الإجابة"), type: "i18n-long", required: true },
      { name: "category", label: L("Group", "Kooxda", "المجموعة"), type: "select", list: true, options: [
        { value: "general", label: L("General", "Guud", "عام") },
        { value: "account", label: L("Account & profile", "Akoonka", "الحساب") },
        { value: "services", label: L("Services", "Adeegyada", "الخدمات") },
        { value: "technical", label: L("Technical", "Farsamo", "تقني") },
      ] },
      published, sort,
    ],
  },
  {
    key: "pages", table: "pages", label: "admin.pages", idField: "slug", titleField: "title",
    order: [{ column: "slug", ascending: true }], canCreate: false, canDelete: false,
    fields: [
      { name: "title", label: L("Title", "Cinwaanka", "العنوان"), type: "i18n", required: true, max: 140 },
      { name: "intro", label: L("Intro under the title", "Hordhac", "المقدمة"), type: "i18n", max: 400 },
      { name: "body", label: L("Page text", "Qoraalka bogga", "نص الصفحة"), type: "i18n-long" },
    ],
  },
  {
    key: "posts", table: "posts", label: "admin.posts", idField: "id", titleField: "title", statusField: "status",
    order: [{ column: "created_at", ascending: false }], canCreate: false, canDelete: true,
    quick: [{ label: "admin.hide", set: { status: "hidden" }, when: { status: "published" } }, { label: "admin.show", set: { status: "published" }, when: { status: "hidden" } }],
    fields: [
      { name: "title", label: L("Title", "Cinwaanka", "العنوان"), type: "text", required: true, max: 140 },
      { name: "body", label: L("Text", "Qoraalka", "النص"), type: "textarea", required: true, max: 5000, list: true },
      { name: "status", label: L("Status", "Xaaladda", "الحالة"), type: "select", list: true, options: [
        { value: "published", label: L("Published", "La daabacay", "منشور") },
        { value: "hidden", label: L("Hidden", "Qarsoon", "مخفي") },
      ] },
    ],
  },
  {
    key: "comments", table: "comments", label: "admin.comments", idField: "id", titleField: "body", statusField: "status",
    order: [{ column: "created_at", ascending: false }], canCreate: false, canDelete: true,
    quick: [{ label: "admin.hide", set: { status: "hidden" }, when: { status: "published" } }, { label: "admin.show", set: { status: "published" }, when: { status: "hidden" } }],
    fields: [
      { name: "body", label: L("Reply", "Jawaabta", "الرد"), type: "textarea", required: true, max: 2000 },
      { name: "status", label: L("Status", "Xaaladda", "الحالة"), type: "select", list: true, options: [
        { value: "published", label: L("Published", "La daabacay", "منشور") },
        { value: "hidden", label: L("Hidden", "Qarsoon", "مخفي") },
      ] },
    ],
  },
];

const CURRENCIES = ["USD", "EUR", "SOS", "KES", "AED", "SAR"].map((c) => ({ value: c, label: L(c, c, c) }));

/** Tables of the Trading Machine that use the same list and edit pages. */
RESOURCES.push(
  {
    key: "plans", table: "machine_plans", label: "m.plans", idField: "id", titleField: "name",
    order: [{ column: "sort", ascending: true }, { column: "created_at", ascending: true }], canCreate: true, canDelete: true,
    quick: [{ label: "admin.hide", set: { published: false }, when: { published: true } }, { label: "admin.publish", set: { published: true }, when: { published: false } }],
    fields: [
      { name: "name", label: L("Plan name", "Magaca qorshaha", "اسم الخطة"), type: "i18n", required: true, max: 80 },
      { name: "description", label: L("What is included", "Waxa ku jira", "ما يتضمنه"), type: "i18n-long" },
      { name: "price", label: L("Price", "Qiimaha", "السعر"), type: "price", required: true, list: true },
      { name: "currency", label: L("Currency", "Lacagta", "العملة"), type: "select", options: CURRENCIES, list: true },
      { name: "duration_days", label: L("Access length (days)", "Muddada gelitaanka (maalmood)", "مدة الوصول (أيام)"), type: "number", required: true, min: 1, max: 3660, list: true },
      published, sort,
    ],
  },
  {
    key: "payment-methods", table: "payment_methods", label: "m.methods", idField: "id", titleField: "name",
    order: [{ column: "sort", ascending: true }, { column: "created_at", ascending: true }], canCreate: true, canDelete: true,
    quick: [{ label: "admin.hide", set: { published: false }, when: { published: true } }, { label: "admin.publish", set: { published: true }, when: { published: false } }],
    fields: [
      { name: "name", label: L("Method name (e.g. EVC Plus)", "Magaca habka (tusaale EVC Plus)", "اسم الطريقة (مثل EVC Plus)"), type: "i18n", required: true, max: 60 },
      { name: "account_name", label: L("Account name", "Magaca akoonka", "اسم الحساب"), type: "text", max: 80, list: true },
      { name: "account_number", label: L("Number or account to pay to", "Lambarka ama akoonka lacagta loo dirayo", "الرقم أو الحساب المراد الدفع إليه"), type: "text", max: 60, list: true },
      { name: "instructions", label: L("How to pay (steps)", "Sida loo bixiyo (tallaabooyin)", "طريقة الدفع (الخطوات)"), type: "i18n-long" },
      published, sort,
    ],
  },
  {
    key: "data-sources", table: "market_data_sources", label: "m.sources", idField: "id", titleField: "name",
    order: [{ column: "priority", ascending: true }, { column: "created_at", ascending: true }], canCreate: true, canDelete: true,
    fields: [
      { name: "name", label: L("Name", "Magaca", "الاسم"), type: "text", required: true, max: 80 },
      { name: "kind", label: L("Data", "Xogta", "البيانات"), type: "select", list: true, options: [
        { value: "live", label: L("Live prices", "Qiimaha live-ka", "أسعار مباشرة") },
        { value: "historical", label: L("Historical prices", "Qiimayaashii hore", "أسعار تاريخية") },
        { value: "news", label: L("News / calendar", "Warar / jadwal", "أخبار / تقويم") },
        { value: "correlated", label: L("DXY / correlated", "DXY / la xiriira", "DXY / مرتبطة") },
      ] },
      { name: "base_url", label: L("API address", "Cinwaanka API", "عنوان API"), type: "url", absolute: true },
      { name: "enabled", label: L("Use this source", "Isticmaal isha", "استخدم هذا المصدر"), type: "boolean", list: true },
      { name: "priority", label: L("Priority (small first)", "Mudnaan (yar ayaa hore)", "الأولوية (الأصغر أولاً)"), type: "number", min: 0, max: 99, fallback: 0 },
      { name: "limits", label: L("Free limits, coverage, licence", "Xadka bilaashka, inta ay daboosho, liisanka", "حدود المجانية والتغطية والترخيص"), type: "textarea", max: 2000 },
    ],
  },
  {
    key: "news-events", table: "news_events", label: "m.newsEvents", idField: "id", titleField: "name",
    order: [{ column: "scheduled_at", ascending: false }], canCreate: true, canDelete: true,
    fields: [
      { name: "name", label: L("Event (e.g. CPI m/m)", "Dhacdada (tusaale CPI m/m)", "الحدث (مثل CPI m/m)"), type: "text", required: true, max: 160 },
      { name: "country", label: L("Country code", "Koodhka dalka", "رمز الدولة"), type: "text", max: 8, list: true },
      { name: "impact", label: L("Impact", "Saamaynta", "التأثير"), type: "select", required: true, list: true, options: [
        { value: "high", label: L("High", "Sare", "مرتفع") }, { value: "medium", label: L("Medium", "Dhexe", "متوسط") }, { value: "low", label: L("Low", "Hoose", "منخفض") },
      ] },
      { name: "scheduled_at", label: L("Time (UTC)", "Waqtiga (UTC)", "الوقت (UTC)"), type: "datetime", required: true, list: true },
      { name: "forecast", label: L("Forecast", "Saadaal", "المتوقع"), type: "text", max: 40 },
      { name: "previous", label: L("Previous", "Hore", "السابق"), type: "text", max: 40 },
      { name: "actual", label: L("Actual", "Dhab", "الفعلي"), type: "text", max: 40, list: true },
      { name: "revised_previous", label: L("Revised previous", "Kii hore ee la saxay", "السابق المعدّل"), type: "text", max: 40 },
      { name: "source", label: L("Source", "Isha", "المصدر"), type: "text", max: 160 },
    ],
  },
);

export const resourceByKey = (key: string) => RESOURCES.find((resource) => resource.key === key) ?? null;
