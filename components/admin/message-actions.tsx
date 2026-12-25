"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Archive, Check, Mail, Trash2 } from "lucide-react";
import { deleteMessage, setMessageStatus } from "@/app/admin/actions";

export default function MessageActions({ id, status, email, subject, labels }: { id: string; status: string; email: string; subject: string; labels: Record<"read" | "archive" | "reply" | "delete" | "confirm", string> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (job: () => Promise<{ ok: boolean; message: string }>) => start(async () => { const result = await job(); if (!result.ok) alert(result.message); router.refresh(); });
  const mail = `mailto:${email}${subject ? `?subject=${encodeURIComponent(`Re: ${subject}`)}` : ""}`;
  return (
    <div className="flex flex-wrap gap-2">
      <a href={mail} onClick={() => { if (status === "new") run(() => setMessageStatus(id, "read")); }} className="btn-primary btn-sm"><Mail size={14} /> {labels.reply}</a>
      {status === "new" && <button disabled={pending} onClick={() => run(() => setMessageStatus(id, "read"))} className="btn-ghost btn-sm"><Check size={14} /> {labels.read}</button>}
      {status !== "archived" && <button disabled={pending} onClick={() => run(() => setMessageStatus(id, "archived"))} className="btn-ghost btn-sm"><Archive size={14} /> {labels.archive}</button>}
      <button disabled={pending} onClick={() => { if (window.confirm(labels.confirm)) run(() => deleteMessage(id)); }} className="btn-danger btn-sm"><Trash2 size={14} /> {labels.delete}</button>
    </div>
  );
}
