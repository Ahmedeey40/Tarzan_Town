import Link from "next/link";
import { Activity, ImagePlus, MessageSquare, Star, UserRound } from "lucide-react";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";
import { ownRows } from "@/lib/own";

export default async function DashboardHome() {
  const { t } = getT();
  const { user } = await getViewer();
  if (!user) return null;
  const [posts, takes, reviews] = await Promise.all([
    ownRows<{ id: string }>("posts", user.id, "id"),
    ownRows<{ id: string; status: string }>("takes", user.id, "id, status"),
    ownRows<{ id: string; status: string }>("testimonials", user.id, "id, status"),
  ]);
  const cards = [
    { href: "/dashboard/profile", icon: UserRound, label: t("dash.profile"), value: "" },
    { href: "/dashboard/posts", icon: MessageSquare, label: t("dash.myPosts"), value: String(posts.length) },
    { href: "/dashboard/takes", icon: ImagePlus, label: t("dash.myTakes"), value: String(takes.length) },
    { href: "/dashboard/review", icon: Star, label: t("dash.myReview"), value: reviews[0] ? t(`common.${reviews[0].status}`) : "—" },
    { href: "/dashboard/machine/backtests", icon: Activity, label: t("m.backtests"), value: "" },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <Link key={card.href} href={card.href} className="card card-hover flex flex-col gap-3 p-6">
          <card.icon size={22} className="text-primary-300" />
          <span className="text-sm text-muted">{card.label}</span>
          {card.value && <span className="font-display text-2xl font-bold text-white">{card.value}</span>}
        </Link>
      ))}
    </div>
  );
}
