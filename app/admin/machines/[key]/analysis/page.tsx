import { notFound } from "next/navigation";
import { Empty, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { ZONES } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";
import { newsPolarity, newsTier, parseFigure } from "@/lib/machine/news";
import { twoZones } from "@/lib/machine/time";

export const dynamic = "force-dynamic";

type Print = { name: string; scheduled_at: string; actual: string | null; forecast: string | null; previous: string | null; revised_previous: string | null; source: string | null; published_at: string | null };

/** Machine 3: the latest published figure of every tier 1-2 USD release, what it says against forecast and previous,
 * and its typical (not guaranteed) reading for USD, gold and BTC. Computed from stored data only. */
export default async function NewsAnalysis({ params }: { params: { key: string } }) {
  if (params.key !== "news") notFound();
  const { locale } = getT();
  const w = machineWords(locale);
  const so = locale === "so";
  const admin = await adminDb();
  if (!admin) return null;
  const { data } = await admin.db.from("news_events").select("name,scheduled_at,actual,forecast,previous,revised_previous,source,published_at")
    .eq("country", "USD").not("actual", "is", null).lte("scheduled_at", new Date().toISOString()).order("scheduled_at", { ascending: false }).limit(400);
  const latest = new Map<string, Print>();
  for (const p of (data ?? []) as Print[]) if (newsTier(p.name) <= 2 && !latest.has(p.name)) latest.set(p.name, p);
  const rows = [...latest.values()].sort((a, b) => newsTier(a.name) - newsTier(b.name) || a.name.localeCompare(b.name));
  const reading = (p: Print) => {
    const a = parseFigure(p.actual), f = parseFigure(p.forecast), prev = parseFigure(p.revised_previous ?? p.previous);
    const vsF = a !== null && f !== null ? Math.sign(a - f) * newsPolarity(p.name) : null;
    const trend = a !== null && prev !== null ? Math.sign(a - prev) * newsPolarity(p.name) : null;
    const usd = vsF === 1 ? (so ? "USD xoog (hawkish)" : "USD-positive (hawkish)") : vsF === -1 ? (so ? "USD daciif (dovish)" : "USD-negative (dovish)") : so ? "la filayey" : "as expected";
    const assets = vsF === 1 ? (so ? "dahab ↓ · BTC ↓ (caadi ahaan)" : "gold ↓ · BTC ↓ (typically)") : vsF === -1 ? (so ? "dahab ↑ · BTC ↑ (caadi ahaan)" : "gold ↑ · BTC ↑ (typically)") : "—";
    return { usd, assets, trend: trend === 1 ? "↑" : trend === -1 ? "↓" : "→", tone: (vsF === 1 ? "info" : vsF === -1 ? "warn" : "muted") as "info" | "warn" | "muted" };
  };
  return (
    <div className="space-y-6">
      <Panel title={w.economy} note={so ? "Xog kaydsan oo kaliya (BiQuote / Forex Factory calendar). Akhriska waa sida caadiga ah suuqu u fasirto, ma aha saadaal." : "Stored data only (BiQuote / Forex Factory calendar). The reading is the usual market interpretation, not a forecast."}>
        {rows.length === 0 ? <Empty text={w.noEvents} /> : (
          <Table head={[w.event, w.actual, w.forecast, w.previous, "Trend", w.reading, w.freshness]}>
            {rows.map((p) => {
              const r = reading(p);
              return (
                <tr key={p.name}>
                  <Td className="font-medium text-white">{p.name}</Td>
                  <Td>{p.actual}</Td><Td>{p.forecast ?? "—"}</Td><Td>{p.revised_previous ? `${p.previous} → ${p.revised_previous}` : p.previous ?? "—"}</Td>
                  <Td>{r.trend}</Td>
                  <Td><Pill tone={r.tone}>{r.usd}</Pill><p className="mt-1 text-xs text-muted">{r.assets}</p></Td>
                  <Td className="whitespace-nowrap text-xs">{twoZones(p.published_at ?? p.scheduled_at, ZONES, locale)}<p className="text-muted">{p.source}</p></Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
      <Panel title={so ? "Sida dahabka iyo BTC ay ugu jilicsan yihiin xogta" : "How gold and BTC are sensitive to the data"}>
        <ul className="list-disc space-y-2 ps-5 text-sm leading-6 text-slate-300">
          {(so ? [
            "Sicir-bararka (CPI, PCE, PPI) oo ka sarreeya forecast-ka: waxay kordhisaa fursadda Fed-ku inuu dulsaarka sare u qaado → USD iyo yields way kacaan → dahabku caadi ahaan wuu dhacaa.",
            "Shaqada (NFP, mushaharka) oo xoog leh: isla saameyn hawkish ah. Shaqo la'aanta iyo claims oo kordha: saameyn dovish ah.",
            "BTC wuxuu u nugul yahay liquidity iyo risk sentiment: dulsaar sare / USD xoog → caadi ahaan cadaadis BTC.",
            "Falcelinta dhabta ah inta badan way ka duwanaan kartaa: positioning, revisions iyo filashada Fed-ka ayaa go'aamiya. Sidaas darteed mashiinku wuxuu cabbiraa falcelinta, ma qiyaaso.",
          ] : [
            "Inflation (CPI, PCE, PPI) above forecast raises the odds of tighter Fed policy → USD and yields up → gold usually down.",
            "Strong employment (NFP, wages): same hawkish effect. Rising unemployment or claims: dovish.",
            "BTC reacts to liquidity and risk sentiment: higher rates / a stronger USD usually weigh on BTC.",
            "The real reaction often differs: positioning, revisions and Fed expectations decide it. The machine measures the reaction instead of assuming it.",
          ]).map((t) => <li key={t}>{t}</li>)}
        </ul>
      </Panel>
    </div>
  );
}
