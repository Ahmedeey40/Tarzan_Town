// Importance of a USD release for NEWS RADAR (shared by the machine and the Telegram bot; no dependencies).
/** Importance tier of a USD release (1 = market moving, 2 = important, 3 = minor). */
export function tierOf(name: string): 1 | 2 | 3 {
  const n = name.toLowerCase();
  if (/\bcpi\b|consumer price|nonfarm payrolls|non-farm|interest rate decision|fomc statement|fomc press|core pce|pce price/.test(n)) return 1;
  // FOMC minutes and the weekly initial jobless claims (added 28 Dec 2026 by the admin) move gold too: London-open warning.
  if (/unemployment rate|average hourly earnings|gdp|\bppi\b|producer price|retail sales|ism |jolts|fomc (meeting )?minutes|initial (jobless )?claims/.test(n)) return 2;
  return 3;
}
