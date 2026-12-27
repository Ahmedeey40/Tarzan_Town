// The admin never picks timeframes: they follow from the strategy. Setup and context timeframes are
// derived from each entry timeframe by the engine (LADDER). Strategies without a fixed timeframe use the
// entry timeframes the admin configured in the machine settings.
const FIXED: Record<string, string[]> = { bbr_fvg: ["M5"], crypto_trend: ["M5", "M15"] };
const FALLBACK = ["M5"];

export function backtestTimeframes(strategies: string[], configuredEntry: string[], days: number): string[] {
  // M1 history is too large to replay over long ranges.
  const configured = configuredEntry.filter((tf) => tf !== "M1" || days <= 31);
  const general = configured.length ? configured : FALLBACK;
  return [...new Set(strategies.flatMap((key) => FIXED[key] ?? general))];
}
