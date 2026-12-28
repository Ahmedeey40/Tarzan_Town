// Shaki-admin (SignalNest style): clear signals go out by themselves; a doubtful one is first sent to the admins
// with ✅ Haa, dir / ❌ Maya. Unanswered within review_minutes it is not sent.

export type ReviewSettings = {
  review_mode?: "auto" | "doubtful" | "all";
  review_minutes?: number;
  review_strategies?: string[];
  min_rr: number;
  max_cost_r?: number | null;
};

export type ReviewInput = { stream: string; strategies: string[]; risk: number; tp2Distance: number; entryCost: number };

export function reviewNeeded(settings: ReviewSettings, input: ReviewInput): { needed: boolean; reasons: string[] } {
  const mode = settings.review_mode ?? "auto";
  if (mode === "auto") return { needed: false, reasons: [] };
  if (mode === "all") return { needed: true, reasons: ["Dejinta: signal kasta admin-ka ayaa go'aamiya."] };
  const reasons: string[] = [];
  const listed = (settings.review_strategies ?? []).filter((key) => key === input.stream || input.strategies.includes(key));
  if (listed.length) reasons.push(`Strategy-ga (${listed.join(", ")}) wuxuu ku jiraa liiska shakiga.`);
  if (settings.max_cost_r && input.risk > 0) {
    const share = input.entryCost / input.risk;
    if (share >= 0.8 * settings.max_cost_r) reasons.push(`Kharashku waa ${(share * 100).toFixed(1)}% risk-ka (xadku waa ${(settings.max_cost_r * 100).toFixed(0)}%).`);
  }
  if (input.risk > 0) {
    const rr = input.tp2Distance / input.risk;
    if (rr < settings.min_rr + 0.25) reasons.push(`RR-ku waa 1:${rr.toFixed(2)}, wuxuu u dhow yahay ugu yaraanta 1:${settings.min_rr}.`);
  }
  return { needed: reasons.length > 0, reasons };
}

export const reviewMinutes = (settings: ReviewSettings) => {
  const m = Number(settings.review_minutes ?? 30);
  return Number.isFinite(m) && m >= 1 && m <= 240 ? m : 30;
};
