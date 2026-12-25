"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveRow } from "@/app/admin/actions";
import { resourceByKey, type Field } from "@/lib/admin/resources";
import { youtubeId } from "@/lib/admin/sanitize";
import { pick, type Locale } from "@/lib/i18n";
import { I18nInput, IconInput, ImageInput, Toggle, type Labels } from "./inputs";

type Row = Record<string, unknown>;

function startValue(field: Field, row: Row | null) {
  const value = row?.[field.name];
  if (value !== undefined && value !== null) {
    if (field.type === "tags" && Array.isArray(value)) return value.join(", ");
    if (field.type === "datetime") return new Date(String(value)).toISOString().slice(0, 16);
    return value;
  }
  if (field.type === "boolean") return Boolean(field.on);
  if (field.type === "i18n" || field.type === "i18n-long") return {};
  if (field.type === "select") return field.options?.[0]?.value ?? "";
  if (field.type === "icon") return "code";
  return "";
}

const slugify = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

export default function RowForm({ resourceKey, id, row, locale, labels }: { resourceKey: string; id: string; row: Row | null; locale: Locale; labels: Labels }) {
  const resource = resourceByKey(resourceKey)!;
  const router = useRouter();
  const [values, setValues] = useState<Row>(() => Object.fromEntries(resource.fields.map((field) => [field.name, startValue(field, row)])));
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (name: string, value: unknown) => setValues((current) => ({ ...current, [name]: value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    start(async () => {
      const result = await saveRow(resource.key, id, values);
      setState(result);
      if (result.ok && id === "new" && result.id) router.replace(`/admin/${resource.key}/${result.id}`);
      else if (result.ok) router.refresh();
    });
  }

  function input(field: Field) {
    const inputId = `f-${field.name}`;
    const value = values[field.name];
    switch (field.type) {
      case "i18n":
      case "i18n-long":
        return <I18nInput id={inputId} value={value as Record<string, string>} long={field.type === "i18n-long"} max={field.max} onChange={(next) => set(field.name, next)} />;
      case "textarea":
        return <textarea id={inputId} rows={6} maxLength={field.max} required={field.required} value={String(value ?? "")} onChange={(event) => set(field.name, event.target.value)} className="input" />;
      case "image":
        return <ImageInput id={inputId} value={String(value ?? "")} onChange={(next) => set(field.name, next)} folder={resource.key} labels={labels} />;
      case "boolean":
        return <Toggle id={inputId} checked={Boolean(value)} onChange={(next) => set(field.name, next)} label={pick(field.label, locale)} />;
      case "select":
        return (
          <select id={inputId} value={String(value ?? "")} onChange={(event) => set(field.name, event.target.value)} className="input">
            {field.options?.map((option) => <option key={option.value} value={option.value}>{pick(option.label, locale)}</option>)}
          </select>
        );
      case "icon":
        return <IconInput id={inputId} value={String(value ?? "code")} onChange={(next) => set(field.name, next)} />;
      case "number":
      case "price":
        return <input id={inputId} type="number" inputMode="decimal" step={field.type === "price" ? "0.01" : "1"} min={field.min ?? 0} max={field.max} required={field.required} value={String(value ?? "")} onChange={(event) => set(field.name, event.target.value)} className="input max-w-xs" />;
      case "datetime":
        return <input id={inputId} type="datetime-local" required={field.required} value={String(value ?? "")} onChange={(event) => set(field.name, event.target.value)} className="input max-w-xs" />;
      case "youtube": {
        const video = youtubeId(String(value ?? ""));
        return (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input id={inputId} required={field.required} value={String(value ?? "")} onChange={(event) => set(field.name, event.target.value)} placeholder="https://youtube.com/shorts/…" className="input" />
            {video && <img src={`https://i.ytimg.com/vi/${video}/hqdefault.jpg`} alt="" className="h-20 w-36 shrink-0 rounded-lg object-cover" />}
          </div>
        );
      }
      case "slug": {
        const name = values.name as Record<string, string> | undefined;
        return (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id={inputId} required={field.required} value={String(value ?? "")} onChange={(event) => set(field.name, event.target.value)} className="input font-mono" />
            {name?.en && <button type="button" onClick={() => set(field.name, slugify(name.en))} className="btn-ghost btn-sm shrink-0">{labels.makeSlug}</button>}
          </div>
        );
      }
      default:
        return <input id={inputId} required={field.required} maxLength={field.max} inputMode={field.type === "url" ? "url" : undefined} value={String(value ?? "")} onChange={(event) => set(field.name, event.target.value)} className="input" />;
    }
  }

  const hasI18n = resource.fields.some((field) => field.type.startsWith("i18n"));
  return (
    <form onSubmit={submit} className="space-y-6">
      {hasI18n && <p className="notice-info">{labels.translations}</p>}
      <div className="card divide-y divide-line">
        {resource.fields.map((field) => (
          <div key={field.name} className="grid gap-2 p-5 md:grid-cols-[220px_1fr] md:gap-6">
            {field.type === "boolean" ? <span className="hidden md:block" /> : (
              <label htmlFor={`f-${field.name}`} className="text-sm font-medium text-slate-200">
                {pick(field.label, locale)} {field.required && <span className="text-rose-300">*</span>}
                {field.help && <span className="hint block font-normal">{pick(field.help, locale)}</span>}
                {field.type === "i18n-long" && <span className="hint block font-normal">{labels.markdown}</span>}
              </label>
            )}
            <div className="min-w-0">{input(field)}</div>
          </div>
        ))}
      </div>
      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-line bg-ink/90 px-4 py-4 backdrop-blur sm:-mx-8 sm:px-8">
        <button type="submit" disabled={pending} className="btn-primary">{pending ? labels.saving : labels.save}</button>
        <Link href={`/admin/${resource.key}`} className="btn-ghost">{labels.back}</Link>
        {state && <p role="status" className={state.ok ? "text-sm text-emerald-300" : "text-sm text-rose-300"}>{state.message}</p>}
      </div>
    </form>
  );
}
