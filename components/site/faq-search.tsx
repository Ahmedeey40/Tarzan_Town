"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";

type Faq = { id: string; category: string; question: string; answer: string };

export default function FaqSearch({ faqs, categories, labels }: { faqs: Faq[]; categories: { id: string; label: string }[]; labels: { search: string; all: string; none: string } }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return faqs.filter((faq) => (!category || faq.category === category) && words.every((word) => `${faq.question} ${faq.answer}`.toLowerCase().includes(word)));
  }, [faqs, query, category]);
  return (
    <div className="space-y-6">
      <label className="relative block">
        <span className="sr-only">{labels.search}</span>
        <Search size={18} className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={labels.search} className="input h-14 ps-12 text-base" />
      </label>
      <div className="flex flex-wrap gap-2">
        {[{ id: "", label: labels.all }, ...categories].map((item) => (
          <button key={item.id} type="button" onClick={() => setCategory(item.id)} className={`chip px-4 py-2 text-sm ${category === item.id ? "border-primary-500/60 bg-primary-500/15 text-white" : ""}`}>{item.label}</button>
        ))}
      </div>
      {shown.length ? (
        <div className="space-y-3">
          {shown.map((faq) => (
            <details key={faq.id} className="card group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-white">
                {faq.question}
                <span className="text-primary-300 transition group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <p className="mt-3 text-sm leading-7 text-muted">{faq.answer}</p>
            </details>
          ))}
        </div>
      ) : (
        <p className="card px-6 py-10 text-center text-muted">{labels.none}</p>
      )}
    </div>
  );
}
