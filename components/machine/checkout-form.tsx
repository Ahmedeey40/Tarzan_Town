"use client";
import Link from "next/link";
import { useState } from "react";
import { useFormState } from "react-dom";
import { CheckCircle2, Copy } from "lucide-react";
import { startCryptoPayment, submitPayment } from "@/app/actions/machine";
import { Submit } from "@/components/forms/submit";

type Method = { id: string; kind: string; name: string; instructions: string; account_name: string | null; account_number: string | null };

export default function CheckoutForm({ planId, amount, methods, labels }: { planId: string; amount: string; methods: Method[]; labels: Record<string, string> }) {
  const [state, action] = useFormState(submitPayment, null);
  const [methodId, setMethodId] = useState(methods[0]?.id ?? "");
  const [copied, setCopied] = useState(false);
  const [going, setGoing] = useState(false);
  const [cryptoError, setCryptoError] = useState("");
  const method = methods.find((item) => item.id === methodId);
  if (state?.ok) {
    return (
      <div className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto text-emerald-300" size={40} />
        <p role="status" className="text-slate-200">{state.message}</p>
        <Link href="/dashboard/machine" className="btn-primary">{labels.dashboard}</Link>
      </div>
    );
  }
  if (!methods.length) return <p className="text-muted">{labels.noMethods}</p>;
  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="plan" value={planId} />
      <input type="hidden" name="method" value={methodId} />
      <fieldset>
        <legend className="label">{labels.payWith}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {methods.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === methodId} onClick={() => setMethodId(item.id)}
              className={`rounded-xl border px-4 py-3 text-start text-sm font-semibold ${item.id === methodId ? "border-amber-400 bg-amber-400/10 text-white" : "border-line text-slate-300 hover:text-white"}`}>
              {item.name}
            </button>
          ))}
        </div>
      </fieldset>
      {method?.kind === "nowpayments" && (
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-5">
          <p className="font-display text-2xl font-bold text-white">{amount}</p>
          {method.instructions && <p className="whitespace-pre-line text-sm leading-6 text-slate-300">{method.instructions}</p>}
          {cryptoError && <p role="alert" className="notice-error">{cryptoError}</p>}
          <button type="button" disabled={going} className="btn-primary w-full sm:w-auto" onClick={async () => {
            setGoing(true); setCryptoError("");
            const result = await startCryptoPayment(planId, method.id);
            if (result.ok && result.url) window.location.href = result.url;
            else { setCryptoError(result.message); setGoing(false); }
          }}>{going ? labels.redirecting : labels.payCrypto}</button>
        </div>
      )}
      {method && method.kind !== "nowpayments" && (
        <div className="space-y-3 rounded-2xl border border-line bg-surface p-5">
          <p className="text-sm text-muted">{labels.sendTo}</p>
          <p className="font-display text-2xl font-bold text-white">{amount}</p>
          {method.account_number && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-xl text-amber-300" dir="ltr">{method.account_number}</span>
              <button type="button" className="btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(method.account_number ?? ""); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                <Copy size={14} /> {copied ? labels.copied : labels.copy}
              </button>
            </div>
          )}
          {method.account_name && <p className="text-sm text-slate-300">{method.account_name}</p>}
          {method.instructions && <p className="whitespace-pre-line text-sm leading-6 text-slate-300">{method.instructions}</p>}
        </div>
      )}
      {method?.kind !== "nowpayments" && <>
      <p className="text-sm text-muted">{labels.afterPaying}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="label">{labels.reference}</span><input name="reference" required minLength={3} maxLength={80} className="input font-mono" dir="ltr" autoComplete="off" /></label>
        <label className="block"><span className="label">{labels.payerPhone} <span className="text-muted">({labels.optional})</span></span><input name="payer_phone" maxLength={30} inputMode="tel" className="input" dir="ltr" /></label>
      </div>
      {state && !state.ok && <p role="alert" className="notice-error">{state.message}</p>}
      <Submit pending={labels.sending}>{labels.submit}</Submit>
      </>}
    </form>
  );
}
