// How much the selected strategies agree with a setup.
import type { Ctx } from "./context.ts";
import type { Strategy } from "./strategies/index.ts";
import type { Params, Setup } from "./types.ts";

export interface Agreement {
  agree: string[];
  disagree: string[];
  neutral: string[];
  ok: boolean;
}

export function agreement(setup: Setup, ctx: Ctx, voters: Strategy[], params: Record<string, Params>): Agreement {
  const out: Agreement = { agree: [], disagree: [], neutral: [], ok: false };
  for (const strategy of voters) {
    if (strategy.key === "news") continue; // a filter, not a voter
    const dir = strategy.key === setup.strategy ? setup.dir : strategy.vote(ctx, params[strategy.key] ?? strategy.defaults).dir;
    if (dir === setup.dir) out.agree.push(strategy.key);
    else if (dir === -setup.dir) out.disagree.push(strategy.key);
    else out.neutral.push(strategy.key);
  }
  const total = out.agree.length + out.disagree.length + out.neutral.length;
  const mode = ctx.settings.consensus.mode;
  const need = Math.min(ctx.settings.consensus.min_agree, total);
  if (mode === "strict") out.ok = out.agree.length === total; // every active strategy agrees
  else out.ok = out.agree.length >= need && out.disagree.length === 0; // "min" (and "weighted" until weights exist)
  return out;
}
