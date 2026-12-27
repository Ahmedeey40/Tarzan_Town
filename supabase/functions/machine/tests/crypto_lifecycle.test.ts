import { assertEquals } from "./assert.ts";
import { resolveBtcTradeExit } from "../lib/crypto_scanner.ts";

Deno.test("BTC long trade resolves target when only TP is touched", () => {
  assertEquals(resolveBtcTradeExit("buy", 95, 110, { h: 111, l: 100 }), "TP_HIT");
});
Deno.test("BTC long trade resolves stop when only SL is touched", () => {
  assertEquals(resolveBtcTradeExit("buy", 95, 110, { h: 105, l: 94 }), "SL_HIT");
});
Deno.test("BTC short trade resolves target when only TP is touched", () => {
  assertEquals(resolveBtcTradeExit("sell", 110, 90, { h: 100, l: 89 }), "TP_HIT");
});
Deno.test("BTC short trade resolves stop when only SL is touched", () => {
  assertEquals(resolveBtcTradeExit("sell", 110, 90, { h: 111, l: 95 }), "SL_HIT");
});
Deno.test("BTC ambiguous OHLC candle conservatively resolves SL first", () => {
  assertEquals(resolveBtcTradeExit("buy", 95, 110, { h: 112, l: 94 }), "SL_HIT");
  assertEquals(resolveBtcTradeExit("sell", 110, 90, { h: 111, l: 89 }), "SL_HIT");
});
Deno.test("BTC trade remains open when neither level is touched", () => {
  assertEquals(resolveBtcTradeExit("buy", 95, 110, { h: 109, l: 96 }), null);
});
