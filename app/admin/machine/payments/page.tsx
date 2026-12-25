import Link from "next/link";
import { NowPaymentsPanel, PaymentButtons } from "@/components/admin/machine-forms";
import { npApiKey, npIpnSecret, nowpaymentsConfigured, nowpaymentsSandbox } from "@/lib/nowpayments";
import { Empty, PageTitle, Panel, Pill, Table, Td, type Tone } from "@/components/admin/machine-ui";
import { emailsById, machineAdmin } from "@/lib/machine/admin-data";
import { money } from "@/lib/machine/data";
import { twoZones } from "@/lib/machine/time";
import { pick, type Text } from "@/lib/i18n";
import { getT } from "@/lib/locale";

type Payment = { id: string; user_id: string; amount: number; currency: string; reference: string; payer_phone: string | null; status: string; admin_note: string | null; gateway: string | null; gateway_status: string | null; actually_paid: number | null; pay_currency: string | null; created_at: string; plan: { name: Text } | null; method: { name: Text } | null };
const TONE: Record<string, Tone> = { submitted: "warn", verified: "ok", rejected: "bad", refunded: "muted" };
const TABS = ["submitted", "verified", "rejected", "refunded"];

export default async function MachinePayments({ searchParams }: { searchParams: { status?: string } }) {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const status = TABS.includes(searchParams.status ?? "") ? searchParams.status! : "submitted";
  const [{ data }, people] = await Promise.all([
    m.db.from("payments").select("id, user_id, amount, currency, reference, payer_phone, status, admin_note, gateway, gateway_status, actually_paid, pay_currency, created_at, plan:machine_plans(name), method:payment_methods(name)").eq("status", status).order("created_at", { ascending: false }).limit(200),
    emailsById(m.db),
  ]);
  const payments = (data ?? []) as unknown as Payment[];
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.payments")} text={t("m.paymentsNote")} action={<div className="flex gap-2"><Link href="/admin/plans" className="btn-ghost btn-sm">{t("m.plans")}</Link><Link href="/admin/payment-methods" className="btn-ghost btn-sm">{t("m.methods")}</Link></div>} />
      <Panel title={t("m.npTitle")} note={nowpaymentsConfigured() ? undefined : t("m.npNotSet")}>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><p className="text-xs text-muted">{t("m.npKey")}</p><Pill tone={npApiKey() ? "ok" : "bad"}>{npApiKey() ? t("m.present") : t("m.missing")}</Pill></div>
          <div className="space-y-1"><p className="text-xs text-muted">{t("m.npIpn")}</p><Pill tone={npIpnSecret() ? "ok" : "bad"}>{npIpnSecret() ? t("m.present") : t("m.missing")}</Pill></div>
          <div className="space-y-1"><p className="text-xs text-muted">{t("m.npMode")}</p><Pill tone={nowpaymentsSandbox() ? "warn" : "info"}>{nowpaymentsSandbox() ? t("m.npSandbox") : t("m.npLive")}</Pill></div>
        </div>
        <NowPaymentsPanel configured={nowpaymentsConfigured()} autoActivate={m.settings.payments.auto_activate} labels={{ connect: t("m.connectNp"), auto: t("m.autoActivate"), autoNote: t("m.autoActivateNote") }} />
      </Panel>
      <div className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <Link key={tab} href={`/admin/machine/payments?status=${tab}`} className={`rounded-xl border px-3 py-1.5 text-sm ${status === tab ? "border-amber-400/50 bg-amber-400/15 text-white" : "border-line text-slate-400 hover:text-white"}`}>{t(`m.pay_${tab}`)}</Link>
        ))}
      </div>
      <Panel>
        {payments.length === 0 ? <Empty text={t("m.noPayments")} /> : (
          <Table head={[t("m.user"), t("m.plan"), t("m.amount"), t("m.method"), t("m.reference"), t("m.time"), t("admin.status"), ""]}>
            {payments.map((payment) => {
              const person = people.get(payment.user_id);
              return (
                <tr key={payment.id}>
                  <Td><span className="block font-medium text-white">{person?.full_name || "—"}</span><span className="text-xs text-muted">{person?.email}</span></Td>
                  <Td>{pick(payment.plan?.name, locale) || "—"}</Td>
                  <Td className="whitespace-nowrap font-semibold text-white">{money(payment.amount, payment.currency, locale)}</Td>
                  <Td>{pick(payment.method?.name, locale) || "—"}{payment.payer_phone && <span className="block text-xs text-muted" dir="ltr">{payment.payer_phone}</span>}</Td>
                  <Td className="font-mono text-xs" >{payment.reference}</Td>
                  <Td className="whitespace-nowrap text-xs">{twoZones(payment.created_at, zones, locale)}</Td>
                  <Td>
                    <Pill tone={TONE[payment.status]}>{t(`m.pay_${payment.status}`)}</Pill>
                    {payment.gateway && <span className="mt-1 block"><Pill tone={payment.gateway_status === "finished" ? "ok" : "muted"}>{payment.gateway_status === "finished" ? t("m.gwPaid") : `${t("m.gwWaiting")}: ${payment.gateway_status ?? "—"}`}</Pill></span>}
                    {payment.actually_paid !== null && payment.pay_currency && <span className="mt-1 block font-mono text-xs text-muted">{payment.actually_paid} {payment.pay_currency.toUpperCase()}</span>}
                    {payment.admin_note && <span className="mt-1 block text-xs text-muted">{payment.admin_note}</span>}
                  </Td>
                  <Td>{payment.status === "submitted" && <PaymentButtons id={payment.id} labels={{ approve: t("m.approve"), reject: t("m.reject"), confirm: t("m.approveConfirm"), rejectPrompt: t("m.rejectPrompt") }} />}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
    </div>
  );
}
