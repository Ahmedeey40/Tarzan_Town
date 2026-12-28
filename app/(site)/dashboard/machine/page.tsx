import Link from "next/link";
import { Activity, Bot, Clock3, ReceiptText, Wallet, Zap } from "lucide-react";
import TelegramConnect from "@/components/machine/telegram-connect";
import { Countdown, LocalTime, RunningTimer } from "@/components/machine/live-bits";
import { getViewer } from "@/lib/data";
import { getBotUsername, getCatalog, goldSession, machineNumber, money, myMachine, myMachines, subState } from "@/lib/machine/data";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

const PAY_TONE: Record<string, string> = { submitted: "text-amber-300", verified: "text-emerald-300", rejected: "text-rose-300", refunded: "text-slate-400" };

/** Dashboard → Machines: which machines the person has (version, state, session, days left), their live signals with a
 *  running timer, Telegram, payments. Members do not run backtests; each machine's results are on its product page. */
export default async function MyMachine({ searchParams }: { searchParams: { paid?: string } }) {
  const { locale, t } = getT();
  const L = (so: string, en: string, ar: string) => (locale === "so" ? so : locale === "ar" ? ar : en);
  const { user } = await getViewer();
  if (!user) return null;
  const [data, subs, catalog, bot] = await Promise.all([myMachine(user.id), myMachines(user.id), getCatalog(), getBotUsername()]);
  if (!data) return null;
  const now = Date.now();
  const session = goldSession(new Date(now));
  const waiting = data.payments.some((payment) => payment.status === "submitted");
  const mine = catalog.map((machine) => {
    const own = subs.filter((sub) => sub.plan?.product_id === machine.product_id);
    const active = own.filter((sub) => subState(sub, now) === "active").sort((a, b) => b.ends_at.localeCompare(a.ends_at))[0];
    const later = own.filter((sub) => subState(sub, now) === "scheduled").sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
    return { machine, active, later };
  });
  const owned = mine.filter((m) => m.active || m.later);
  const signals = data.signals as (typeof data.signals[number] & { machine_key?: string })[];
  const label = (key: string) => L(`Mashiinka ${machineNumber(key)}`, `Machine ${machineNumber(key)}`, `الآلة ${machineNumber(key)}`);
  const marketText = (market: string | null) => market === "heavy" ? L("Suuqu wuu culus yahay (dhaqdhaqaaq xoog leh)", "Market is heavy (strong moves)", "السوق ثقيل (حركة قوية)")
    : market === "range" ? L("Suuqu wuu degan yahay (range)", "Market is quiet (range)", "السوق هادئ (نطاق)")
    : market === "unusual" ? L("Suuqu si aan caadi ahayn ayuu u dhaqaaqayaa", "Market is moving unusually", "حركة غير عادية في السوق")
    : L("Suuqu si caadi ah ayuu u socdaa", "Market is moving normally", "السوق يتحرك بشكل طبيعي");
  const sessionText = session === "open" ? L("Session-ku waa furan yahay", "Session open", "الجلسة مفتوحة") : session === "break" ? L("Nasasho maalinle (17:00–18:00 NY)", "Daily break (17:00–18:00 NY)", "استراحة يومية") : L("Suuqa dahabka waa xiran yahay (weekend)", "Gold market closed (weekend)", "سوق الذهب مغلق (عطلة)");
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card space-y-4 p-6 lg:col-span-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><ReceiptText size={18} className="text-amber-300" /> {L("Mashiinadaada", "Your machines", "آلاتك")}</h2>
        {searchParams.paid === "1" && <p className="notice-ok">{t("md.paidReturn")}</p>}
        {waiting && <p className="notice-info">{t("md.waiting")}</p>}
        <div className="flex flex-wrap gap-2 text-xs">
          <span className={`chip ${session === "open" ? "text-emerald-300" : "text-slate-400"}`}><Clock3 size={13} /> XAUUSD · {sessionText}</span>
          <span className="chip"><Activity size={13} /> {marketText(catalog[0]?.market ?? null)}</span>
        </div>
        {owned.length === 0 ? (
          <p className="text-muted">{t("md.noSub")}</p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-3">
            {owned.map(({ machine, active, later }) => {
              const running = machine.running && machine.customer_open;
              const open = signals.filter((s) => (s.machine_key ?? "trend") === machine.key && ["active", "tp1", "tp2"].includes(s.status) && !s.closed_at);
              return (
                <li key={machine.key} className="card space-y-3 border-amber-400/30 p-5">
                  <p className="text-xs uppercase tracking-wide text-amber-300">{L("Waxaad haysataa", "Your available", "متاح لك")}</p>
                  <h3 className="font-display text-lg font-bold text-white">{label(machine.key)} · {machine.strategy_version}</h3>
                  <p className="text-sm text-slate-300">{pick(machine.name, locale)}</p>
                  <p className={`text-sm font-semibold ${running ? "text-emerald-300" : "text-slate-400"}`}>{running ? L("● Wuu shaqeynayaa", "● Running", "● يعمل") : machine.customer_open ? L("○ Wuu damsan yahay", "○ Off", "○ متوقف") : L("○ Tijaabo live (admin) — dhowaan", "○ Live test (admin) — soon", "○ اختبار مباشر — قريباً")}</p>
                  {open.length > 0 && <p className="text-sm text-white">{L("Trade socda", "Trade running", "صفقة جارية")}: <RunningTimer since={open[0].created_at} /></p>}
                  {active ? (
                    <div className="space-y-1 text-sm">
                      <p className="text-muted">{pick(active.plan?.name, locale)}</p>
                      <Countdown until={active.ends_at} labels={{ days: L("maalmood hadhay", "days left", "أيام متبقية"), ended: L("Wuu dhammaaday", "Ended", "انتهى") }} />
                    </div>
                  ) : later ? (
                    <p className="text-sm text-muted">{L("Wuxuu bilaabanayaa", "Starts", "يبدأ")} <LocalTime at={later.starts_at} /></p>
                  ) : null}
                  {machine.slug && <Link href={`/products/${machine.slug}#results`} className="text-xs text-primary-300">{L("Natiijooyinka mashiinka →", "Machine results →", "نتائج الآلة ←")}</Link>}
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {catalog.filter((m) => m.slug).map((m) => (
            <Link key={m.key} href={`/products/${m.slug}/pricing`} className="btn-ghost btn-sm">{label(m.key)} · {t("md.choosePlan")}</Link>
          ))}
        </div>
      </section>

      <section className="card space-y-4 p-6 lg:col-span-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><Bot size={18} className="text-amber-300" /> Telegram</h2>
        <p className="text-xs text-muted">{L("Hal Telegram ayaa kuu filan: mashiin kasta oo aad iibsatay signals-kiisa halkaas ayay kuugu imanayaan.", "One Telegram link is enough: every machine you bought sends its signals there.", "رابط تيليجرام واحد يكفي: كل آلة اشتريتها ترسل إشاراتها إليه.")}</p>
        <TelegramConnect linked={Boolean(data.telegram)} username={data.telegram?.username ?? null} ready={Boolean(bot)} labels={{
          linkedAs: t("md.linkedAs"), unlink: t("md.unlink"), unlinkConfirm: t("md.unlinkConfirm"), botSoon: t("md.botSoon"), notLinked: t("md.notLinked"),
          connect: t("md.connect"), open: t("md.openTelegram"), valid: t("md.codeValid"), checkAgain: t("md.checkAgain"),
        }} />
      </section>

      <section className="card space-y-4 p-6 lg:col-span-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><Zap size={18} className="text-amber-300" /> {t("md.signals")}</h2>
        <p className="text-xs text-muted">{t("md.signalsNote")}</p>
        {signals.length === 0 ? <p className="text-sm text-muted">{t("md.noSignals")}</p> : (
          <ul className="divide-y divide-line">
            {signals.map((signal) => {
              const live = ["active", "tp1", "tp2"].includes(signal.status) && !signal.closed_at;
              return (
                <li key={signal.id} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <span className="font-semibold text-white"><span className="text-xs text-amber-300">{label(signal.machine_key ?? "trend")}</span> · {signal.symbol} <span className={signal.direction === "buy" ? "text-emerald-300" : "text-rose-300"}>{signal.direction === "buy" ? t("m.buy") : t("m.sell")}</span></span>
                  <span className="font-mono text-xs text-slate-300" dir="ltr">ENTRY {signal.entry} · SL {signal.sl} · TP {signal.tp1}{signal.tp2 != null ? ` · TP2 ${signal.tp2}` : ""}</span>
                  <span className="text-xs text-muted">{live ? <span className="text-emerald-300">{L("Socda", "Running", "جارية")} <RunningTimer since={signal.created_at} /></span> : t(`m.sig_${signal.status}`)} · <LocalTime at={signal.created_at} /></span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card space-y-4 p-6 lg:col-span-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><Wallet size={18} className="text-amber-300" /> {t("md.payments")}</h2>
        {data.payments.length === 0 ? <p className="text-sm text-muted">{t("m.noPayments")}</p> : (
          <ul className="divide-y divide-line">
            {data.payments.map((payment) => (
              <li key={payment.id} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="text-white">{pick(payment.plan?.name, locale)} · {money(payment.amount, payment.currency, locale)}</span>
                <span className="font-mono text-xs text-muted" dir="ltr">{pick(payment.method?.name, locale)} · {payment.reference}</span>
                <span className={`text-xs font-semibold ${PAY_TONE[payment.status]}`}>{t(`m.pay_${payment.status}`)}{payment.gateway_status && payment.status === "submitted" ? ` · NOWPayments: ${payment.gateway_status}` : ""}{payment.admin_note ? ` · ${payment.admin_note}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
