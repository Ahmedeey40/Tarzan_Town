import { notFound } from "next/navigation";
import { Empty, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { isMachineKey, type MachineRow } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";

export const dynamic = "force-dynamic";

/** The validated rules, as written in docs/machine/*.md (read-only: the engineering system owns them). */
const RULES: Record<string, { so: string[]; en: string[] }> = {
  trend: {
    so: [
      "Xaaladda suuqa: D1 iyo H4 labaduba waa inay ku jiraan trend isku jiho ah (close > EMA50 iyo EMA20 > EMA50 iibsiga; ka soo horjeedka iibka).",
      "Pullback: 10-kii candle ee u dambeeyay qiimuhu wuxuu taabtay EMA20 ee entry TF-ka, candle-na kama xirmin EMA50 dhinaca kale (trend-ku wuu adkaaday).",
      "Xaqiijin: candle-ku wuxuu ka xirmaa meel ka sarreysa 3-dii candle ee hore iyo EMA20; kaliya jebinta ugu horreysa (signal laba jeer ma soo baxo).",
      "SL / invalidation: gadaal pullback-ka ugu hooseeya (ama ugu sarreeya) − 0.1 × ATR. Haddii SL la taabto, trade-ku waa dhammaaday.",
      "Entry: isla marka candle-ku xirmo (market). Hal target: SCALP M30 = 2R, NORMAL H1 = 3R, BTCUSD NORMAL = 4R. Partial ma jiro.",
      "Shuruudo guud: SL 0.5–3 × ATR; kharash ≤ 5% risk-ka; hal trade furan nooc kasta; news USD weyn ±30 daqiiqo; saacadda u dambeysa ee toddobaadka trade ma furo; SCALP 24h, NORMAL 120h; dahabku wuxuu xirmaa xiritaanka toddobaadka.",
      "BTCUSD SCALP lama bixiyo: tijaabooyinka kuma helin edge.",
    ],
    en: [
      "Market condition: D1 and H4 both trend the same way (close > EMA50 and EMA20 > EMA50 for buys; the mirror for sells).",
      "Pullback: within the last 10 candles price touched the entry EMA20 and no candle closed beyond the EMA50 (the trend held).",
      "Confirmation: the candle closes beyond the last 3 candles and the EMA20; only the first break counts (no duplicate signals).",
      "Stop / invalidation: beyond the pullback extreme − 0.1 × ATR. When the stop is hit the trade is over.",
      "Entry at the candle close (market). One target: SCALP M30 = 2R, NORMAL H1 = 3R, BTCUSD NORMAL = 4R. No partials.",
      "Shared checks: stop 0.5–3 × ATR; cost ≤ 5% of risk; one open trade per type; high-impact USD news ±30 min; no new trade in the last hour of the week; SCALP 24 h, NORMAL 120 h; gold closes at the weekly close.",
      "BTCUSD SCALP is not offered: no tested variant had an edge.",
    ],
  },
  news: {
    so: [
      "NEWS-0 (research): wuxuu la socdaa news-ka USD ee Tier 1 (CPI, NFP, FOMC, PCE) iyo Tier 2 (GDP, shaqo la'aanta, PPI, retail sales, ISM, JOLTS).",
      "PRE-NEWS (qiyaastii 10 daqiiqo kahor): wuxuu kaydiyaa forecast, previous, iyo xaaladda suuqa. Natiijada lama yaqaan, sidaas darteed NO TRADE.",
      "POST-NEWS (marka actual-ka soo baxo + 15 daqiiqo falcelin ah): actual vs forecast, akhriska caadiga ah ee USD / dahab / BTC, iyo falcelinta dhabta ah. NO TRADE ilaa xeer la xaqiijiyo.",
      "Xogta: kaliya bilaash (saacadaha rasmiga ah BLS / BEA / Fed, calendar-ka BiQuote / Forex Factory, candles-keenna). Consensus history waa lacag, lama isticmaalo.",
      "Signals macaamiisha: OFF ilaa backtest + out-of-sample + forward test ay ka gudbaan oo admin-ku oggolaado.",
    ],
    en: [
      "NEWS-0 (research): follows tier 1 USD releases (CPI, NFP, FOMC, PCE) and tier 2 (GDP, unemployment, PPI, retail sales, ISM, JOLTS).",
      "PRE-NEWS (about 10 minutes before): records forecast, previous and market state. The result is unknown, so NO TRADE.",
      "POST-NEWS (actual out + 15 minutes of reaction): actual vs forecast, typical USD / gold / BTC reading and the real reaction. NO TRADE until a rule is validated.",
      "Data: free only (official BLS / BEA / Fed times, BiQuote / Forex Factory calendar, own candles). Historical consensus is licensed and not used.",
      "Customer signals: OFF until backtest, out-of-sample and forward test pass and the admin approves.",
    ],
  },
  structure: {
    so: [
      "Model: market structure continuation — D1/H4 structure trend, pullback-ka entry TF-ka oo gaara discount/premium, CHOCH candle xoog leh, SL gadaal pullback-ka, room ilaa liquidity weyn.",
      "Xeerarka iyo qorshaha tijaabada waxaa la qoray kahor tijaabada (docs/machine/strategy-tsc1.md). Version cusub = tijaabo cusub oo buuxda.",
      "Signals ma bixiyo ilaa version uu ka gudbo: validation iyo out-of-sample labaduba PF ≥ 1.10, net R > 0, DD ≤ 25R, ugu yaraan 30 trade qayb kasta.",
    ],
    en: [
      "Model: market-structure continuation — D1/H4 structure trend, entry-timeframe pullback into discount/premium, strong CHOCH candle, stop beyond the pullback, room to major liquidity.",
      "Rules and the test plan were written before testing (docs/machine/strategy-tsc1.md). A new version means a new full test.",
      "No signals until a version passes: validation and out-of-sample both PF ≥ 1.10, net R > 0, drawdown ≤ 25R, at least 30 trades per segment.",
    ],
  },
};

export default async function MachineStrategy({ params }: { params: { key: string } }) {
  if (!isMachineKey(params.key)) notFound();
  const { locale } = getT();
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  const { data: row } = await admin.db.from("machines").select("*").eq("key", params.key).maybeSingle();
  if (!row) notFound();
  const machine = row as MachineRow;
  const rules = RULES[machine.key][locale === "so" ? "so" : "en"];
  const attempts = (((machine.validation ?? {}) as Record<string, unknown>).attempts ?? []) as { version: string; result: string; reason: string }[];
  return (
    <div className="space-y-6">
      <Panel title={`${w.rules} · ${machine.strategy_version}`}>
        <ol className="list-decimal space-y-3 ps-5 text-sm leading-6 text-slate-300">
          {rules.map((rule) => <li key={rule}>{rule}</li>)}
        </ol>
      </Panel>
      <Panel title={w.attempts}>
        {attempts.length === 0 ? <Empty text={w.noAttempts} /> : (
          <Table head={[w.version, w.status, ""]}>
            {attempts.map((a) => (
              <tr key={a.version}>
                <Td className="font-medium text-white">{a.version}</Td>
                <Td><Pill tone={a.result === "rejected" ? "bad" : "ok"}>{a.result === "rejected" ? w.failed : w.validated}</Pill></Td>
                <Td className="text-xs leading-5">{a.reason}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
