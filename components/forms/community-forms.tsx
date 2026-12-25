"use client";
import { useFormState } from "react-dom";
import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { createComment, createPost, deleteOwn } from "@/app/actions/public";
import { Notice, Submit } from "./submit";

export function PostForm({ labels }: { labels: Record<"title" | "body" | "post" | "sending", string> }) {
  const [state, action] = useFormState(createPost, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="card space-y-4 p-6">
      <input name="title" required minLength={4} maxLength={140} placeholder={labels.title} className="input" />
      <textarea name="body" required minLength={10} maxLength={5000} rows={4} placeholder={labels.body} className="input" />
      <Notice state={state && !state.ok ? state : null} />
      <Submit pending={labels.sending}>{labels.post}</Submit>
    </form>
  );
}

export function CommentForm({ postId, labels }: { postId: string; labels: Record<"placeholder" | "reply" | "sending", string> }) {
  const [state, action] = useFormState(createComment, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="space-y-3">
      <input type="hidden" name="post_id" value={postId} />
      <textarea name="body" required minLength={2} maxLength={2000} rows={3} placeholder={labels.placeholder} className="input" />
      <Notice state={state && !state.ok ? state : null} />
      <Submit pending={labels.sending} className="btn-primary btn-sm">{labels.reply}</Submit>
    </form>
  );
}

export function DeleteOwn({ kind, id, label, confirm, after }: { kind: "posts" | "comments" | "takes"; id: string; label: string; confirm: string; after?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn-danger btn-sm"
      disabled={pending}
      onClick={() => window.confirm(confirm) && start(async () => { const result = await deleteOwn(kind, id); if (result.ok) { if (after) router.push(after); router.refresh(); } })}
    >
      <Trash2 size={14} /> {label}
    </button>
  );
}
