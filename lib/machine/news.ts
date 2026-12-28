/** Machine 3 event importance, the same rule as the machine's news monitor (supabase/functions/machine/lib/news_monitor.ts). */
export function newsTier(name: string): 1 | 2 | 3 {
  const n = name.toLowerCase();
  if (/\bcpi\b|consumer price|nonfarm payrolls|non-farm|interest rate decision|fomc statement|fomc press|core pce|pce price/.test(n)) return 1;
  if (/unemployment rate|average hourly earnings|gdp|\bppi\b|producer price|retail sales|ism |jolts/.test(n)) return 2;
  return 3;
}

export const NEWS_TIER: Record<1 | 2 | 3, string> = { 1: "TIER 1", 2: "TIER 2", 3: "TIER 3" };

/** +1 when a higher figure is the stronger (USD-positive) reading, -1 when higher is weaker (unemployment, claims). */
export const newsPolarity = (name: string): 1 | -1 => (/unemployment|jobless|claims/i.test(name) ? -1 : 1);

export function parseFigure(text: string | null | undefined): number | null {
  if (text == null) return null;
  const m = String(text).trim().replace(/,/g, "").match(/^([-+]?\d*\.?\d+)\s*([kmbt%]?)/i);
  if (!m) return null;
  const scale: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
  return Number(m[1]) * (scale[m[2].toLowerCase()] ?? 1);
}
