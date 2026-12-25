"use client";
import { useFormState } from "react-dom";
import { useEffect, useRef } from "react";
import { Send } from "lucide-react";
import { sendMessage } from "@/app/actions/public";
import { Notice, Submit } from "./submit";

type Labels = Record<"name" | "email" | "subject" | "message" | "send" | "sending" | "optional", string>;

export default function ContactForm({ labels, defaults }: { labels: Labels; defaults?: { name?: string; email?: string } }) {
  const [state, action] = useFormState(sendMessage, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="label">{labels.name}</span><input name="name" required minLength={2} maxLength={80} defaultValue={defaults?.name} className="input" autoComplete="name" /></label>
        <label className="block"><span className="label">{labels.email}</span><input name="email" type="email" required maxLength={160} defaultValue={defaults?.email} className="input" autoComplete="email" dir="ltr" /></label>
      </div>
      <label className="block"><span className="label">{labels.subject} <span className="text-muted">({labels.optional})</span></span><input name="subject" maxLength={120} className="input" /></label>
      <label className="block"><span className="label">{labels.message}</span><textarea name="body" required minLength={10} maxLength={4000} rows={6} className="input" /></label>
      {/* Left empty by people; bots fill it. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      <Notice state={state} />
      <Submit pending={labels.sending}><Send size={16} /> {labels.send}</Submit>
    </form>
  );
}
