import { ReviewForm } from "@/components/forms/account-forms";
import { Stars } from "@/components/site/ui";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";
import { ownRows } from "@/lib/own";
import { getCatalog } from "@/lib/machine/data";
import { pick } from "@/lib/i18n";

export default async function MyReview({ searchParams }: { searchParams: { product?: string } }) {
  const { t, locale } = getT();
  const machines = (await getCatalog()).filter((m) => m.product_id).map((m) => ({ id: m.product_id as string, name: pick(m.name, locale) }));
  const { user, profile } = await getViewer();
  if (!user) return null;
  const reviews = await ownRows<{ id: string; body: string; rating: number; status: string }>("testimonials", user.id, "id, body, rating, status");
  const waiting = reviews.some((review) => review.status === "pending");
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="card p-6 sm:p-8">
        <h2 className="font-display text-xl font-bold text-white">{t("dash.writeReview")}</h2>
        <p className="mb-6 mt-2 text-sm text-muted">{t("dash.reviewHelp")}</p>
        {waiting ? (
          <p role="status" className="notice-info">{t("dash.reviewSent")}</p>
        ) : (
          <ReviewForm name={profile?.full_name ?? ""} products={machines} product={searchParams.product ?? ""} labels={{ product: locale === "so" ? "Mashiinka (ammaan ama cabasho)" : locale === "ar" ? "الآلة (مدح أو شكوى)" : "Machine (praise or complaint)", name: t("form.name"), role: t("form.role"), optional: t("form.optional"), rating: t("form.rating"), review: t("form.review"), send: t("common.send"), sending: t("common.sending") }} />
        )}
      </div>
      <ul className="space-y-3">
        {reviews.map((review) => (
          <li key={review.id} className="card space-y-2 p-5">
            <div className="flex items-center justify-between"><Stars value={review.rating} /><span className="chip">{t(`common.${review.status}`)}</span></div>
            <p className="text-sm leading-7 text-slate-300">{review.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
