import Link from "next/link";
import { Box, Globe2, Images, Inbox, MessagesSquare, Star, Users } from "lucide-react";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";

export default async function AdminHome() {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return null;
  const count = async (table: string, filter?: [string, string]) => {
    let query = admin.db.from(table).select("*", { count: "exact", head: true });
    if (filter) query = query.eq(filter[0], filter[1]);
    const { count: total } = await query;
    return total ?? 0;
  };
  const [products, websites, takesWaiting, reviewsWaiting, newMessages, posts, users] = await Promise.all([
    count("products"), count("websites"), count("takes", ["status", "pending"]), count("testimonials", ["status", "pending"]),
    count("messages", ["status", "new"]), count("posts"), count("profiles"),
  ]);
  const todo = [
    { href: "/admin/messages", icon: Inbox, label: t("admin.newMessages"), value: newMessages },
    { href: "/admin/takes?status=pending", icon: Images, label: `${t("admin.takes")} · ${t("admin.waiting")}`, value: takesWaiting },
    { href: "/admin/testimonials?status=pending", icon: Star, label: `${t("admin.testimonials")} · ${t("admin.waiting")}`, value: reviewsWaiting },
  ];
  const totals = [
    { href: "/admin/products", icon: Box, label: t("admin.products"), value: products },
    { href: "/admin/websites", icon: Globe2, label: t("admin.websites"), value: websites },
    { href: "/admin/posts", icon: MessagesSquare, label: t("admin.posts"), value: posts },
    { href: "/admin/users", icon: Users, label: t("admin.users"), value: users },
  ];
  const Card = ({ item, strong }: { item: (typeof todo)[number]; strong?: boolean }) => (
    <Link href={item.href} className={`card card-hover flex items-center gap-4 p-5 ${strong && item.value ? "border-amber-400/40" : ""}`}>
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary-500/15 text-primary-300"><item.icon size={20} /></span>
      <span className="min-w-0">
        <span className="block font-display text-2xl font-bold text-white">{item.value}</span>
        <span className="block truncate text-sm text-muted">{item.label}</span>
      </span>
    </Link>
  );
  return (
    <div className="space-y-8">
      <h1 className="font-display text-3xl font-bold text-white">{t("admin.overview")}</h1>
      <div className="grid gap-4 sm:grid-cols-3">{todo.map((item) => <Card key={item.href} item={item} strong />)}</div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{totals.map((item) => <Card key={item.href} item={item} />)}</div>
      <div className="flex flex-wrap gap-3">
        <Link href="/admin/products/new" className="btn-primary">+ {t("admin.products")}</Link>
        <Link href="/admin/websites/new" className="btn-ghost">+ {t("admin.websites")}</Link>
        <Link href="/admin/settings" className="btn-ghost">{t("admin.settings")}</Link>
      </div>
    </div>
  );
}
