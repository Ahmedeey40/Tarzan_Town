import Link from "next/link";
import { Bot, ReceiptText, Wallet, Zap } from "lucide-react";
import TelegramConnect from "@/components/machine/telegram-connect";
import { getViewer } from "@/lib/data";
import { getBotUsername, getMachineProduct, money, myMachine, subState } from "@/lib/machine/data";
import { formatDate } from "@/lib/format";
import { pick } from "@/lib/i18n";
import { getT } from "@/lib/locale";

const PAY_TONE: Record<string, string> = { submitted: "text-amber-300", verified: "text-emerald-300", rejected: "text-rose-300", refunded: "text-slate-400" };

export default async function MyMachine({ searchParams }: { searchParams: { paid?: string } }) {
  const { locale, t } = getT();
  const { user } = await getViewer();
  if (!user) return null;
  const [data, product, bot] = await Promise.all([myMachine(user.id), getMachineProduct(), getBotUsername()]);
  if (!data) return null;
  const now = Date.now();
  const current = data.subscriptions.filter((sub) => subState(sub, now) === "active").sort((a, b) => b.ends_at.localeCompare(a.ends_at))[0];
  const latestEnd = data.subscriptions.filter((sub) => ["active", "scheduled"].includes(subState(sub, now))).map((sub) => sub.ends_at).sort().pop();
  const waiting = data.payments.some((payment) => payment.status === "submitted");
  const plansHref = product ? `/products/${product.slug}/pricing` : "/products";
  const fmt = (value: number | null) => (value === null || value === undefined ? "—" : String(value));
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card space-y-4 p-6">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><ReceiptText size={18} className="text-amber-300" /> {t("md.subscription")}</h2>
        {current ? (
          <p className="text-slate-200">{t("md.activeUntil")} <span className="font-semibold text-white">{formatDate(latestEnd ?? current.ends_at, locale)}</span> · {pick(current.plan?.name, locale)}</p>
        ) : (
          <p className="text-muted">{t("md.noSub")}</p>
        )}
        {searchParams.paid === "1" && <p className="notice-ok">{t("md.paidReturn")}</p>}
        {waiting && <p className="notice-info">{t("md.waiting")}</p>}
        <Link href={plansHref} className={current ? "btn-ghost btn-sm" : "btn-primary btn-sm"}>{t("md.choosePlan")}</Link>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><Bot size={18} className="text-amber-300" /> Telegram</h2>
        <TelegramConnect linked={Boolean(data.telegram)} username={data.telegram?.username ?? null} ready={Boolean(bot)} labels={{
          linkedAs: t("md.linkedAs"), unlink: t("md.unlink"), unlinkConfirm: t("md.unlinkConfirm"), botSoon: t("md.botSoon"), notLinked: t("md.notLinked"),
          connect: t("md.connect"), open: t("md.openTelegram"), valid: t("md.codeValid"), checkAgain: t("md.checkAgain"),
        }} />
      </section>

      <section className="card space-y-4 p-6 lg:col-span-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white"><Zap size={18} className="text-amber-300" /> {t("md.signals")}</h2>
        <p className="text-xs text-muted">{t("md.signalsNote")}</p>
        {data.signals.length === 0 ? <p className="text-sm text-muted">{t("md.noSignals")}</p> : (
          <ul className="divide-y divide-line">
            {data.signals.map((signal) => (
              <li key={signal.id} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="font-semibold text-white">{signal.symbol} <span className={signal.direction === "buy" ? "text-emerald-300" : "text-rose-300"}>{signal.direction === "buy" ? t("m.buy") : t("m.sell")}</span></span>
                <span className="font-mono text-xs text-slate-300" dir="ltr">ENTRY {fmt(signal.entry)} · SL {fmt(signal.sl)} · TP1 {fmt(signal.tp1)} · TP2 {fmt(signal.tp2)} · TP3 {fmt(signal.tp3)}</span>
                <span className="text-xs text-muted">{t(`m.sig_${signal.status}`)} · {formatDate(signal.created_at, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card space-y-3 p-6 lg:col-span-2">
        <h2 className="font-display text-lg font-bold text-white">{locale === "so" ? "Backtest-ka XAUUSD" : locale === "ar" ? "اختبار XAUUSD" : "XAUUSD Backtesting"}</h2>
        <p className="text-sm text-muted">{locale === "so" ? "Backtest-ka waxaa isticmaali kara dhammaan akoonnada soo galay; subscription looma baahna. Signal live ah waxaa hela oo keliya macaamiisha haysta rukum mashiinka oo firfircoon." : locale === "ar" ? "يمكن لجميع الحسابات المسجلة استخدام الاختبار؛ لا يلزم اشتراك. الإشارات المباشرة للمشتركين النشطين في الآلة فقط." : "Research backtests are available to every signed-in account without a subscription. Live signals remain exclusive to active machine subscribers."}</p>
        <Link href="/dashboard/machine/backtests" className="btn-primary btn-sm">{locale === "so" ? "Fur Backtest" : locale === "ar" ? "افتح الاختبار" : "Open Backtests"}</Link>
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
