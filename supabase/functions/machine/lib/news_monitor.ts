// Machine 3 (News Trading V1) monitor, research / admin-only stage (NEWS-0, docs/machine/strategy-news.md).
// About 10 minutes before an important USD release it writes a PRE-NEWS assessment (the result is unknown: it records the
// forecast, previous value and market state, and says NO TRADE). Once the actual figure is published and 15 minutes of
// price reaction exist, it writes a POST-NEWS assessment (surprise, typical USD / gold / BTC reading, measured reaction).
// Nothing here sends a signal: NEWS-0 has no validated rule. Only news_assessments and its own heartbeat are written.
import { heartbeat, type DB } from "./db.ts";
import { local } from "../engine/time.ts";
import { TEN_MINUTE, tierOf } from "./news_tier.ts";

export { TEN_MINUTE, tierOf };

export const NEWS_VERSION = "NEWS-0";


/** XAUUSD reaction to each tier-1 release, 2022-2026 (official times, own M5 candles; docs/machine/strategy-news.md):
 *  median range of the first 15 minutes, median absolute 15-minute move, share of up moves, and how often the first
 *  15 minutes and the first hour went the same way. */
export const HISTORY: Record<string, { n: number; range15: number; move15: number; up: number; same60: number }> = {
  NFP: { n: 55, range15: 17.3, move15: 8.6, up: 47, same60: 80 },
  CPI: { n: 57, range15: 19.9, move15: 9.9, up: 68, same60: 77 },
  FOMC: { n: 39, range15: 13.7, move15: 6.8, up: 51, same60: 69 },
};
export function family(name: string): keyof typeof HISTORY | null {
  if (/minutes/i.test(name)) return null; // FOMC minutes are not the rate decision: no decision-day history
  if (/non.?farm|nfp|employment change/i.test(name)) return "NFP";
  if (/\bcpi\b|consumer price/i.test(name)) return "CPI";
  if (/fomc|federal funds|rate decision/i.test(name)) return "FOMC";
  return null;
}
const twoZones = (at: number) => {
  const f = (tz: string, day: boolean) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...(day ? { day: "2-digit", month: "2-digit" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at)).replace(",", "");
  return `${f("Africa/Mogadishu", true)} SO · ${f("America/New_York", false)} NY`;
};
/** Telegram through machine-status: Machine 3's members (once the admin opens it to them) or admins only. */
async function notify(secret: string, message: string, at: number, audience: "members" | "admins") {
  if (!secret) return { ok: false, reason: "no_secret" };
  try {
    const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/machine-status`, {
      method: "POST", headers: { "content-type": "application/json", "x-machine-secret": secret },
      body: JSON.stringify({ message, audience, machine: "news", at: new Date(at).toISOString() }), signal: AbortSignal.timeout(20_000),
    });
    return await response.json().catch(() => ({ ok: response.ok }));
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
/** ATR(14) of the last closed H1 candles (for the research trade's fixed stop). */
async function atrH1(db: DB, symbol: string, at: number) {
  const { data } = await db.from("market_candles").select("t,h,l,c").eq("symbol", symbol).eq("tf", "H1")
    .lte("t", new Date(at - 3_600_000).toISOString()).order("t", { ascending: false }).limit(15);
  const rows = ((data ?? []) as { h: number; l: number; c: number }[]).reverse();
  if (rows.length < 15) return null;
  const tr = rows.slice(1).map((b, i) => Math.max(b.h - b.l, Math.abs(b.h - rows[i].c), Math.abs(b.l - rows[i].c)));
  return tr.reduce((a, b) => a + b, 0) / tr.length;
}


/** +1 when a higher figure is the "stronger / more hawkish" reading for the USD, -1 when higher is weaker. */
export function polarity(name: string): 1 | -1 {
  return /unemployment|jobless|claims/i.test(name) ? -1 : 1;
}

/** "3.4%", "184K", "-1.6", "1.2M" -> number in the release's own unit (K/M/B scale kept consistent). */
export function parseFigure(text: string | null | undefined): number | null {
  if (text == null) return null;
  const m = String(text).trim().replace(/,/g, "").match(/^([-+]?\d*\.?\d+)\s*([kmbt%]?)/i);
  if (!m) return null;
  const scale: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
  return Number(m[1]) * (scale[m[2].toLowerCase()] ?? 1);
}

type Event = { id: string; name: string; country: string; impact: string; scheduled_at: string; actual: string | null; forecast: string | null; previous: string | null; revised_previous: string | null; event_id: string | null };
type Bar = { t: string; o: number; h: number; l: number; c: number; sp: number };

async function bars(db: DB, symbol: string, tf: "M1" | "M5", from: number, to: number): Promise<Bar[]> {
  const { data } = await db.from("market_candles").select("t,o,h,l,c,sp").eq("symbol", symbol).eq("tf", tf)
    .gte("t", new Date(from).toISOString()).lt("t", new Date(to).toISOString()).order("t");
  return (data ?? []) as Bar[];
}

/** Market state known at `at`: last price, typical M5 range of the last ~4 hours, spread, 4-hour change. */
async function marketState(db: DB, symbol: string, at: number) {
  const m5 = (await bars(db, symbol, "M5", at - 6 * 3_600_000, at)).filter((b) => Date.parse(b.t) + 300_000 <= at);
  if (m5.length < 12) return null;
  const tr = m5.map((b, i) => Math.max(b.h - b.l, Math.abs(b.h - (m5[i - 1]?.c ?? b.o)), Math.abs(b.l - (m5[i - 1]?.c ?? b.o))));
  const last = m5[m5.length - 1];
  const fourHours = m5.find((b) => Date.parse(b.t) >= at - 4 * 3_600_000) ?? m5[0];
  return {
    at: new Date(at).toISOString(), price: last.c, m5_range: Math.round((tr.slice(-48).reduce((a, b) => a + b, 0) / Math.min(48, tr.length)) * 1000) / 1000,
    spread: last.sp, change_4h: Math.round((last.c - fourHours.o) * 1000) / 1000,
  };
}

/** Price reaction after the release, from closed M5 candles only: change after 5 and 15 minutes, in M5 ranges. */
async function reaction(db: DB, symbol: string, release: number, typicalRange: number | null) {
  const m5 = await bars(db, symbol, "M5", release - 300_000, release + 15 * 60_000);
  const before = m5.find((b) => Date.parse(b.t) === release - 300_000);
  const after5 = m5.find((b) => Date.parse(b.t) === release);
  const after15 = m5.find((b) => Date.parse(b.t) === release + 10 * 60_000);
  if (!before || !after5 || !after15) return null;
  const unit = typicalRange && typicalRange > 0 ? typicalRange : null;
  return {
    price_before: before.c, after_5m: after5.c, after_15m: after15.c,
    move_5m: Math.round((after5.c - before.c) * 1000) / 1000, move_15m: Math.round((after15.c - before.c) * 1000) / 1000,
    move_15m_ranges: unit ? Math.round(((after15.c - before.c) / unit) * 100) / 100 : null,
  };
}

const eventKey = (e: Event) => `${e.event_id ?? e.name}|${e.scheduled_at}`;

export async function runNewsMonitor(db: DB, now: number, secret = "") {
  const { data: machine } = await db.from("machines").select("switches, strategy_version").eq("key", "news").maybeSingle();
  if (!machine) return { status: "not_installed" };
  const sw = (machine.switches ?? {}) as Record<string, boolean>;
  if (!sw.master || !sw.monitoring) {
    await heartbeat(db, "news_monitor", "off", { reason: !sw.master ? "machine OFF" : "monitoring STOPPED" });
    return { status: "off" };
  }
  const symbols = (["XAUUSD", "BTCUSD"] as const).filter((s) => (s === "XAUUSD" ? sw.xauusd !== false : sw.btcusd !== false));
  const { data: rows, error } = await db.from("news_events").select("id,name,country,impact,scheduled_at,actual,forecast,previous,revised_previous,event_id")
    .eq("country", "USD").in("impact", ["high", "medium"])
    .gte("scheduled_at", new Date(now - 60 * 60_000).toISOString()).lte("scheduled_at", new Date(now + 11 * 60_000).toISOString());
  if (error) throw new Error("news monitor calendar: " + error.message);
  // One release per time: FOMC minutes come from two calendars under two names.
  const seenEvent = new Set<string>();
  const events = ((rows ?? []) as Event[]).filter((e) => tierOf(e.name) <= 2).filter((e) => {
    const key = e.scheduled_at + "|" + (/minutes/i.test(e.name) ? "minutes" : e.name.toLowerCase());
    if (seenEvent.has(key)) return false;
    seenEvent.add(key);
    return true;
  });
  const written: string[] = [];
  const sent: unknown[] = [];
  // London open (08:00-08:10 London, once a day): today's important USD releases, so members know when the market may jump.
  const { data: beat } = await db.from("worker_heartbeats").select("info").eq("worker", "news_monitor").maybeSingle();
  const memory = (beat?.info ?? {}) as Record<string, unknown>;
  const london = local("Europe/London", now);
  let londonDay = typeof memory.london_day === "string" ? memory.london_day : "";
  if (london.weekday >= 1 && london.weekday <= 5 && london.minute >= 480 && london.minute < 490 && londonDay !== london.date) {
    londonDay = london.date;
    const { data: today } = await db.from("news_events").select("name,impact,scheduled_at").eq("country", "USD").in("impact", ["high", "medium"])
      .gte("scheduled_at", new Date(now).toISOString()).lte("scheduled_at", new Date(now + 16 * 3_600_000).toISOString()).order("scheduled_at");
    const seen = new Set<string>();
    const list = ((today ?? []) as { name: string; scheduled_at: string }[]).filter((e) => tierOf(e.name) <= 2).filter((e) => {
      const key = e.scheduled_at + "|" + (/minutes/i.test(e.name) ? "minutes" : e.name.toLowerCase());
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (list.length) {
      const lines = list.slice(0, 8).map((e) => `• ${twoZones(Date.parse(e.scheduled_at))} — ${e.name}${tierOf(e.name) === 1 ? " ⚠️" : ""}`);
      const message = ["📰 NEWS RADAR · Wararka maanta (London wuu furmay)", ...lines,
        "Waqtiyadaas XAUUSD si xoog leh ayuu u dhaqaaqi karaa: SL iyo lot yar. 10 daqiiqo kahor ⚠️ kasta fariin ayaa kuu imanaysa.", twoZones(now)].join("\n");
      sent.push({ london: await notify(secret, message, now, "members") });
    }
  }
  for (const e of events) {
    const at = Date.parse(e.scheduled_at);
    const tier = tierOf(e.name);
    for (const symbol of symbols) {
      // PRE-NEWS: 9-11 minutes before the release.
      if (at - now <= 11 * 60_000 && at - now >= 9 * 60_000) {
        const market = await marketState(db, symbol, now);
        const f = parseFigure(e.forecast), p = parseFigure(e.revised_previous ?? e.previous);
        const expected = f !== null && p !== null ? Math.sign(f - p) * polarity(e.name) : null;
        const reasons = [
          `${NEWS_VERSION} research: pre-news assessments never send a signal; the result is unknown before ${e.scheduled_at}.`,
          f === null ? "No reliable forecast: no pre-news thesis possible." : `Forecast ${e.forecast} vs previous ${e.revised_previous ?? e.previous ?? "—"}: the consensus expects a ${expected === 1 ? "stronger (USD-positive)" : expected === -1 ? "weaker (USD-negative)" : "similar"} reading.`,
          market ? `Market: ${symbol} ${market.price}, typical M5 range ${market.m5_range}, 4-hour change ${market.change_4h}.` : "Market data not fresh: no assessment of conditions.",
        ];
        const { data: fresh, error: insertError } = await db.from("news_assessments").upsert({
          event_key: eventKey(e), news_event_id: e.id, event_name: e.name, country: e.country, tier, scheduled_at: e.scheduled_at,
          phase: "pre", symbol, decision: "no_trade", forecast: e.forecast, previous: e.previous, revised_previous: e.revised_previous,
          market: market ?? {}, reasons, strategy_version: NEWS_VERSION,
        }, { onConflict: "event_key,phase,symbol", ignoreDuplicates: true }).select("id");
        if (insertError) throw new Error("news pre assessment: " + insertError.message);
        written.push(`pre:${symbol}:${e.name}`);
        // The 10-minute notice (tier 1 and the FOMC minutes, XAUUSD), once: history of this release, the market's drift,
        // no validated trade.
        const fam = family(e.name);
        if ((fresh ?? []).length && (tier === 1 || TEN_MINUTE.test(e.name)) && symbol === "XAUUSD" && market) {
          const hist = fam ? HISTORY[fam] : null;
          const drift = Number(market.change_4h);
          const notice = [
            `⏰ NEWS RADAR · 10 daqiiqo kahor · ${e.name} · XAUUSD`,
            `Waqtiga: ${twoZones(at)}${e.forecast ? ` · Forecast ${e.forecast} · Previous ${e.revised_previous ?? e.previous ?? "—"}` : ""}`,
            ...(hist ? [`Taariikhda (2022–2026, ${hist.n} jeer): 15-ka daqiiqo ee ugu horreeya ≈ $${hist.range15} range, kor ${hist.up}% · hoos ${100 - hist.up}%; saacadda koowaad isla jihada ${hist.same60}%.`] : []),
            `Suuqa hadda: ${market.price} · 4-tii saac: ${drift >= 0 ? "+" : ""}${drift.toFixed(2)} (${drift > 0 ? "kor" : drift < 0 ? "hoos" : "siman"}).`,
            "Go'aan: trade la xaqiijiyay ma jiro: jihada news-ka lama oga kahor. Haddii aad trade furan haysato, SL ilaali, lot yar.",
            twoZones(now),
          ].join("\n");
          sent.push({ pre: await notify(secret, notice, now, "members") });
          // NEWS-2 research trade (prepared direction): admins only, unless the admin opens customer trades.
          const A = await atrH1(db, symbol, now);
          if (A && Math.abs(drift) >= 0.5 * A) {
            const d = drift > 0 ? 1 : -1, entry = Number(market.price);
            const trade = [
              `🧪 NEWS-2 (research) · ${d === 1 ? "BUY" : "SELL"} XAUUSD · ${e.name}`,
              `Entry ${entry.toFixed(2)} · SL ${(entry - d * A).toFixed(2)} · TP ${(entry + d * 2 * A).toFixed(2)} (2R, xir ${twoZones(at + 2 * 3_600_000)})`,
              "Backtest 2017–2026: 182 trade, −29.7R: ma ansixin. Kaliya xog ahaan.",
              twoZones(now),
            ].join("\n");
            sent.push({ research: await notify(secret, trade, now, sw.customer_trades === true ? "members" : "admins") });
          }
        }
      }
      // POST-NEWS: actual published and 15 minutes of reaction closed (up to 60 minutes after the release).
      if (e.actual != null && now >= at + 15 * 60_000) {
        const a = parseFigure(e.actual), f = parseFigure(e.forecast);
        const surprise = a !== null && f !== null ? a - f : null;
        const usd = surprise === null || surprise === 0 ? 0 : Math.sign(surprise) * polarity(e.name);
        const market = await marketState(db, symbol, at);
        const move = await reaction(db, symbol, at, market?.m5_range ?? null);
        if (!move) continue; // reaction candles not stored yet: try on the next tick
        const typical = usd === 0 ? "no clear USD reading" : usd === 1 ? "USD-positive: typically gold and BTC lower" : "USD-negative: typically gold and BTC higher";
        const agrees = usd === 0 ? null : Math.sign(move.move_15m) === -usd;
        const reasons = [
          `${NEWS_VERSION} research: post-news assessments are recorded for forward testing; no validated rule sends a signal yet.`,
          `Actual ${e.actual} vs forecast ${e.forecast ?? "—"} (previous ${e.revised_previous ?? e.previous ?? "—"}): ${typical}.`,
          `${symbol} moved ${move.move_5m} after 5 minutes and ${move.move_15m} after 15 minutes${move.move_15m_ranges !== null ? ` (${move.move_15m_ranges} typical M5 ranges)` : ""}${agrees === null ? "" : agrees ? ", in the typical direction" : ", against the typical direction"}.`,
        ];
        const { error: insertError } = await db.from("news_assessments").upsert({
          event_key: eventKey(e), news_event_id: e.id, event_name: e.name, country: e.country, tier, scheduled_at: e.scheduled_at,
          phase: "post", symbol, decision: "no_trade", forecast: e.forecast, previous: e.previous, revised_previous: e.revised_previous,
          actual: e.actual, surprise, market: { ...(market ?? {}), reaction: move, usd_reading: usd, typical_direction_held: agrees },
          reasons, strategy_version: NEWS_VERSION,
        }, { onConflict: "event_key,phase,symbol", ignoreDuplicates: true });
        if (insertError) throw new Error("news post assessment: " + insertError.message);
        written.push(`post:${symbol}:${e.name}`);
      }
    }
  }
  const { data: next } = await db.from("news_events").select("name,scheduled_at,impact").eq("country", "USD").eq("impact", "high")
    .gt("scheduled_at", new Date(now).toISOString()).order("scheduled_at").limit(20);
  const upcoming = ((next ?? []) as { name: string; scheduled_at: string }[]).find((n) => tierOf(n.name) <= 2) ?? null;
  await heartbeat(db, "news_monitor", "ok", { version: NEWS_VERSION, written, sent, next_event: upcoming, symbols, london_day: londonDay, at: new Date(now).toISOString() });
  return { status: "ok", written, sent, next_event: upcoming };
}
