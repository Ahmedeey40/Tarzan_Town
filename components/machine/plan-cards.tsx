import Link from "next/link";
import { Check, Clock } from "lucide-react";
import type { Plan } from "@/lib/machine/data";
import { money } from "@/lib/machine/data";
import { pick, type Locale, type Translate } from "@/lib/i18n";
import { Markdown } from "@/lib/markdown";

/** The plans with a Choose button. Signed-out visitors go through sign-up first and come back to checkout.
 *  A machine that is not open to customers yet (forward test) shows its plans with a "coming soon" button. */
export default function PlanCards({ plans, locale, t, signedIn, open = true, until }: { plans: Plan[]; locale: Locale; t: Translate; signedIn: boolean; open?: boolean; until?: string }) {
  if (!plans.length) return <p className="card p-8 text-center text-muted">{t("mp.noPlans")}</p>;
  const soon = locale === "so" ? `Dhowaan${until ? ` · ${until}` : ""} (tijaabo live)` : locale === "ar" ? `قريباً${until ? ` · ${until}` : ""} (اختبار مباشر)` : `Coming soon${until ? ` · ${until}` : ""} (live test)`;
  return (
    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {plans.map((plan, index) => {
        const checkout = `/checkout?plan=${plan.id}`;
        const href = signedIn ? checkout : `/register?next=${encodeURIComponent(checkout)}`;
        return (
          <article key={plan.id} className={`card flex flex-col gap-5 p-6 ${index === 1 ? "border-amber-400/40" : ""}`}>
            <div>
              <h3 className="font-display text-xl font-bold text-white">{pick(plan.name, locale)}</h3>
              <p className="mt-3"><span className="font-display text-3xl font-bold text-white">{money(plan.price, plan.currency, locale)}</span> <span className="text-sm text-muted">/ {plan.duration_days} {t("mp.days")}</span></p>
            </div>
            {pick(plan.description, locale) && <div className="flex-1 text-sm [&_.prose-tt]:text-sm"><Markdown text={pick(plan.description, locale)} /></div>}
            {open
              ? <Link href={href} className="btn-primary mt-auto w-full"><Check size={16} /> {t("mp.choose")}</Link>
              : <span aria-disabled="true" className="btn-ghost mt-auto w-full cursor-not-allowed opacity-70"><Clock size={16} /> {soon}</span>}
          </article>
        );
      })}
    </div>
  );
}
