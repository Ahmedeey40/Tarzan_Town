import type { Tone } from "@/components/admin/machine-ui";
import type { MachineWords } from "./machines-words";

/** How a scanner stream status reads on the admin pages. */
export function streamState(w: MachineWords, status: string | undefined): { text: string; tone: Tone } {
  switch (status) {
    case "signal": return { text: w.signal, tone: "ok" };
    case "no_setup": case "idle": return { text: w.waiting, tone: "info" };
    case "waiting_candle": return { text: w.candleWait, tone: "info" };
    case "market_closed": return { text: w.marketClosed, tone: "muted" };
    case "off": case "switched_off": return { text: w.off2, tone: "muted" };
    case "news_unavailable": return { text: w.newsWait, tone: "warn" };
    case "error": case "data_mismatch": case "insufficient_history": return { text: `${w.error} (${status})`, tone: "bad" };
    default: return { text: w.noScan, tone: "muted" };
  }
}

export const fmt = (v: number | null | undefined) => (v == null ? "—" : Number(v).toFixed(2));

