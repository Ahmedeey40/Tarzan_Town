"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { createTelegramLink, unlinkTelegram } from "@/app/actions/machine";

export default function TelegramConnect({ linked, username, ready, labels }: { linked: boolean; username: string | null; ready: boolean; labels: Record<string, string> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  if (linked) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-200">{labels.linkedAs} <span className="font-semibold text-white">{username ? `@${username}` : "Telegram"}</span></p>
        <button disabled={pending} onClick={() => { if (window.confirm(labels.unlinkConfirm)) start(async () => { await unlinkTelegram(); router.refresh(); }); }} className="btn-ghost btn-sm">{labels.unlink}</button>
      </div>
    );
  }
  if (!ready) return <p className="text-sm text-muted">{labels.botSoon}</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{labels.notLinked}</p>
      {url ? (
        <div className="space-y-3">
          <a href={url} target="_blank" rel="noopener noreferrer" className="btn-primary"><Send size={16} /> {labels.open}</a>
          <p className="text-xs text-muted">{labels.valid}</p>
          <button onClick={() => router.refresh()} className="btn-ghost btn-sm">{labels.checkAgain}</button>
        </div>
      ) : (
        <button disabled={pending} onClick={() => start(async () => { const result = await createTelegramLink(); if (result.ok && result.url) setUrl(result.url); else setError(result.message); })} className="btn-primary"><Send size={16} /> {labels.connect}</button>
      )}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    </div>
  );
}
