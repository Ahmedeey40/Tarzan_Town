"use client";
import { useEffect, useState } from "react";
import { Check, Copy, Link2, MessageCircle, Send, X } from "lucide-react";

export type GalleryTake = { id: string; title: string; prompt: string; image_url: string; author?: string | null };

type Labels = { copyPrompt: string; copied: string; copyLink: string; share: string; close: string; open: string; by: string };

/** Takes grid with a details window: copy the prompt, share on WhatsApp or Telegram, or copy the link (#id). */
export default function TakeGallery({ takes, labels }: { takes: GalleryTake[]; labels: Labels }) {
  const [open, setOpen] = useState<GalleryTake | null>(null);
  const [copied, setCopied] = useState<"prompt" | "link" | null>(null);

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) setOpen(takes.find((take) => take.id === id) ?? null);
  }, [takes]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function show(take: GalleryTake) {
    setOpen(take);
    setCopied(null);
    history.replaceState(null, "", `#${take.id}`);
  }
  function close() {
    setOpen(null);
    history.replaceState(null, "", window.location.pathname);
  }
  async function copy(kind: "prompt" | "link") {
    if (!open) return;
    await navigator.clipboard.writeText(kind === "prompt" ? open.prompt : `${window.location.origin}/takes#${open.id}`).catch(() => null);
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 1800);
  }
  const link = open ? `${typeof window === "undefined" ? "" : window.location.origin}/takes#${open.id}` : "";

  return (
    <>
      <div className="columns-1 gap-5 sm:columns-2 lg:columns-3 [&>*]:mb-5">
        {takes.map((take) => (
          <button key={take.id} type="button" onClick={() => show(take)} className="card card-hover group block w-full break-inside-avoid overflow-hidden text-start">
            <img src={take.image_url} alt={take.title} loading="lazy" className="w-full object-cover transition duration-500 group-hover:scale-[1.02]" />
            <div className="p-4">
              <h3 className="font-semibold text-white">{take.title}</h3>
              <p className="mt-1 line-clamp-2 text-sm text-muted">{take.prompt}</p>
            </div>
          </button>
        ))}
      </div>

      {open && (
        <div role="dialog" aria-modal="true" aria-label={open.title} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur" onClick={close}>
          <div className="card relative grid max-h-[92vh] w-full max-w-5xl overflow-hidden md:grid-cols-2" onClick={(event) => event.stopPropagation()}>
            <button type="button" onClick={close} aria-label={labels.close} className="absolute end-3 top-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-ink/80 text-white hover:bg-ink"><X size={18} /></button>
            <div className="bg-surface"><img src={open.image_url} alt={open.title} className="h-full max-h-[50vh] w-full object-contain md:max-h-[92vh]" /></div>
            <div className="flex flex-col gap-4 overflow-y-auto p-6">
              <h2 className="pe-10 font-display text-xl font-bold text-white">{open.title}</h2>
              {open.author && <p className="text-xs text-muted">{labels.by} {open.author}</p>}
              <p className="whitespace-pre-line rounded-xl border border-line bg-surface p-4 text-sm leading-7 text-slate-300">{open.prompt}</p>
              <div className="mt-auto grid gap-2 sm:grid-cols-2">
                <button type="button" className="btn-primary" onClick={() => copy("prompt")}>{copied === "prompt" ? <Check size={16} /> : <Copy size={16} />} {copied === "prompt" ? labels.copied : labels.copyPrompt}</button>
                <button type="button" className="btn-ghost" onClick={() => copy("link")}>{copied === "link" ? <Check size={16} /> : <Link2 size={16} />} {copied === "link" ? labels.copied : labels.copyLink}</button>
                <a className="btn-ghost" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`${open.title} — ${link}`)}`}><MessageCircle size={16} /> WhatsApp</a>
                <a className="btn-ghost" target="_blank" rel="noopener noreferrer" href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(open.title)}`}><Send size={16} /> Telegram</a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
