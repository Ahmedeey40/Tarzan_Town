import Link from "next/link";
import { Check } from "lucide-react";
import type { Plan } from "@/lib/machine/data";
import { money } from "@/lib/machine/data";
import { pick, type Locale, type Translate } from "@/lib/i18n";
import { Markdown } from "@/lib/markdown";

/** The plans with a Choose button. Signed-out visitors go through sign-up first and come back to checkout. */
export default function PlanCards({ plans, locale, t, signedIn }: { plans: Plan[]; locale: Locale; t: Translate; signedIn: boolean }) {
  if (!plans.length) return <p className="card p-8 text-center text-muted">{t("mp.noPlans")}</p>;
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
            <Link href={href} className="btn-primary mt-auto w-full"><Check size={16} /> {t("mp.choose")}</Link>
          </article>
        );
      })}
    </div>
  );
}
