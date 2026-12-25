"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { saveSetting } from "@/app/admin/actions";
import { pick, type Locale } from "@/lib/i18n";
import type { SettingSection, SettingSpec } from "@/lib/admin/settings-sections";
import { I18nInput, IconInput, ImageInput, type Labels } from "./inputs";

type Spec = SettingSpec;
type Section = SettingSection;
type Value = Record<string, unknown>;

function FieldInput({ spec, value, onChange, locale, labels, id }: { spec: Spec; value: unknown; onChange: (value: unknown) => void; locale: Locale; labels: Labels; id: string }) {
  switch (spec.type) {
    case "i18n":
    case "i18n-long":
      return <I18nInput id={id} value={value as Record<string, string>} long={spec.type === "i18n-long"} max={spec.max} onChange={onChange} />;
    case "image":
      return <ImageInput id={id} value={String(value ?? "")} onChange={onChange} folder="site" labels={labels} />;
    case "icon":
      return <IconInput id={id} value={String(value ?? "code")} onChange={onChange} />;
    case "badges":
      return <input id={id} value={Array.isArray(value) ? value.join(", ") : String(value ?? "")} onChange={(event) => onChange(event.target.value.split(",").map((item) => item.trimStart()).slice(0, 3))} className="input" />;
    case "number":
      return <input id={id} type="number" inputMode="numeric" value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} className="input max-w-xs" />;
    case "list": {
      const items = (Array.isArray(value) ? value : []) as Value[];
      const update = (next: Value[]) => onChange(next);
      return (
        <div className="space-y-3">
          {items.map((item, index) => (
            <div key={index} className="rounded-xl border border-line bg-surface/60 p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-muted">#{index + 1}</span>
                <div className="flex gap-1">
                  <button type="button" disabled={index === 0} onClick={() => { const next = [...items]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; update(next); }} className="btn-ghost btn-sm" aria-label="Up"><ArrowUp size={14} /></button>
                  <button type="button" disabled={index === items.length - 1} onClick={() => { const next = [...items]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; update(next); }} className="btn-ghost btn-sm" aria-label="Down"><ArrowDown size={14} /></button>
                  <button type="button" onClick={() => update(items.filter((_, i) => i !== index))} className="btn-danger btn-sm" aria-label={labels.remove}><Trash2 size={14} /></button>
                </div>
              </div>
              <div className="space-y-3">
                {spec.item?.map((sub) => (
                  <div key={sub.name}>
                    <label htmlFor={`${id}-${index}-${sub.name}`} className="label text-xs">{pick(sub.label, locale)}</label>
                    <FieldInput spec={sub} id={`${id}-${index}-${sub.name}`} value={item[sub.name]} locale={locale} labels={labels} onChange={(next) => update(items.map((row, i) => (i === index ? { ...row, [sub.name]: next } : row)))} />
                  </div>
                ))}
              </div>
            </div>
          ))}
          {items.length < (spec.limit ?? 10) && (
            <button type="button" onClick={() => update([...items, structuredClone(spec.empty ?? {})])} className="btn-ghost btn-sm"><Plus size={14} /> {labels.addRow}</button>
          )}
        </div>
      );
    }
    default:
      return <input id={id} type={spec.type === "email" ? "email" : "text"} inputMode={spec.type === "url" ? "url" : undefined} maxLength={spec.max} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} className="input" />;
  }
}

function clean(section: Section, value: Value) {
  const out: Value = { ...value };
  for (const spec of section.fields) {
    if (spec.type === "badges") out[spec.name] = ((value[spec.name] as string[]) ?? []).map((item) => item.trim()).filter(Boolean);
  }
  return out;
}

function SectionForm({ section, initial, locale, labels }: { section: Section; initial: Value; locale: Locale; labels: Labels }) {
  const router = useRouter();
  const [value, setValue] = useState<Value>(initial ?? {});
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form id={section.key} onSubmit={(event) => { event.preventDefault(); start(async () => { const result = await saveSetting(section.key, clean(section, value)); setState(result); if (result.ok) router.refresh(); }); }}
      className="card scroll-mt-24 overflow-hidden">
      <div className="border-b border-line px-6 py-4">
        <h2 className="font-display text-lg font-bold text-white">{section.title}</h2>
        {section.note && <p className="mt-1 text-xs text-muted">{section.note}</p>}
      </div>
      <div className="divide-y divide-line">
        {section.fields.map((spec) => (
          <div key={spec.name} className="grid gap-2 px-6 py-4 md:grid-cols-[220px_1fr] md:gap-6">
            <label htmlFor={`${section.key}-${spec.name}`} className="text-sm font-medium text-slate-200">{pick(spec.label, locale)}</label>
            <div className="min-w-0"><FieldInput spec={spec} id={`${section.key}-${spec.name}`} value={value[spec.name]} locale={locale} labels={labels} onChange={(next) => setValue((current) => ({ ...current, [spec.name]: next }))} /></div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-surface/50 px-6 py-4">
        <button type="submit" disabled={pending} className="btn-primary btn-sm">{pending ? labels.saving : labels.save}</button>
        {state && <p role="status" className={state.ok ? "text-sm text-emerald-300" : "text-sm text-rose-300"}>{state.message}</p>}
      </div>
    </form>
  );
}

export default function SettingsEditor({ sections, settings, locale, labels }: { sections: Section[]; settings: Record<string, Value>; locale: Locale; labels: Labels }) {
  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap gap-2">
        {sections.map((section) => <a key={section.key} href={`#${section.key}`} className="chip hover:text-white">{section.title}</a>)}
      </nav>
      {sections.map((section) => <SectionForm key={section.key} section={section} initial={settings[section.key] ?? {}} locale={locale} labels={labels} />)}
    </div>
  );
}
