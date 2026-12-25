import type { Field, Resource } from "./resources";
import { LOCALES } from "../i18n";
import { ICON_NAMES } from "../icon-names";

/** Turns what the admin typed into a row the table accepts. Unknown fields are dropped. */
export type Clean = { ok: true; row: Record<string, unknown> } | { ok: false; field: string };

const str = (value: unknown) => (typeof value === "string" ? value.trim() : value === null || value === undefined ? "" : String(value).trim());

export function cleanLink(value: string) {
  if (!value) return "";
  if (value.startsWith("/") && !value.startsWith("//")) return value.slice(0, 500);
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
}

export function youtubeId(value: string) {
  const text = value.trim();
  if (/^[A-Za-z0-9_-]{6,20}$/.test(text)) return text;
  const match = /(?:youtu\.be\/|v=|shorts\/|embed\/)([A-Za-z0-9_-]{6,20})/.exec(text);
  return match?.[1] ?? null;
}

function cleanField(field: Field, raw: unknown): { ok: boolean; value?: unknown } {
  const max = field.max ?? (field.type === "textarea" ? 5000 : field.type === "i18n-long" ? 20000 : 300);
  switch (field.type) {
    case "text":
    case "textarea": {
      const value = str(raw).slice(0, max);
      if (field.required && !value) return { ok: false };
      return { ok: true, value: value || null };
    }
    case "i18n":
    case "i18n-long": {
      const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const value: Record<string, string> = {};
      for (const code of LOCALES) value[code] = str(source[code]).slice(0, max);
      if (field.required && !LOCALES.some((code) => value[code])) return { ok: false };
      return { ok: true, value };
    }
    case "url":
    case "image": {
      const value = cleanLink(str(raw));
      if (value === null || (field.required && !value)) return { ok: false };
      if (field.absolute && value && !/^https?:\/\//.test(value)) return { ok: false };
      return { ok: true, value: value || null };
    }
    case "number":
    case "price": {
      const text = str(raw);
      if (!text) return field.required ? { ok: false } : { ok: true, value: field.fallback ?? null };
      const value = Number(text);
      if (!Number.isFinite(value)) return { ok: false };
      if (field.type === "number" && !Number.isInteger(value)) return { ok: false };
      if (field.type === "price" && value < 0) return { ok: false };
      if (field.min !== undefined && value < field.min) return { ok: false };
      if (field.max !== undefined && field.type === "number" && value > field.max) return { ok: false };
      return { ok: true, value: field.type === "price" ? Math.round(value * 100) / 100 : value };
    }
    case "boolean":
      return { ok: true, value: raw === true || raw === "true" || raw === "on" };
    case "select": {
      const value = str(raw);
      if (!value) return field.required ? { ok: false } : { ok: true, value: field.options?.[0]?.value ?? null };
      return field.options?.some((option) => option.value === value) ? { ok: true, value } : { ok: false };
    }
    case "icon": {
      const value = str(raw);
      return { ok: true, value: ICON_NAMES.includes(value) ? value : "code" };
    }
    case "tags": {
      const list = (Array.isArray(raw) ? raw : str(raw).split(",")).map((item) => str(item).slice(0, 30)).filter(Boolean);
      return { ok: true, value: Array.from(new Set(list)).slice(0, 12) };
    }
    case "youtube": {
      const value = youtubeId(str(raw));
      return value ? { ok: true, value } : { ok: false };
    }
    case "datetime": {
      // "2026-12-26T13:30" typed in the admin is UTC.
      const text = str(raw);
      if (!text) return field.required ? { ok: false } : { ok: true, value: null };
      const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`);
      return Number.isNaN(date.getTime()) ? { ok: false } : { ok: true, value: date.toISOString() };
    }
    case "slug": {
      const value = str(raw).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
      return value ? { ok: true, value } : { ok: false };
    }
  }
}

export function cleanRow(resource: Resource, input: Record<string, unknown>, onlyGiven = false): Clean {
  const row: Record<string, unknown> = {};
  for (const field of resource.fields) {
    if (onlyGiven && !(field.name in input)) continue;
    const result = cleanField(field, input[field.name]);
    if (!result.ok) return { ok: false, field: field.name };
    row[field.name] = result.value;
  }
  return { ok: true, row };
}
