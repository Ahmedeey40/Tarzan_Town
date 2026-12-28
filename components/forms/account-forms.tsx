"use client";
import { useFormState } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { submitTake, submitTestimonial, updateProfile } from "@/app/actions/public";
import Avatar from "@/components/site/avatar";
import { uploadImage } from "@/lib/upload";
import { Notice, Submit } from "./submit";

type L = Record<string, string>;

function useUpload(folder: string, labels: L) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function pick(file?: File | null) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      setUrl(await uploadImage(file, "uploads", folder));
    } catch {
      setError(labels.imageRules);
    }
    setBusy(false);
  }
  return { url, setUrl, busy, error, pick };
}

export function ProfileForm({ userId, profile, labels }: { userId: string; profile: { full_name: string; bio: string | null; avatar_url: string | null; is_public: boolean }; labels: L }) {
  const [state, action] = useFormState(updateProfile, null);
  const upload = useUpload(`${userId}/avatar`, labels);
  useEffect(() => { upload.setUrl(profile.avatar_url ?? ""); }, [profile.avatar_url]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form action={action} className="space-y-5">
      <div className="flex items-center gap-5">
        <Avatar name={profile.full_name} url={upload.url || null} size={72} />
        <label className="btn-ghost cursor-pointer">
          <ImagePlus size={16} /> {upload.busy ? labels.uploading : labels.upload}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => upload.pick(event.target.files?.[0])} />
        </label>
      </div>
      <p className="hint">{labels.imageRules}</p>
      {upload.error && <p className="notice-error">{upload.error}</p>}
      <input type="hidden" name="avatar_url" value={upload.url} />
      <label className="block"><span className="label">{labels.fullName}</span><input name="full_name" required minLength={2} maxLength={80} defaultValue={profile.full_name} className="input" /></label>
      <label className="block"><span className="label">{labels.bio} <span className="text-muted">({labels.optional})</span></span><textarea name="bio" maxLength={500} rows={3} defaultValue={profile.bio ?? ""} className="input" /></label>
      <label className="flex items-center gap-3 text-sm text-slate-300"><input type="checkbox" name="is_public" defaultChecked={profile.is_public} className="h-4 w-4 accent-primary-500" /> {labels.publicProfile}</label>
      <Notice state={state} />
      <Submit pending={labels.saving}>{labels.save}</Submit>
    </form>
  );
}

export function TakeForm({ userId, labels }: { userId: string; labels: L }) {
  const [state, action] = useFormState(submitTake, null);
  const upload = useUpload(`${userId}/takes`, labels);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) { form.current?.reset(); upload.setUrl(""); } }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form ref={form} action={action} className="space-y-4">
      <label className="flex aspect-video cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed border-line bg-surface text-sm text-muted hover:border-primary-500/50">
        {upload.url ? <img src={upload.url} alt="" className="h-full w-full object-cover" /> : <><ImagePlus size={26} /> {upload.busy ? labels.uploading : labels.upload}<span className="text-xs">{labels.imageRules}</span></>}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => upload.pick(event.target.files?.[0])} />
      </label>
      {upload.error && <p className="notice-error">{upload.error}</p>}
      <input type="hidden" name="image_url" value={upload.url} />
      <label className="block"><span className="label">{labels.title}</span><input name="title" required minLength={2} maxLength={120} className="input" /></label>
      <label className="block"><span className="label">{labels.prompt}</span><textarea name="prompt" required minLength={10} maxLength={3000} rows={5} className="input" /></label>
      <Notice state={state} />
      <Submit pending={labels.sending}>{labels.send}</Submit>
    </form>
  );
}

export function ReviewForm({ name, labels, products = [], product = "" }: { name: string; labels: L; products?: { id: string; name: string }[]; product?: string }) {
  const [state, action] = useFormState(submitTestimonial, null);
  const [rating, setRating] = useState(5);
  if (state?.ok) return <p role="status" className="notice-ok">{state.message}</p>;
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="label">{labels.name}</span><input name="name" required minLength={2} maxLength={60} defaultValue={name} className="input" /></label>
        <label className="block"><span className="label">{labels.role} <span className="text-muted">({labels.optional})</span></span><input name="role" maxLength={60} className="input" /></label>
      </div>
      {products.length > 0 && (
        <label className="block"><span className="label">{labels.product ?? "Product"}</span>
          <select name="product_id" defaultValue={product} className="input">
            <option value="">—</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <fieldset>
        <legend className="label">{labels.rating}</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((value) => (
            <button key={value} type="button" onClick={() => setRating(value)} aria-label={`${value}/5`} aria-pressed={rating === value} className={`text-2xl ${value <= rating ? "text-amber-300" : "text-slate-600"}`}>★</button>
          ))}
        </div>
        <input type="hidden" name="rating" value={rating} />
      </fieldset>
      <label className="block"><span className="label">{labels.review}</span><textarea name="body" required minLength={10} maxLength={600} rows={4} className="input" /></label>
      <Notice state={state} />
      <Submit pending={labels.sending}>{labels.send}</Submit>
    </form>
  );
}
