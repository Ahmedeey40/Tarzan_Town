// News: version 1 is a filter. The protection window (Admin → News) blocks new signals around listed events;
// it never votes for a direction.
import type { Strategy } from "./common.ts";

export const news: Strategy = {
  key: "news",
  primary: false,
  defaults: {},
  vote: () => ({ dir: 0 }),
};
