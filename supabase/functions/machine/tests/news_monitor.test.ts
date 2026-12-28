import { assertEquals } from "./assert.ts";
import { parseFigure, polarity, tierOf } from "../lib/news_monitor.ts";

Deno.test("news: event importance tiers", () => {
  assertEquals(tierOf("CPI m/m"), 1);
  assertEquals(tierOf("Core CPI m/m"), 1);
  assertEquals(tierOf("Nonfarm Payrolls"), 1);
  assertEquals(tierOf("Fed Interest Rate Decision"), 1);
  assertEquals(tierOf("Core PCE Price Index y/y"), 1);
  assertEquals(tierOf("GDP q/q"), 2);
  assertEquals(tierOf("Unemployment Rate"), 2);
  assertEquals(tierOf("Initial Jobless Claims"), 2);
  assertEquals(tierOf("Continuing Jobless Claims"), 3);
  assertEquals(tierOf("FOMC Meeting Minutes"), 2);
  assertEquals(tierOf("FOMC Minutes"), 2);
  assertEquals(tierOf("EIA Crude Oil Stocks Change"), 3);
});

Deno.test("news: figures and polarity", () => {
  assertEquals(parseFigure("3.4%"), 3.4);
  assertEquals(parseFigure("184K"), 184000);
  assertEquals(parseFigure("-1.6"), -1.6);
  assertEquals(parseFigure("1,234.5"), 1234.5);
  assertEquals(parseFigure(null), null);
  assertEquals(parseFigure("n/a"), null);
  assertEquals(polarity("Unemployment Rate"), -1);
  assertEquals(polarity("Initial Jobless Claims"), -1);
  assertEquals(polarity("CPI y/y"), 1);
});

import { runNewsMonitor } from "../lib/news_monitor.ts";

/** A tiny in-memory stand-in for the database calls the monitor makes. */
function fakeDb(now: number) {
  const iso = (ms: number) => new Date(ms).toISOString();
  const tables: Record<string, Record<string, unknown>[]> = {
    machines: [{ key: "news", switches: { master: true, monitoring: true, xauusd: true, btcusd: false }, strategy_version: "NEWS-0" }],
    news_events: [
      { id: "e1", name: "CPI m/m", country: "USD", impact: "high", scheduled_at: iso(now + 10 * 60_000), actual: null, forecast: "0.3%", previous: "0.2%", revised_previous: null, event_id: "a:1" },
      { id: "e2", name: "Nonfarm Payrolls", country: "USD", impact: "high", scheduled_at: iso(now - 20 * 60_000), actual: "250K", forecast: "180K", previous: "150K", revised_previous: null, event_id: "a:2" },
      { id: "e3", name: "Continuing Jobless Claims", country: "USD", impact: "high", scheduled_at: iso(now + 10 * 60_000), actual: null, forecast: "220K", previous: "210K", revised_previous: null, event_id: "a:3" },
    ],
    market_candles: [],
    news_assessments: [],
    worker_heartbeats: [],
  };
  // XAUUSD M5 candles: flat, then down 6 after the NFP release (a USD-positive surprise, gold lower: typical direction)
  const release = now - 20 * 60_000;
  for (let t = Math.floor((now - 7 * 3_600_000) / 300_000) * 300_000; t + 300_000 <= now; t += 300_000) {
    const c = t >= release ? 2000 - 6 : 2000;
    tables.market_candles.push({ symbol: "XAUUSD", tf: "M5", t: iso(t), o: c, h: c + 1, l: c - 1, c, sp: 0.2 });
  }
  const from = (name: string) => {
    let rows = [...tables[name]];
    const q: any = {
      select: () => q, order: (k: string) => { rows.sort((a, b) => String(a[k]).localeCompare(String(b[k]))); return q; }, limit: () => q,
      eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q; },
      in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
      gte: (k: string, v: string) => { rows = rows.filter((r) => String(r[k]) >= v); return q; },
      lte: (k: string, v: string) => { rows = rows.filter((r) => String(r[k]) <= v); return q; },
      lt: (k: string, v: string) => { rows = rows.filter((r) => String(r[k]) < v); return q; },
      gt: (k: string, v: string) => { rows = rows.filter((r) => String(r[k]) > v); return q; },
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      upsert: (row: Record<string, unknown>) => {
        let inserted = false;
        if (name === "news_assessments" && !tables.news_assessments.some((r) => r.event_key === row.event_key && r.phase === row.phase && r.symbol === row.symbol)) { tables.news_assessments.push(row); inserted = true; }
        if (name === "worker_heartbeats") tables.worker_heartbeats = [row];
        const done: any = Promise.resolve({ error: null });
        done.select = () => Promise.resolve({ data: inserted ? [{ id: crypto.randomUUID() }] : [], error: null });
        return done;
      },
      then: (res: (v: unknown) => void) => res({ data: rows, error: null }),
    };
    return q;
  };
  return { db: { from } as never, tables };
}

Deno.test("news monitor: one PRE-NEWS (no trade, result unknown) and one POST-NEWS with the measured reaction; minor events ignored", async () => {
  const now = Date.parse("2026-12-28T13:20:00Z");
  const { db, tables } = fakeDb(now);
  await runNewsMonitor(db, now);
  await runNewsMonitor(db, now + 60_000); // the next tick must not duplicate
  const rows = tables.news_assessments as Record<string, any>[];
  assertEquals(rows.map((r) => `${r.phase}:${r.event_name}:${r.decision}`).sort(), ["post:Nonfarm Payrolls:no_trade", "pre:CPI m/m:no_trade"]);
  const pre = rows.find((r) => r.phase === "pre")!;
  assertEquals(pre.actual, undefined);
  assertEquals(pre.reasons[1].includes("stronger"), true);
  const post = rows.find((r) => r.phase === "post")!;
  assertEquals(post.surprise, 70000);
  assertEquals(post.market.usd_reading, 1);
  assertEquals(post.market.reaction.move_15m, -6);
  assertEquals(post.market.typical_direction_held, true);
});

Deno.test("news families and their recorded XAUUSD history", async () => {
  const { family, HISTORY } = await import("../lib/news_monitor.ts");
  const { assertEquals } = await import("./assert.ts");
  assertEquals(family("Non-Farm Employment Change"), "NFP");
  assertEquals(family("Core CPI m/m"), "CPI");
  assertEquals(family("FOMC Statement"), "FOMC");
  assertEquals(family("Federal Funds Rate"), "FOMC");
  assertEquals(family("Retail Sales m/m"), null);
  assertEquals(family("FOMC Meeting Minutes"), null);
  assertEquals(Object.keys(HISTORY).sort(), ["CPI", "FOMC", "NFP"]);
});

Deno.test("10-minute notice and research trade: tier 1 and the FOMC minutes (one notice for its two calendar names)", async () => {
  const { tenMinute } = await import("../lib/news_tier.ts");
  assertEquals(tenMinute("Nonfarm Payrolls"), true);
  assertEquals(tenMinute("FOMC Minutes"), true);
  assertEquals(tenMinute("FOMC Meeting Minutes"), true);
  assertEquals(tenMinute("JOLTS Job Openings"), false);
  assertEquals(tenMinute("Initial Jobless Claims"), false);
});
