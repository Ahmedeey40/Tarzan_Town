import { amd } from "./amd.ts";
import { bbrFvg } from "./bbr_fvg.ts";
import { breakout } from "./breakout.ts";
import type { Strategy } from "./common.ts";
import { ict } from "./ict.ts";
import { cryptoTrend } from "./crypto_trend.ts";
import { news } from "./news.ts";
import { priceAction } from "./price_action.ts";
import { smc } from "./smc.ts";
import { sr } from "./sr.ts";
import { technical } from "./technical.ts";

/** Built strategies, in priority order. SMT is not here: it needs DXY history that has no free source yet. */
export const STRATEGIES: Strategy[] = [ict, smc, amd, sr, breakout, priceAction, technical, news, bbrFvg, cryptoTrend];
export const BUILT = new Set(STRATEGIES.map((s) => s.key));
export type { Strategy };
