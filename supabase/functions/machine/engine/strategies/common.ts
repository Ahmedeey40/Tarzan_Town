import type { Ctx } from "../context.ts";
import type { Dir, Params, Setup, Vote } from "../types.ts";

export interface Strategy {
  key: string;
  /** Can this strategy create setups by itself (false: it only votes or filters). */
  primary: boolean;
  defaults: Params;
  vote(ctx: Ctx, p: Params): Vote;
  setup?(ctx: Ctx, p: Params): Setup | null;
}

export const num = (p: Params, key: string) => Number(p[key]);
export const bool = (p: Params, key: string) => p[key] === true || p[key] === "true";
export const atrE = (ctx: Ctx) => ctx.E.atr[ctx.i];
export const finite = (...values: number[]) => values.every(Number.isFinite);
export const fmt = (value: number) => value.toFixed(2);
export const side = (dir: Dir) => (dir === 1 ? "buy" : "sell");
