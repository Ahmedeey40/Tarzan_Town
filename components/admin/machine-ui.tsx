import type { ReactNode } from "react";

/** Small building blocks for the Trading Machine pages (server-safe). */
export function PageTitle({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">XAUUSD</p>
        <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">{title}</h1>
        {text && <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">{text}</p>}
      </div>
      {action}
    </div>
  );
}

export function Panel({ title, note, children, id }: { title?: string; note?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="card scroll-mt-24 overflow-hidden">
      {title && (
        <div className="border-b border-line px-5 py-4 sm:px-6">
          <h2 className="font-display text-base font-bold text-white sm:text-lg">{title}</h2>
          {note && <p className="mt-1 text-xs leading-5 text-muted">{note}</p>}
        </div>
      )}
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

const TONES = {
  ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
  warn: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  bad: "border-rose-500/40 bg-rose-500/10 text-rose-200",
  muted: "border-line bg-white/[0.04] text-slate-300",
  info: "border-primary-500/40 bg-primary-500/10 text-primary-300",
};
export type Tone = keyof typeof TONES;

export function Pill({ tone = "muted", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}

export function Stat({ label, value, tone = "muted", hint }: { label: string; value: ReactNode; tone?: Tone; hint?: string }) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="text-xs text-muted">{label}</p>
      <div className="mt-2 font-display text-xl font-bold text-white"><Pill tone={tone}>{value}</Pill></div>
      {hint && <p className="mt-2 text-xs leading-5 text-muted">{hint}</p>}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">{text}</p>;
}

/** A table that scrolls sideways on phones instead of breaking the page. */
export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="-mx-5 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[640px] text-start text-sm">
        <thead>
          <tr className="border-b border-line text-xs uppercase tracking-wider text-muted">
            {head.map((cell) => <th key={cell} className="px-3 py-2 text-start font-semibold first:ps-5 sm:first:ps-3">{cell}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export const Td = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <td className={`px-3 py-3 align-top text-slate-300 first:ps-5 sm:first:ps-3 ${className}`}>{children}</td>
);
