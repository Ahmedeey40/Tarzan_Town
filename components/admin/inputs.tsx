"use client";
import { useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { ICONS } from "@/lib/icons";
import { ICON_NAMES } from "@/lib/icon-names";
import { LOCALES, type Locale } from "@/lib/i18n";
import { uploadImage } from "@/lib/upload";

export type Labels = Record<string, string>;
const LANG: Record<Locale, string> = { en: "English", so: "Soomaali", ar: "العربية" };

type I18nValue = Partial<Record<Locale, string>>;

export function I18nInput({ value, onChange, long, max, id }: { value: I18nValue | null | undefined; onChange: (value: I18nValue) => void; long?: boolean; max?: number; id: string }) {
  const current = value ?? {};
  const [tab, setTab] = useState<Locale>("en");
  if (!long) {
    return (
      <div className="space-y-2">
        {LOCALES.map((code) => (
          <div key={code} className="flex items-stretch overflow-hidden rounded-xl border border-line bg-surface focus-within:border-primary-400">
            <span className="grid w-12 shrink-0 place-items-center border-e border-line text-[11px] font-semibold uppercase text-muted">{code}</span>
            <input id={code === "en" ? id : undefined} aria-label={LANG[code]} dir={code === "ar" ? "rtl" : "ltr"} maxLength={max} value={current[code] ?? ""}
              onChange={(event) => onChange({ ...current, [code]: event.target.value })}
              className="w-full bg-transparent px-3 py-2.5 text-sm text-slate-100 focus:outline-none" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div role="tablist" className="flex border-b border-line">
        {LOCALES.map((code) => (
          <button key={code} type="button" role="tab" aria-selected={tab === code} onClick={() => setTab(code)}
            className={`px-4 py-2 text-xs font-semibold ${tab === code ? "bg-primary-500/15 text-white" : "text-muted hover:text-white"}`}>
            {LANG[code]} {current[code]?.trim() ? "✓" : ""}
          </button>
        ))}
      </div>
      <textarea id={id} aria-label={LANG[tab]} dir={tab === "ar" ? "rtl" : "ltr"} rows={10} maxLength={max} value={current[tab] ?? ""}
        onChange={(event) => onChange({ ...current, [tab]: event.target.value })}
        className="block w-full resize-y bg-transparent px-4 py-3 font-mono text-[13px] leading-6 text-slate-100 focus:outline-none" />
    </div>
  );
}

export function ImageInput({ value, onChange, folder, labels, id }: { value: string; onChange: (value: string) => void; folder: string; labels: Labels; id: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function pick(file?: File | null) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      onChange(await uploadImage(file, "media", folder));
    } catch {
      setError(labels.imageRules);
    }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <div className="relative grid h-28 w-full shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-line bg-surface sm:w-44">
        {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="text-muted" size={24} />}
        {value && (
          <button type="button" onClick={() => onChange("")} aria-label={labels.remove} className="absolute end-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-lg bg-ink/80 text-slate-200 hover:text-white"><X size={14} /></button>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <label className="btn-ghost btn-sm cursor-pointer">
          <ImagePlus size={14} /> {busy ? labels.uploading : labels.upload}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(event) => pick(event.target.files?.[0])} />
        </label>
        <input id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder={labels.pasteLink} inputMode="url" className="input py-2.5" />
        {error && <p className="text-xs text-rose-300">{error}</p>}
      </div>
    </div>
  );
}

export function IconInput({ value, onChange, id }: { value: string; onChange: (value: string) => void; id: string }) {
  return (
    <div id={id} role="radiogroup" className="flex flex-wrap gap-2">
      {ICON_NAMES.map((name) => {
        const Icon = ICONS[name];
        return (
          <button key={name} type="button" role="radio" aria-checked={value === name} aria-label={name} title={name} onClick={() => onChange(name)}
            className={`grid h-10 w-10 place-items-center rounded-xl border ${value === name ? "border-primary-400 bg-primary-500/20 text-white" : "border-line text-muted hover:text-white"}`}>
            {Icon && <Icon size={18} />}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label, id }: { checked: boolean; onChange: (value: boolean) => void; label: string; id: string }) {
  return (
    <button id={id} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="inline-flex items-center gap-3 text-sm text-slate-200">
      <span className={`relative h-6 w-11 rounded-full transition ${checked ? "bg-primary-500" : "bg-slate-700"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${checked ? "start-[22px]" : "start-0.5"}`} />
      </span>
      {label}
    </button>
  );
}
