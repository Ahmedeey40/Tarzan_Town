"use client";
import { safeNext } from "@/lib/safe-next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LogIn, UserPlus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";

type L = Record<string, string>;

/** Only addresses on this site, so a login link cannot send people elsewhere. */
function Password({ label, hint, autoComplete, name = "password" }: { label: string; hint?: string; autoComplete: string; name?: string }) {
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <span className="label">{label}</span>
      <span className="relative block">
        <input name={name} type={show ? "text" : "password"} required minLength={8} maxLength={72} autoComplete={autoComplete} className="input pe-12" dir="ltr" />
        <button type="button" onClick={() => setShow(!show)} className="absolute end-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-white" aria-label={show ? "Hide" : "Show"}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function LoginForm({ labels, next }: { labels: L; next?: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    const { error: failed } = await supabaseBrowser().auth.signInWithPassword({ email: String(form.get("email")).trim(), password: String(form.get("password")) });
    setBusy(false);
    if (failed) return setError(labels.badLogin);
    router.push(safeNext(next));
    router.refresh();
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block"><span className="label">{labels.email}</span><input name="email" type="email" required autoComplete="email" className="input" dir="ltr" /></label>
      <Password label={labels.password} autoComplete="current-password" />
      <div className="flex justify-end"><Link href="/forgot-password" className="text-sm text-primary-300 hover:text-primary-400">{labels.forgot}</Link></div>
      {error && <p role="alert" className="notice-error">{error}</p>}
      <button type="submit" className="btn-primary w-full" disabled={busy}><LogIn size={16} /> {busy ? labels.loading : labels.submit}</button>
    </form>
  );
}

export function RegisterForm({ labels, next }: { labels: L; next?: string }) {
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("full_name")).trim();
    if (name.length < 2) return setState({ ok: false, text: labels.error });
    setBusy(true);
    const { data, error } = await supabaseBrowser().auth.signUp({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
      options: { data: { full_name: name }, emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext(next))}` },
    });
    setBusy(false);
    if (error) return setState({ ok: false, text: /password/i.test(error.message) ? labels.passwordHint : labels.error });
    // With email confirmation on, there is no session until the link is opened.
    if (data.session) window.location.href = safeNext(next);
    else setState({ ok: true, text: labels.checkEmail });
  }
  if (state?.ok) return <p role="status" className="notice-ok">{state.text}</p>;
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block"><span className="label">{labels.fullName}</span><input name="full_name" required minLength={2} maxLength={80} autoComplete="name" className="input" /></label>
      <label className="block"><span className="label">{labels.email}</span><input name="email" type="email" required autoComplete="email" className="input" dir="ltr" /></label>
      <Password label={labels.password} hint={labels.passwordHint} autoComplete="new-password" />
      {state && <p role="alert" className="notice-error">{state.text}</p>}
      <button type="submit" className="btn-primary w-full" disabled={busy}><UserPlus size={16} /> {busy ? labels.loading : labels.submit}</button>
      <p className="text-xs leading-5 text-muted">{labels.agree}</p>
    </form>
  );
}

export function ForgotForm({ labels }: { labels: L }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email")).trim();
    setBusy(true);
    await supabaseBrowser().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback?next=/reset-password` });
    setBusy(false);
    // The same answer whether or not the email has an account.
    setSent(true);
  }
  if (sent) return <p role="status" className="notice-ok">{labels.sent}</p>;
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block"><span className="label">{labels.email}</span><input name="email" type="email" required autoComplete="email" className="input" dir="ltr" /></label>
      <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? labels.loading : labels.submit}</button>
    </form>
  );
}

export function ResetForm({ labels }: { labels: L }) {
  const router = useRouter();
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password"));
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    if (error) return setState({ ok: false, text: labels.error });
    setState({ ok: true, text: labels.done });
    window.setTimeout(() => { router.push("/dashboard"); router.refresh(); }, 1200);
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Password label={labels.password} hint={labels.passwordHint} autoComplete="new-password" />
      {state && <p role="status" className={state.ok ? "notice-ok" : "notice-error"}>{state.text}</p>}
      <button type="submit" className="btn-primary w-full">{labels.submit}</button>
    </form>
  );
}
