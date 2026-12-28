import Link from "next/link";
import { Activity, ArrowRight, BellRing, LineChart, MessageSquareQuote, ShieldAlert, ShieldCheck } from "lucide-react";
import type { Product } from "@/lib/data";
import { getCatalog, listPlans, machineNumber, productReviews } from "@/lib/machine/data";
import { getViewer } from "@/lib/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";
import { Markdown } from "@/lib/markdown";
import { Stars } from "@/components/site/ui";
import PlanCards from "./plan-cards";

/** The page of one machine product: what it does, its state, honest evidence and live results, plans, reviews, risk. */
export default async function MachineProduct({ product }: { product: Product }) {
  const { locale, t } = getT();
  const L = (so: string, en: string, ar: string) => (locale === "so" ? so : locale === "ar" ? ar : en);
  const [plans, { user }, catalog, reviews] = await Promise.all([listPlans(product.id), getViewer(), getCatalog(), productReviews(product.id)]);
  const machine = catalog.find((row) => row.product_id === product.id);
  const number = machine ? machineNumber(machine.key) : 0;
  const name = pick(product.name, locale);
  const ev = machine?.evidence ?? {};
  const stage = ev.stage === "validated" ? L("La xaqiijiyay (backtest)", "Validated (backtest)", "مُعتمد (اختبار تاريخي)")
    : ev.stage === "forward_test" ? L(`Tijaabo live, admin kaliya ilaa ${ev.until ?? ""}`, `Live test, admin only until ${ev.until ?? ""}`, `اختبار مباشر للمشرف حتى ${ev.until ?? ""}`)
    : ev.stage === "notices" ? L("Digniino iyo xog news", "News warnings and notices", "تنبيهات وإشعارات الأخبار") : "";
  const on = machine?.running === true;
  const fmt = (v: number | undefined, digits = 1) => (v === undefined || v === null ? "—" : Number(v).toFixed(digits));
  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div className="absolute inset-0 bg-grid opacity-60" aria-hidden="true" />
        <div className="absolute -top-40 start-1/2 h-96 w-[48rem] -translate-x-1/2 rounded-full bg-amber-400/10 blur-3xl rtl:translate-x-1/2" aria-hidden="true" />
        <div className="wrap relative grid gap-10 py-16 sm:py-24 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div className="space-y-6">
            <span className="eyebrow border-amber-400/30 bg-amber-400/10 text-amber-300">{number ? L(`Mashiinka ${number}`, `Machine ${number}`, `الآلة ${number}`) : "Machine"} · {machine?.strategy_version ?? ""}</span>
            <h1 className="h-display text-white">{name}</h1>
            <p className="lead max-w-xl">{pick(product.summary, locale)}</p>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className={`chip ${on ? "text-emerald-300" : "text-slate-400"}`}><Activity size={13} /> {on ? L("Wuu shaqeynayaa 24/7", "Running 24/7", "يعمل 24/7") : L("Wuu damsan yahay", "Off", "متوقف")}</span>
              {stage && <span className="chip">{stage}</span>}
              {product.tags.map((tag) => <span key={tag} className="chip">{tag}</span>)}
            </div>
            <div className="flex flex-wrap gap-3">
              <a href="#plans" className="btn-primary">{t("mp.getStarted")} <ArrowRight size={16} className="rtl:-scale-x-100" /></a>
              <a href="#results" className="btn-ghost">{L("Natiijooyinka", "Results", "النتائج")}</a>
            </div>
            <p className="flex items-start gap-2 text-xs leading-5 text-muted"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-300" /> {t("mp.signalsOnly")}</p>
          </div>
          <div className="card overflow-hidden">
            {product.image_url ? (
              <img src={product.image_url} alt="" className="aspect-[4/3] w-full object-cover" />
            ) : (
              <div className="grid aspect-[4/3] place-items-center bg-gradient-to-br from-amber-400/15 via-primary-500/10 to-transparent p-8">
                <p className="flex items-center gap-2 font-mono text-amber-300"><BellRing size={15} /> ENTRY · SL · TP</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section id="results" className="section scroll-mt-20">
        <div className="wrap grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            <div className="card space-y-4 p-6">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><LineChart size={18} className="text-amber-300" /> {L("Natiijooyinka tijaabada (backtest)", "Test results (backtest)", "نتائج الاختبار")}</h2>
              {ev.items?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-start text-xs text-muted"><tr>
                      <th className="py-2 text-start">{L("Qaybta", "Stream", "المسار")}</th><th className="text-start">{L("Muddada", "Period", "الفترة")}</th><th className="text-end">{L("Trades", "Trades", "صفقات")}</th>
                      {ev.stage === "notices"
                        ? <><th className="text-end">{L("Range 15m ($)", "15m range ($)", "مدى 15د ($)")}</th><th className="text-end">{L("Kor %", "Up %", "صعود %")}</th></>
                        : <><th className="text-end">WR %</th><th className="text-end">PF</th><th className="text-end">{L("Wadarta R", "Total R", "مجموع R")}</th><th className="text-end">DD R</th></>}
                    </tr></thead>
                    <tbody className="divide-y divide-line text-slate-200">
                      {ev.items.map((row) => (
                        <tr key={row.label}>
                          <td className="py-2">{row.label}</td><td>{row.period}</td><td className="text-end">{row.trades}</td>
                          {ev.stage === "notices"
                            ? <><td className="text-end">{fmt(row.range_usd)}</td><td className="text-end">{row.up_pct ?? "—"}</td></>
                            : <><td className="text-end">{fmt(row.win_rate)}</td><td className="text-end">{fmt(row.profit_factor, 2)}</td><td className="text-end text-emerald-300">+{fmt(row.total_r)}</td><td className="text-end">{fmt(row.max_drawdown_r)}</td></>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-muted">{t("mp.noEvidence")}</p>}
              {ev.note && <p className="text-xs leading-5 text-muted">{ev.note}</p>}
              {machine && (
                <p className="text-sm text-slate-300">{L("Live tan iyo bilowga", "Live since launch", "مباشر منذ الإطلاق")}: {machine.signals} signal · {machine.closed} {L("xiran", "closed", "مغلقة")} · {machine.wins} TP · <span className={machine.net_r >= 0 ? "text-emerald-300" : "text-rose-300"}>{machine.net_r >= 0 ? "+" : ""}{machine.net_r.toFixed(2)}R</span></p>
              )}
              <p className="text-xs text-muted">{L("Natiijooyinkii hore ma dammaanad qaadaan kuwa mustaqbalka.", "Past results do not guarantee future results.", "النتائج السابقة لا تضمن النتائج المستقبلية.")}</p>
            </div>
            {pick(product.description, locale) && <Markdown text={pick(product.description, locale)} />}
          </div>
          <aside className="space-y-4">
            <div className="card space-y-3 border-rose-500/30 p-6">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><ShieldAlert size={18} className="text-rose-300" /> {t("mp.risk")}</h2>
              <p className="text-sm leading-6 text-muted">{t("mp.riskShort")}</p>
              <Link href="/risk-disclosure" className="text-sm font-medium text-primary-300 hover:text-primary-400">{t("mp.readRisk")} →</Link>
            </div>
          </aside>
        </div>
      </section>

      <section id="plans" className="section scroll-mt-20 border-t border-line">
        <div className="wrap space-y-8">
          <h2 className="h-section text-white">{t("mp.plans")}</h2>
          <PlanCards plans={plans} locale={locale} t={t} signedIn={Boolean(user)} open={machine ? machine.customer_open : true} until={ev.until} />
        </div>
      </section>

      <section className="section border-t border-line">
        <div className="wrap space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 h-section text-white"><MessageSquareQuote size={22} className="text-amber-300" /> {L("Faallooyinka macaamiisha", "Member reviews", "آراء الأعضاء")}</h2>
            <Link href={`/dashboard/review?product=${product.id}`} className="btn-ghost btn-sm">{L("Qor faallo", "Write a review", "اكتب تقييماً")}</Link>
          </div>
          {reviews.length === 0 ? <p className="card p-6 text-sm text-muted">{L("Weli faallo lama soo dhigin.", "No reviews yet.", "لا توجد تقييمات بعد.")}</p> : (
            <ul className="grid gap-4 md:grid-cols-2">
              {reviews.map((review) => (
                <li key={review.id} className="card space-y-2 p-5">
                  <div className="flex items-center justify-between"><span className="font-semibold text-white">{review.name}{review.role ? <span className="text-xs text-muted"> · {review.role}</span> : null}</span><Stars value={review.rating} /></div>
                  <p className="text-sm leading-7 text-slate-300">{review.body}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
