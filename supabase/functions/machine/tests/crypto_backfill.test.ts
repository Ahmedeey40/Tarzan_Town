// BiQuote is the only BTCUSD source: no module production runs may import or call Coinbase.
import { assert } from "./assert.ts";

Deno.test("BTCUSD code has no Coinbase provider or fallback", async () => {
  for (const file of ["../index.ts", "../lib/crypto_scanner.ts", "../lib/crypto_backfill.ts", "../lib/btc_rules.ts", "../lib/biquote.ts", "../lib/jobs.ts"]) {
    const code = await Deno.readTextFile(new URL(file, import.meta.url));
    assert(!/coinbase\.ts|api\.exchange\.coinbase|coinbase_exchange/i.test(code), `${file} still uses Coinbase`);
  }
});
