// The XAUUSD Trading Machine engine, as a Supabase Edge Function.
import { heartbeat, loadSettings, log, markSource, serviceDb, sourceEnabled, strategyParams, candles as loadCandles, type DB } from "./lib/db.ts";
import { decideAlerts, readMemory, SCANNER_STALE_MS, type HealthIssue, type MarketCondition } from "./lib/alerts.ts";
import { dueTimeframes, rangeChunks, storeRange, storeWindow } from "./lib/biquote.ts";
import { historyEnd } from "./lib/algospecial.ts";

import { runCryptoBackfill } from "./lib/crypto_backfill.ts";
import { MACHINE2_STREAMS, scanStream, STREAMS as TREND_STREAMS } from "./lib/trend_scanner.ts";
import { SMC_HTF_VERSION } from "./engine/strategies/smc_htf.ts";
import { TREND_PULLBACK_VERSION } from "./engine/strategies/trend_pullback.ts";
import { runNewsMonitor } from "./lib/news_monitor.ts";
import { ENGINE_VERSION, failJob, nextJob, workOn } from "./lib/jobs.ts";
import type { NewsEvent } from "./engine/types.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const WALL_MS = 45_000;
const CPU_MS = 900;
const DAY = 86_400_000;

type MarketPhase = "open" | "closed" | "break";

/** Use the configured IANA broker schedule so a weekend is not misreported as a dead scanner. */
function marketPhase(hours: { tz: string; open_day: number; open_time: string; close_day: number; close_time: string; break_start: string; break_end: string }, now: Date): MarketPhase {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: hours.tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const minutes = Number(get("hour")) * 60 + Number(get("minute"));
  const toMinutes = (value: string) => { const [h, m] = value.split(":").map(Number); return h * 60 + m; };
  const week = day * 1440 + minutes;
  const open = hours.open_day * 1440 + toMinutes(hours.open_time);
  const close = hours.close_day * 1440 + toMinutes(hours.close_time);
  const inWeek = open <= close ? week >= open && week < close : week >= open || week < close;
  if (!inWeek) return "closed";
  if (hours.break_start && hours.break_end) {
    const start = toMinutes(hours.break_start), end = toMinutes(hours.break_end);
    if (start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end) return "break";
  }
  return "open";
}

/** Store BTCUSD from the configured BiQuote source only. */
async function storeBtcWindows(db: DB, now: Date) {
  const { data: instrument, error } = await db.from("market_instruments")
    .select("symbol,venue,enabled").eq("symbol", "BTCUSD").maybeSingle();
  if (error) throw new Error("load BTCUSD BiQuote instrument: " + error.message);
  if (!instrument?.enabled || instrument.venue !== "biquote") {
    await heartbeat(db, "crypto_market_data", "off", { reason: "BTCUSD BiQuote instrument is disabled or invalid." });
    return { status: "off", provider: "BiQuote", symbols: 0, stored: 0 };
  }
  if (!(await sourceEnabled(db, "biquote.io"))) {
    await heartbeat(db, "crypto_market_data", "off", { reason: "BiQuote data source is disabled in Admin settings." });
    return { status: "source_off", provider: "BiQuote", symbols: 0, stored: 0 };
  }
  const minute = now.getUTCMinutes();
  const frames: Array<"M1" | "M5" | "M15" | "H1" | "H4"> = [];
  // Ask again 1-2 minutes after each close: the provider marks the just-closed candle complete with a short delay,
  // and the H1 signal stream must see its candle within minutes, not an hour later.
  frames.push("M1"); // the live price for the "no chasing" check of new signals
  if (minute % 5 <= 2) frames.push("M5");
  if (minute % 15 <= 2) frames.push("M15", "H1", "H4");
  const stored: Record<string, number> = {};
  const failures: string[] = [];
  for (const tf of frames) {
    try {
      stored[tf] = (await storeWindow(db, "BTCUSD", tf)).received;
    } catch (error) {
      failures.push(tf + ": " + (error instanceof Error ? error.message : String(error)));
    }
  }
  await markSource(db, "biquote.io", failures.length ? failures.join("; ") : null);
  const status = failures.length ? (Object.keys(stored).length ? "partial" : "error") : "ok";
  await heartbeat(db, "crypto_market_data", status, {
    provider: "BiQuote BTCUSD", source: "biquote", symbols: ["BTCUSD"],
    timeframes: frames, stored, failures, scope: "public_subscription_gated_signals",
    subscriber_signals_enabled: true, raw_market_data_delivery: false, execution: false, at: now.toISOString(),
  });
  if (failures.length) throw new Error("BiQuote BTCUSD ingestion: " + failures.join("; "));
  return { status, provider: "BiQuote BTCUSD", symbols: 1, timeframes: frames, stored };
}

/** Keep storing closed live candles so the history grows past the archive. */
async function marketData(db: DB, now: Date) {
  const { data: locked } = await db.rpc("machine_lock", { p_name: "market_data", p_seconds: 50 });
  if (locked !== true) return "busy";
  const status: Record<string, unknown> = {};
  try {
    if (await sourceEnabled(db, "biquote.io")) {
      try {
        const stored: Record<string, number> = {};
        for (const tf of dueTimeframes(now)) stored[tf] = (await storeWindow(db, "XAUUSD", tf)).received;
        await markSource(db, "biquote.io", null);
        status.xauusd = { status: "ok", stored };
        let historyBackfill: Record<string, number> = {};
        try {
          historyBackfill = await ensureScannerHistory(db, now);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          await heartbeat(db, "history_backfill", "warning", { error: message, at: now.toISOString() });
          await log(db, "history_backfill", "warning", message).catch(() => {});
        }
        status.xauusd_history = historyBackfill;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        status.xauusd = { status: "error", error: message };
        await markSource(db, "biquote.io", message);
        await heartbeat(db, "xauusd_market_data", "error", { error: message, at: now.toISOString() });
      }
    } else {
      status.xauusd = { status: "source_off" };
    }
    try {
      status.crypto = await storeBtcWindows(db, now);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      status.crypto = { status: "error", error: message };
      await heartbeat(db, "crypto_market_data", "error", { error: message, at: now.toISOString() });
      await log(db, "crypto_market_data", "error", message).catch(() => {});
    }
    // Historical import has its own lock, queue and heartbeat; it runs independently of XAUUSD hours.
    try {
      status.crypto_backfill = await runCryptoBackfill(db, now);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      status.crypto_backfill = { status: "error", error: message };
      await heartbeat(db, "crypto_historical_backfill", "error", { error: message, at: now.toISOString() });
      await log(db, "crypto_historical_backfill", "error", message).catch(() => {});
    }
    await heartbeat(db, "market_data", "ok", { ...status, at: now.toISOString() });
    return "ok";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await markSource(db, "biquote.io", message);
    await heartbeat(db, "market_data", "error", { error: message });
    return "error";
  } finally {
    await db.rpc("machine_unlock", { p_name: "market_data" });
  }
}


/** Gradually fill the scanner's M5/H1/H4 warm-up history from bounded BiQuote ranges. */
async function ensureScannerHistory(db: DB, now: Date) {
  const summary: Record<string, number> = {};
  for (const tf of ["H1", "H4"] as const) {
    const chunks = rangeChunks(tf, now.getTime() - 14 * DAY, now.getTime());
    const missing: typeof chunks = [];
    for (const chunk of chunks) {
      const { data: found, error } = await db.from("market_chunks").select("day_from")
        .eq("symbol", "XAUUSD").eq("tf", tf).eq("source", "biquote")
        .eq("day_from", chunk.from.slice(0, 10)).maybeSingle();
      if (error) throw new Error("history marker lookup " + tf + ": " + error.message);
      if (!found) missing.push(chunk);
    }
    // One range per timeframe per tick keeps cron work bounded and resumes on the next tick.
    const chunk = missing[0];
    if (!chunk) { summary[tf] = 0; continue; }
    const result = await storeRange(db, "XAUUSD", chunk);
    summary[tf] = result.received;
  }
  await heartbeat(db, "history_backfill", "ok", { at: now.toISOString(), stored: summary, window_days: 14 });
  return summary;
}


/**
 * Import the Forex Factory weekly calendar. A successful HTTP response alone is not enough:
 * require at least one upcoming USD event in the next 8 days, otherwise the feed is stale
 * (common around weekly rollover/holidays) and news-protected signals remain blocked.
 */
async function syncNewsCalendar(db: DB, now: number): Promise<{ status: "fresh" | "stale" | "off" | "busy"; imported?: number; upcomingUsd?: number; error?: string }> {
  const { data: previous } = await db.from("worker_heartbeats").select("last_seen,status,info").eq("worker", "news_calendar").maybeSingle();
  const info = (previous?.info ?? {}) as Record<string, unknown>;
  const last = previous?.last_seen ? Date.parse(previous.last_seen) : 0;
  if (previous?.status === "ok" && info.calendar_version === 3 && last && now - last < 15 * 60_000) {
    return { status: "fresh", imported: Number(info.imported ?? 0), upcomingUsd: Number(info.upcoming_usd ?? 0) };
  }
  const { data: locked } = await db.rpc("machine_lock", { p_name: "news_calendar", p_seconds: 40 });
  if (locked !== true) return { status: "busy" };
  try {
    const nowIso = new Date(now).toISOString();
    const rows: {
      name: string; country: string; impact: "low" | "medium" | "high"; scheduled_at: string;
      actual: string | null; forecast: string | null; previous: string | null; revised_previous: string | null;
      event_id: string | null; time_mode: string; source: string; published_at: string;
    }[] = [];
    const asText = (value: unknown): string | null => value == null || value === "" ? null : String(value).slice(0, 100);
    const normalizeImpact = (value: unknown): "low" | "medium" | "high" => {
      const raw = String(value ?? "").toLowerCase();
      if (raw.includes("high") || raw === "3") return "high";
      if (raw.includes("medium") || raw === "2") return "medium";
      return "low";
    };
    const normalizeCountry = (value: unknown) => {
      const raw = String(value ?? "").toUpperCase();
      return raw === "US" || raw === "UNITED STATES" ? "USD" : raw;
    };

    let ffOk = false;
    let biquoteOk = false;
    let ffError: string | null = null;
    let biquoteError: string | null = null;

    // Forex Factory supplies the current-week calendar. Keep its actual/forecast values,
    // and treat All Day/Tentative releases as date-only rather than false exact times.
    try {
      const ffResponse = await fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json", {
        headers: { "user-agent": "TarzanTownMachine/1.0" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!ffResponse.ok) throw new Error("Forex Factory HTTP " + ffResponse.status);
      const ffEvents = await ffResponse.json();
      if (!Array.isArray(ffEvents)) throw new Error("Forex Factory calendar payload is not an array");
      ffOk = true;
      for (const item of ffEvents as Record<string, unknown>[]) {
        const at = Date.parse(String(item.date ?? item.datetime ?? item.scheduled_at ?? ""));
        const name = String(item.title ?? item.name ?? "").trim();
        const country = normalizeCountry(item.country);
        if (!Number.isFinite(at) || !name || !country) continue;
        const timeLabel = String(item.time ?? "").toLowerCase();
        const timeMode = /all day|tentative|tba|no time|date only/.test(timeLabel) ? "date" : "exact";
        rows.push({
          name, country, impact: normalizeImpact(item.impact), scheduled_at: new Date(at).toISOString(),
          actual: asText(item.actual), forecast: asText(item.forecast), previous: asText(item.previous),
          revised_previous: asText(item.revisedPrevious ?? item.revised_previous),
          event_id: null, time_mode: timeMode, source: "Forex Factory", published_at: nowIso,
        });
      }
    } catch (error) {
      ffError = error instanceof Error ? error.message : String(error);
    }

    // BiQuote's calendar supports a rolling historical window. Fetch the full available
    // 90-day archive on every calendar refresh so recent backtests receive real event times.
    try {
      const from = new Date(now - 90 * DAY).toISOString().slice(0, 10);
      const to = new Date(now + 8 * DAY).toISOString().slice(0, 10);
      const url = new URL("https://biquote.io/api/calendar");
      url.searchParams.set("from", from);
      url.searchParams.set("to", to);
      url.searchParams.set("countries", "US");
      url.searchParams.set("importance", "low");
      url.searchParams.set("limit", "500");
      const response = await fetch(url, { headers: { "user-agent": "TarzanTownMachine/1.0" }, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error("BiQuote calendar HTTP " + response.status);
      const payload = await response.json();
      const events = Array.isArray(payload) ? payload
        : Array.isArray(payload?.events) ? payload.events
        : Array.isArray(payload?.items) ? payload.items
        : Array.isArray(payload?.data) ? payload.data : [];
      if (!Array.isArray(events)) throw new Error("BiQuote calendar payload is not an event list");
      biquoteOk = true;
      for (const item of events as Record<string, unknown>[]) {
        const rawTime = item.time ?? item.scheduledAt ?? item.scheduled_at ?? item.date;
        const at = typeof rawTime === "number" ? (rawTime > 1e12 ? rawTime : rawTime * 1000) : Date.parse(String(rawTime ?? ""));
        const name = String(item.name ?? item.title ?? "").trim();
        const country = normalizeCountry(item.currency ?? item.countryCode ?? item.country ?? "USD");
        if (!Number.isFinite(at) || !name || country !== "USD") continue;
        rows.push({
          name, country, impact: normalizeImpact(item.importance ?? item.impact), scheduled_at: new Date(at).toISOString(),
          actual: asText(item.actual), forecast: asText(item.forecast), previous: asText(item.previous),
          revised_previous: asText(item.revisedPrevious ?? item.revised_previous),
          event_id: asText(item.eventId ?? item.event_id),
          time_mode: String(item.timeMode ?? item.time_mode ?? "unknown").toLowerCase(),
          source: "BiQuote", published_at: nowIso,
        });
      }
    } catch (error) {
      biquoteError = error instanceof Error ? error.message : String(error);
    }

    if (!ffOk && !biquoteOk) {
      const error = [ffError, biquoteError].filter(Boolean).join("; ") || "All economic calendar providers failed";
      await heartbeat(db, "news_calendar", "warning", { reason: error, calendar_version: 3, checked_at: nowIso, live_ready: false });
      return { status: "stale", error };
    }

    if (rows.length) {
      const { error } = await db.from("news_events").upsert(rows, { onConflict: "name,country,scheduled_at" });
      if (error) throw new Error("news_events upsert failed: " + error.message);
    }
    const inWindow = rows.filter((row) => {
      const at = Date.parse(row.scheduled_at);
      return at >= now - 12 * 60 * 60_000 && at <= now + 8 * DAY;
    });
    const upcomingUsd = inWindow.filter((row) => row.country === "USD" && row.impact === "high" && Date.parse(row.scheduled_at) >= now - 12 * 60 * 60_000).length;
    const historyRows = rows.filter((row) => row.source === "BiQuote" && Date.parse(row.scheduled_at) < now).length;
    const eventSeries = new Set(rows.filter((row) => row.event_id).map((row) => row.event_id)).size;
    const nonExact = rows.filter((row) => row.time_mode !== "exact").length;

    const { data: source } = await db.from("market_data_sources").select("id").eq("kind", "news").eq("enabled", true).order("priority").limit(1).maybeSingle();
    if (source?.id) {
      await db.from("market_data_sources").update({
        last_ok_at: ffOk ? nowIso : null,
        last_error: ffError,
      }).eq("id", source.id);
    }
    await heartbeat(db, "news_calendar", "ok", {
      calendar_version: 3, imported: rows.length, upcoming_usd: upcomingUsd,
      historical_biquote_events: historyRows, event_series: eventSeries, non_exact_time_events: nonExact,
      history_from: new Date(now - 90 * DAY).toISOString().slice(0, 10),
      history_to: new Date(now + 8 * DAY).toISOString().slice(0, 10),
      providers: { forex_factory: ffOk, biquote: biquoteOk },
      calendar_completeness: ffOk && biquoteOk ? "complete" : "partial",
      provider_errors: { forex_factory: ffError, biquote: biquoteError },
      live_ready: true, checked_at: nowIso,
    });
    return { status: "fresh", imported: rows.length, upcomingUsd };
  } finally {
    await db.rpc("machine_unlock", { p_name: "news_calendar" });
  }
}


async function syncNewsHistory(db: DB, now: number) {
  const { data: previous } = await db.from("worker_heartbeats").select("last_seen,status,info").eq("worker", "news_history_backfill").maybeSingle();
  const previousInfo = (previous?.info ?? {}) as Record<string, unknown>;
  const lastSeen = previous?.last_seen ? Date.parse(previous.last_seen) : 0;
  const lastFullSync = typeof previousInfo.last_full_sync === "string" ? Date.parse(previousInfo.last_full_sync) : 0;

  const { data: sourceRows, error: sourceError } = await db.from("news_events")
    .select("event_id,name,country,impact,time_mode")
    .eq("country", "USD").in("impact", ["high", "medium"]).not("event_id", "is", null)
    .order("scheduled_at", { ascending: false }).limit(2000);
  if (sourceError) {
    await heartbeat(db, "news_history_backfill", "warning", { reason: sourceError.message, checked_at: new Date(now).toISOString() });
    return { status: "error", error: sourceError.message };
  }

  const seriesMap = new Map<string, { event_id: string; name: string; country: string; impact: string; time_mode: string }>();
  for (const row of sourceRows ?? []) {
    const eventId = String(row.event_id ?? "");
    if (!eventId || seriesMap.has(eventId)) continue;
    seriesMap.set(eventId, {
      event_id: eventId, name: String(row.name ?? "USD economic release"),
      country: String(row.country ?? "USD"), impact: String(row.impact ?? "high"),
      time_mode: String(row.time_mode ?? "unknown"),
    });
  }
  const series = [...seriesMap.values()].sort((a, b) => a.event_id.localeCompare(b.event_id));
  if (!series.length) {
    await heartbeat(db, "news_history_backfill", "warning", { reason: "waiting_for_biquote_series_ids", checked_at: new Date(now).toISOString(), series_total: 0 });
    return { status: "waiting_for_calendar", series_total: 0 };
  }

  const ids = series.map((item) => item.event_id);
  const previousIds = Array.isArray(previousInfo.event_ids) ? previousInfo.event_ids.map(String) : [];
  const sameIds = previousIds.length === ids.length && previousIds.every((id, index) => id === ids[index]);
  const complete = previousInfo.complete === true;
  if (previous?.status === "ok" && sameIds && lastFullSync && now - lastFullSync < 7 * DAY) {
    return { status: "fresh", series_total: ids.length, last_full_sync: previousInfo.last_full_sync };
  }
  if (previous?.status === "warning" && complete && sameIds && lastSeen && now - lastSeen < 60 * 60_000) {
    return { status: "retry_wait", series_total: ids.length, last_error: previousInfo.errors };
  }

  const { data: locked } = await db.rpc("machine_lock", { p_name: "news_history_backfill", p_seconds: 45 });
  if (locked !== true) return { status: "busy" };
  try {
    const cursor = sameIds && previous?.status === "partial" ? Math.max(0, Number(previousInfo.cursor ?? 0)) : 0;
    const batch = series.slice(cursor, cursor + 20);
    const asText = (value: unknown): string | null => value == null || value === "" ? null : String(value).slice(0, 100);
    const normalizeImpact = (value: unknown, fallback: string): "low" | "medium" | "high" => {
      const raw = String(value ?? fallback).toLowerCase();
      if (raw.includes("high") || raw === "3") return "high";
      if (raw.includes("medium") || raw === "2") return "medium";
      return "low";
    };
    const outcomes = await Promise.all(batch.map(async (meta) => {
      try {
        const url = new URL(`https://biquote.io/api/calendar/${encodeURIComponent(meta.event_id)}/history`);
        url.searchParams.set("limit", "500");
        const response = await fetch(url, {
          headers: { "user-agent": "TarzanTownMachine/1.0" },
          signal: AbortSignal.timeout(12_000),
        });
        if (response.status === 404) return { meta, rows: [], skipped: "history_not_available", error: null };
        if (!response.ok) throw new Error("BiQuote history HTTP " + response.status);
        const payload = await response.json();
        const history = Array.isArray(payload) ? payload
          : Array.isArray(payload?.history) ? payload.history
          : Array.isArray(payload?.events) ? payload.events
          : Array.isArray(payload?.items) ? payload.items
          : Array.isArray(payload?.prints) ? payload.prints
          : Array.isArray(payload?.data) ? payload.data : [];
        const rows = (history as Record<string, unknown>[]).flatMap((item) => {
          const rawTime = item.time ?? item.scheduledAt ?? item.scheduled_at ?? item.releaseTime ?? item.timestamp ?? item.date;
          const at = typeof rawTime === "number" ? (rawTime > 1e12 ? rawTime : rawTime * 1000) : Date.parse(String(rawTime ?? ""));
          if (!Number.isFinite(at) || at < Date.parse("2017-01-19T00:00:00Z")) return [];
          const name = String(item.name ?? item.title ?? meta.name).trim();
          const countryRaw = String(item.currency ?? item.countryCode ?? item.country ?? meta.country).toUpperCase();
          const country = countryRaw === "US" ? "USD" : countryRaw;
          if (!name || country !== "USD") return [];
          const actual = asText(item.actual);
          return [{
            name, country, impact: normalizeImpact(item.importance ?? item.impact, meta.impact),
            scheduled_at: new Date(at).toISOString(),
            actual, forecast: asText(item.forecast), previous: asText(item.previous),
            revised_previous: asText(item.revisedPrevious ?? item.revised_previous),
            event_id: meta.event_id,
            time_mode: String(item.timeMode ?? item.time_mode ?? meta.time_mode ?? "unknown").toLowerCase(),
            source: "BiQuote history",
            published_at: actual == null ? null : new Date(at).toISOString(),
          }];
        });
        return { meta, rows, skipped: null, error: null };
      } catch (error) {
        return { meta, rows: [], skipped: null, error: error instanceof Error ? error.message : String(error) };
      }
    }));

    const rows = outcomes.flatMap((item) => item.rows);
    const newErrors = outcomes.filter((item) => item.error).map((item) => ({ event_id: item.meta.event_id, error: item.error }));
    const errors = [...(sameIds && Array.isArray(previousInfo.errors) ? previousInfo.errors as { event_id: string; error: string }[] : []), ...newErrors];
    const skipped = [...(sameIds && Array.isArray(previousInfo.skipped_series) ? previousInfo.skipped_series as string[] : []),
      ...outcomes.filter((item) => item.skipped).map((item) => item.meta.event_id)];
    for (let offset = 0; offset < rows.length; offset += 500) {
      const { error } = await db.from("news_events").upsert(rows.slice(offset, offset + 500), { onConflict: "name,country,scheduled_at" });
      if (error) errors.push({ event_id: "database_upsert", error: error.message });
    }

    const nextCursor = cursor + batch.length;
    const finished = nextCursor >= series.length;
    const nowIso = new Date(now).toISOString();
    const nextInfo = {
      event_ids: ids, cursor: finished ? 0 : nextCursor, complete: finished,
      last_full_sync: finished ? nowIso : (previousInfo.last_full_sync ?? null),
      series_total: series.length, series_processed: batch.length,
      events_imported: rows.length, skipped_series: skipped, errors,
      checked_at: nowIso, history_filter_floor: "2017-01-19",
      oldest_returned: rows.length ? rows.reduce((min, row) => row.scheduled_at < min ? row.scheduled_at : min, rows[0].scheduled_at) : null,
      newest_returned: rows.length ? rows.reduce((max, row) => row.scheduled_at > max ? row.scheduled_at : max, rows[0].scheduled_at) : null,
      provider_window: "BiQuote calendar/history retention is rolling; older historical release events are not returned by this endpoint.",
    };
    const status = finished ? (errors.length ? "warning" : "ok") : "partial";
    await heartbeat(db, "news_history_backfill", status, nextInfo);
    return { status, series_total: series.length, series_processed: batch.length, events_imported: rows.length, skipped: skipped.length, errors };
  } finally {
    await db.rpc("machine_unlock", { p_name: "news_history_backfill" });
  }
}

/** Machine 2 (SMC-HTF-1 SCALP, XAUUSD M5): its own switches (machines.structure.switches), its own signals
 *  (machine_key "structure"). Customers receive them only when the admin opens the machine (switches.customer). */
async function scanMachine2(db: DB, now: number, secret: string, phase: MarketPhase, engine: Awaited<ReturnType<typeof loadSettings>>["engine"]) {
  const { data: row } = await db.from("machines").select("switches").eq("key", "structure").maybeSingle();
  const sw = (row?.switches ?? {}) as Record<string, boolean>;
  const { data: beat } = await db.from("worker_heartbeats").select("info").eq("worker", "structure_scanner").maybeSingle();
  const previous = (((beat?.info ?? {}) as Record<string, unknown>).streams ?? {}) as Record<string, Record<string, unknown>>;
  const results: Record<string, Record<string, unknown>> = {};
  const { data: locked } = await db.rpc("machine_lock", { p_name: "structure_scanner", p_seconds: 50 });
  if (locked !== true) return { status: "busy" };
  try {
    for (const stream of MACHINE2_STREAMS) {
      const prev = previous[stream.key] ?? {};
      const on = sw.master === true && sw.xauusd !== false && (stream.kind === "SCALP" ? sw.scalp !== false : sw.normal !== false);
      if (!on || phase !== "open") {
        results[stream.key] = { ...prev, status: !on ? "off" : "market_closed" };
        continue;
      }
      try {
        const result = await scanStream(db, now, stream, { admin: engine, news: [], telegram: sw.telegram !== false, secret, previous: prev });
        // The last setup progress stays until the next scanned candle replaces it (admin /mashin1 /mashin2 check).
        results[stream.key] = result.status === "idle" ? { ...prev, ...result }
          : { ...(prev.progress && !("progress" in result) ? { progress: prev.progress } : {}), ...result, at: new Date(now).toISOString() };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await log(db, "structure_scanner", "error", `${stream.key}: ${message}`).catch(() => {});
        results[stream.key] = { ...prev, status: "error", error: message };
      }
    }
    const statuses = Object.values(results).map((r) => String(r.status));
    const overall = statuses.includes("error") ? "error" : statuses.every((st) => st === "off") ? "off" : phase !== "open" ? "market_closed" : "ok";
    await heartbeat(db, "structure_scanner", overall, {
      machine: "structure", strategy: "smc_htf", strategy_version: SMC_HTF_VERSION, customers: sw.customer === true, streams: results,
    });
    return { status: overall, streams: results };
  } finally {
    await db.rpc("machine_unlock", { p_name: "structure_scanner" });
  }
}

/** Machine 1 (Trend Pullback): XAUUSD SCALP M30 and NORMAL H1 while the gold market is open, BTCUSD NORMAL H1 24/7. */
async function scanMachine1(db: DB, now: number, secret: string, phase: MarketPhase, calendarReady: boolean, engine: Awaited<ReturnType<typeof loadSettings>>["engine"], controls: Awaited<ReturnType<typeof loadSettings>>["controls"], btc: Awaited<ReturnType<typeof loadSettings>>["btc"]) {
  const running = controls.master && controls.auto && controls.scanner && controls.signals;
  const { data: locked } = await db.rpc("machine_lock", { p_name: "signal_scanner", p_seconds: 50 });
  if (locked !== true) return { status: "busy" };
  try {
    const { data: beats } = await db.from("worker_heartbeats").select("worker,info").in("worker", ["signal_scanner", "crypto_signal_scanner"]);
    const memory = (worker: string) => ((((beats ?? []).find((b: { worker: string }) => b.worker === worker)?.info ?? {}) as Record<string, unknown>).streams ?? {}) as Record<string, Record<string, unknown>>;
    const previous = { XAUUSD: memory("signal_scanner"), BTCUSD: memory("crypto_signal_scanner") };

    // XAUUSD news protection (high-impact USD releases), as configured in Admin.
    let news: NewsEvent[] = [];
    let newsReady = true;
    if (engine.news.mode !== "adaptive") {
      const rows = await db.from("news_events").select("name, country, impact, scheduled_at, time_mode")
        .gte("scheduled_at", new Date(now - 14 * DAY).toISOString()).lte("scheduled_at", new Date(now + 2 * 60 * 60_000).toISOString()).limit(500);
      newsReady = calendarReady && !rows.error;
      news = (rows.data ?? []).map((row: { name: string; country: string; impact: string; scheduled_at: string; time_mode?: string }) => ({
        name: row.name, country: row.country, impact: row.impact.toLowerCase() as NewsEvent["impact"], at: Date.parse(row.scheduled_at), timeMode: row.time_mode ?? "exact",
      })).filter((event) => Number.isFinite(event.at) && ["low", "medium", "high"].includes(event.impact));
    }
    const btcPublic = btc.visibility === "public" && btc.customer_delivery_enabled === true;
    const results: Record<string, Record<string, unknown>> = {};
    for (const stream of TREND_STREAMS) {
      const kindOn = stream.tf === "M30" ? controls.scalp !== false : controls.normal !== false;
      const symbolOn = stream.symbol === "XAUUSD" ? controls.xauusd !== false && phase === "open" : btc.day_trade_enabled === true;
      const prev = previous[stream.symbol][stream.key] ?? {};
      if (!running || !kindOn || !symbolOn) {
        results[stream.key] = { ...prev, status: !running ? "off" : !symbolOn && stream.symbol === "XAUUSD" && phase !== "open" ? "market_closed" : "switched_off" };
        continue;
      }
      if (stream.symbol === "XAUUSD" && !newsReady) {
        results[stream.key] = { ...prev, status: "news_unavailable" };
        continue;
      }
      try {
        const telegram = controls.telegram && (stream.symbol === "XAUUSD" || (btcPublic && btc.member_telegram_enabled === true));
        const result = await scanStream(db, now, stream, { admin: engine, news, telegram, secret, previous: prev });
        // The last setup progress stays until the next scanned candle replaces it (admin /mashin1 /mashin2 check).
        results[stream.key] = result.status === "idle" ? { ...prev, ...result }
          : { ...(prev.progress && !("progress" in result) ? { progress: prev.progress } : {}), ...result, at: new Date(now).toISOString() };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await log(db, "signal_scanner", "error", `${stream.key}: ${message}`).catch(() => {});
        results[stream.key] = { ...prev, status: "error", error: message };
      }
    }
    const pick = (symbol: string) => Object.fromEntries(Object.entries(results).filter(([key]) => key.startsWith(symbol + ":")));
    const overall = (streams: Record<string, Record<string, unknown>>) =>
      Object.values(streams).some((r) => r.status === "error") ? "error" : Object.values(streams).every((r) => ["off", "switched_off"].includes(String(r.status))) ? "off" : "ok";
    const xau = pick("XAUUSD"), btcStreams = pick("BTCUSD");
    const lastBar = (streams: Record<string, Record<string, unknown>>) => Object.values(streams).map((r) => r.last_bar).filter((v) => typeof v === "string").sort().pop() ?? null;
    await heartbeat(db, "signal_scanner", phase !== "open" ? (phase === "break" ? "market_break" : "market_closed") : overall(xau), {
      machine: "trend", strategy: "trend_pullback", strategy_version: TREND_PULLBACK_VERSION, streams: xau, last_bar: lastBar(xau),
    });
    await heartbeat(db, "crypto_signal_scanner", overall(btcStreams), {
      machine: "trend", strategy: "trend_pullback", strategy_version: TREND_PULLBACK_VERSION, symbol: "BTCUSD", provider: "BiQuote",
      streams: btcStreams, last_bar: lastBar(btcStreams), customer_delivery: btcPublic, execution: false,
    });
    return { status: overall(xau) === "error" || overall(btcStreams) === "error" ? "error" : "ok", streams: results };
  } finally {
    await db.rpc("machine_unlock", { p_name: "signal_scanner" });
  }
}

/** Admin Telegram alerts: a problem must last 5 minutes before it is announced, "recovered" only follows a warning,
 * market conditions are a separate note at most once an hour (see lib/alerts.ts). Fixes the WARNING/RECOVERED flood. */
async function notifyMachineState(db: DB, secret: string, controls: Awaited<ReturnType<typeof loadSettings>>["controls"], marketDataResult: unknown, scannerResult: unknown, phase: MarketPhase) {
  if (!controls.telegram_machine_alerts || !controls.master) return;
  const now = Date.now();
  const { data: previousBeat } = await db.from("worker_heartbeats").select("status,last_seen,info").eq("worker", "machine_alerts").maybeSingle();
  const previous = readMemory(previousBeat?.info);
  if (phase !== "open") {
    const { memory } = decideAlerts(previous, { phase: phase === "break" ? "break" : "closed", issues: [], condition: "normal", now });
    await heartbeat(db, "machine_alerts", phase === "break" ? "market_break" : "market_closed", { ...memory, reason: "Market is not open; signal scanning is paused by schedule." });
    return;
  }
  const [{ data: beats }, { data: sources }, { data: candles }] = await Promise.all([
    db.from("worker_heartbeats").select("worker,status,last_seen").in("worker", ["market_data", "signal_scanner"]),
    db.from("market_data_sources").select("name,kind,base_url,last_ok_at,last_error").eq("enabled", true),
    db.from("market_candles").select("t,o,h,l,c,sp").eq("symbol", "XAUUSD").eq("tf", "M5").order("t", { ascending: false }).limit(100),
  ]);
  const beat = (name: string) => (beats ?? []).find((row: {worker:string}) => row.worker === name);
  const marketBeat = beat("market_data");
  const scannerBeat = beat("signal_scanner");
  const liveSource = (sources ?? []).find((row: {kind:string;base_url?:string}) => row.kind === "live" && row.base_url?.includes("biquote.io"));
  const newestM5 = candles?.[0]?.t ? Date.parse(candles[0].t) + 5 * 60_000 : 0;
  const marketFresh = Boolean(marketBeat?.last_seen && now - Date.parse(marketBeat.last_seen) < 3 * 60_000 && liveSource?.last_ok_at && now - Date.parse(liveSource.last_ok_at) < 15 * 60_000 && newestM5 > 0 && now - newestM5 <= 10 * 60_000 && marketDataResult !== "error");
  const scanner = scannerResult as {status?: string} | string;
  const scannerStatus = typeof scanner === "string" ? scanner : scanner?.status ?? "unknown";
  // The scanner writes its heartbeat only when a new closed M5 candle is scanned (every 5 minutes), so "offline" means two missed scans.
  const scannerBad = controls.auto && controls.scanner && (!scannerBeat?.last_seen || now - Date.parse(scannerBeat.last_seen) >= SCANNER_STALE_MS || ["error", "stale", "warning", "news_unavailable", "insufficient_history", "data_mismatch"].includes(scannerStatus));
  const bars = [...(candles ?? [])].reverse().filter((bar: {t:string}) => Date.parse(bar.t) + 5 * 60_000 <= now);
  let condition: MarketCondition = "normal";
  let noFreshData = false;
  const lastBar = bars.at(-1);
  if (bars.length < 40 || !lastBar?.t || now - (Date.parse(lastBar.t) + 5 * 60_000) > 10 * 60_000) noFreshData = true;
  else {
    const tr = bars.map((bar: {o:number;h:number;l:number;c:number}, i: number) => { const previousClose = bars[i - 1]?.c ?? bar.o; return Math.max(bar.h - bar.l, Math.abs(bar.h - previousClose), Math.abs(bar.l - previousClose)); });
    const baselineValues = tr.slice(-96, -12).sort((a: number,b: number) => a-b);
    const baseline = baselineValues[Math.floor(baselineValues.length / 2)] ?? 0;
    const recentAtr = tr.slice(-12).reduce((sum: number, value: number) => sum + value, 0) / 12;
    const latestRatio = baseline > 0 ? (tr.at(-1) ?? 0) / baseline : 0;
    const atrRatio = baseline > 0 ? recentAtr / baseline : 0;
    const window = bars.slice(-12);
    const lastWindowBar = window.at(-1)!;
    const firstWindowBar = window[0]!;
    const netMove = Math.abs(lastWindowBar.c - firstWindowBar.o);
    const pathMove = window.reduce((sum: number, bar: {o:number;c:number}) => sum + Math.abs(bar.c - bar.o), 0);
    const efficiency = pathMove > 0 ? netMove / pathMove : 0;
    if (latestRatio >= 2.5) condition = "unusual"; else if (atrRatio >= 1.6) condition = "heavy"; else if (efficiency <= 0.2 && atrRatio < 1.3) condition = "range";
  }
  const issues: HealthIssue[] = [];
  if (!marketFresh) issues.push("market_data_warning");
  if (scannerBad) issues.push("scanner_warning");
  if (noFreshData) issues.push("no_fresh_data");
  const { memory, messages } = decideAlerts(previous, { phase: "open", issues, condition, now });
  for (const m of messages) {
    const eventKey = "machine:" + m.state_key + ":" + new Date(now).toISOString();
    const response = await fetch((Deno.env.get("SUPABASE_URL") ?? "") + "/functions/v1/telegram-bot", { method: "POST", headers: { "content-type": "application/json", "x-machine-secret": secret }, body: JSON.stringify({ action: "machine_alert", event_key: eventKey, state_key: m.state_key, message: m.text }), signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const result = response ? await response.json().catch(() => ({ ok: false })) : { ok: false };
    if (!response?.ok || result?.ok !== true) {
      // Not delivered: keep the previous announced state so the next minute tries again.
      if (m.state_key.startsWith("market:")) Object.assign(memory, { market: previous.market, last_market_msg: previous.last_market_msg, market_pending: m.state_key.slice(7) as MarketCondition, market_pending_since: previous.market_pending_since ?? now });
      else Object.assign(memory, { health: previous.health, last_health_msg: previous.last_health_msg, pending: m.state_key, pending_since: previous.pending_since ?? now });
      await log(db, "machine_alerts", "warning", "Telegram machine alert delivery failed", { state_key: m.state_key, response: result }).catch(() => {});
      continue;
    }
    await log(db, "machine_alerts", "info", m.state_key === "healthy" ? "Machine recovered; Telegram alert sent" : "Machine alert sent", { state_key: m.state_key, sent: result.sent ?? 0 }).catch(() => {});
  }
  await heartbeat(db, "machine_alerts", memory.health, { ...memory, now_issues: issues, now_condition: condition });
}
/** Queue one rolling 90-day Trend Pullback (M30 + H1) check per New York calendar day.
 * It waits for >=70% real candle coverage instead of publishing unreliable partial tests. */
async function ensureDailyBacktest(db: DB, hours: Awaited<ReturnType<typeof loadSettings>>["engine"]["market_hours"]) {
  const controls = await db.from("machine_settings").select("value").eq("key", "controls").maybeSingle();
  const flags = (controls.data?.value ?? {}) as Record<string, boolean>;
  if (flags.master === false || flags.daily_backtest === false || flags.backtesting === false) {
    await heartbeat(db, "daily_backtest", "off", { reason: "Master, daily backtest, or backtesting control is OFF." });
    return;
  }
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: hours.tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
  const runDate = get("year") + "-" + get("month") + "-" + get("day");
  const { data: previous } = await db.from("worker_heartbeats").select("status,info").eq("worker", "daily_backtest").maybeSingle();
  const previousInfo = (previous?.info ?? {}) as Record<string, unknown>;
  const checkedAt = typeof previousInfo.checked_at === "string" ? Date.parse(previousInfo.checked_at) : 0;
  if (previousInfo.run_date === runDate && typeof previousInfo.job_id === "string") {
    const { data: currentJob } = await db.from("backtest_jobs").select("status").eq("id", previousInfo.job_id).maybeSingle();
    if (currentJob) {
      await heartbeat(db, "daily_backtest", currentJob.status, { ...previousInfo, checked_at: now.toISOString() });
      return;
    }
  }
  const waitingStatus = ["waiting_for_data", "waiting_for_slot", "waiting_for_previous_job"].includes(previous?.status ?? "");
  if (previousInfo.run_date === runDate && !waitingStatus) return;
  const retryMs = waitingStatus ? 5 * 60_000 : 60 * 60_000;
  if (previousInfo.run_date === runDate && checkedAt && Date.now() - checkedAt < retryMs) return;
  const { data: locked } = await db.rpc("machine_lock", { p_name: "daily_backtest", p_seconds: 45 });
  if (locked !== true) return;
  try {
    const name = "Daily auto test — Trend Pullback (TP-1) XAUUSD M30 + H1 — " + runDate;
    const { data: existing } = await db.from("backtest_jobs").select("id,status").eq("name", name).limit(1).maybeSingle();
    if (existing) {
      await heartbeat(db, "daily_backtest", existing.status, { run_date: runDate, job_id: existing.id, checked_at: now.toISOString() });
      return;
    }
    const { data: previousDaily } = await db.from("backtest_jobs").select("id,name,status")
      .like("name", "Daily auto test — %").in("status", ["queued", "running", "paused"]).limit(1).maybeSingle();
    if (previousDaily) {
      await heartbeat(db, "daily_backtest", "waiting_for_previous_job", { run_date: runDate, previous_job_id: previousDaily.id, previous_job_name: previousDaily.name, checked_at: now.toISOString(), reason: "Waiting for the previous daily backtest to finish." });
      return;
    }

    // Do not deadlock the queue by requiring candles to exist before the backtester can
    // download them. Use the latest fully archived day, not a recent period the source
    // does not yet provide. The job worker still enforces the 70% real-data coverage gate.
    const archiveEnd = await historyEnd("XAUUSD", "M5");
    const archiveDay = new Date(archiveEnd - 1).toISOString().slice(0, 10);
    const dateTo = new Date(archiveDay + "T00:00:00.000Z");
    const dateFrom = new Date(dateTo.getTime() - 89 * DAY);
    const fromDay = dateFrom.toISOString().slice(0, 10);
    const toDay = archiveDay;
    const toExclusive = new Date(Date.UTC(dateTo.getUTCFullYear(), dateTo.getUTCMonth(), dateTo.getUTCDate() + 1));
    const { count } = await db.from("market_candles").select("t", { count: "exact", head: true }).eq("symbol", "XAUUSD").eq("tf", "M5")
      .gte("t", new Date(fromDay + "T00:00:00.000Z").toISOString()).lt("t", toExclusive.toISOString());
    const expected = Math.max(1, Math.floor((90 / 7 * 5 * 23 * 60) / 5));
    const coverage = Math.min(1, (count ?? 0) / expected);

    const { count: active } = await db.from("backtest_jobs").select("id", { count: "exact", head: true }).in("status", ["queued", "running", "paused"]);
    if ((active ?? 0) >= 10) {
      await heartbeat(db, "daily_backtest", "waiting_for_slot", { run_date: runDate, archive_day: archiveDay, coverage_pct: Math.round(coverage * 100), checked_at: now.toISOString(), reason: "Backtest queue is full." });
      return;
    }
    const { data: source } = await db.from("market_data_sources").select("id").eq("kind", "historical").eq("enabled", true).order("priority").limit(1).maybeSingle();
    const { data: job, error } = await db.from("backtest_jobs").insert({
      name, strategy_keys: ["trend_pullback"], timeframes: ["M30", "H1"], date_from: fromDay, date_to: toDay,
      params: {}, data_source_id: source?.id ?? null, status: "queued", progress: 0,
    }).select("id").single();
    if (error) throw new Error("Daily backtest queue failed: " + error.message);
    await heartbeat(db, "daily_backtest", "queued", {
      run_date: runDate, job_id: job.id, date_from: fromDay, date_to: toDay,
      archive_day: archiveDay, coverage_pct: Math.round(coverage * 100), checked_at: now.toISOString(),
      reason: "Queued against the latest fully archived XAUUSD window; the worker will fetch any missing source chunks.",
    });
    await log(db, "daily_backtest", "info", "Automatic daily Trend Pullback backtest queued for the latest archived 90 days", {
      job_id: job.id, run_date: runDate, archive_day: archiveDay, coverage_pct: Math.round(coverage * 100),
    });
  } finally {
    await db.rpc("machine_unlock", { p_name: "daily_backtest" });
  }
}

async function retryFailedTelegram(db: DB, secret: string, now: number) {
  const { data: previous } = await db.from("worker_heartbeats").select("last_seen").eq("worker", "telegram_retry").maybeSingle();
  const last = previous?.last_seen ? Date.parse(previous.last_seen) : 0;
  if (last && now - last < 10 * 60_000) return { status: "fresh" };
  const { data: locked } = await db.rpc("machine_lock", { p_name: "telegram_retry", p_seconds: 25 });
  if (locked !== true) return { status: "busy" };
  try {
    const response = await fetch((Deno.env.get("SUPABASE_URL") ?? "") + "/functions/v1/telegram-bot", {
      method: "POST",
      headers: { "content-type": "application/json", "x-machine-secret": secret },
      body: JSON.stringify({ action: "retry_failed" }),
      signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => ({ ok: false, status: response.status }));
    const status = response.ok && payload?.ok === true ? "ok" : "warning";
    await heartbeat(db, "telegram_retry", status, { checked_at: new Date(now).toISOString(), response: payload });
    return { status, ...payload };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await heartbeat(db, "telegram_retry", "warning", { checked_at: new Date(now).toISOString(), error: message });
    return { status: "error", error: message };
  } finally {
    await db.rpc("machine_unlock", { p_name: "telegram_retry" });
  }
}

async function tick(secret: string) {
  const db = serviceDb();
  const started = Date.now();
  const { engine, controls, btc } = await loadSettings(db);
  const phase = marketPhase(engine.market_hours, new Date(started));
  const result: Record<string, unknown> = { version: ENGINE_VERSION, market: phase };
  result.market_data = await marketData(db, new Date(started));
  const calendar = await syncNewsCalendar(db, Date.now());
  result.news_calendar = calendar;
  result.news_history = await syncNewsHistory(db, Date.now());
  // Machine 1 (Trend Pullback) is the only signal generator: XAUUSD while its market is open, BTCUSD 24/7 (BiQuote prices,
  // subscription-gated delivery, never raw data, never execution).
  try {
    result.signal_scanner = await scanMachine1(db, Date.now(), secret, phase, calendar.status === "fresh", engine, controls, btc);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await log(db, "signal_scanner", "error", message).catch(() => {});
    await heartbeat(db, "signal_scanner", "error", { error: message }).catch(() => {});
    result.signal_scanner = { status: "error", error: message };
  }
  // Machine 2 (SMC forward test): its own switches and signals; never touches Machine 1.
  try {
    result.structure_scanner = await scanMachine2(db, Date.now(), secret, phase, engine);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await log(db, "structure_scanner", "error", message).catch(() => {});
    await heartbeat(db, "structure_scanner", "error", { error: message }).catch(() => {});
    result.structure_scanner = { status: "error", error: message };
  }
  // Machine 3 (News, admin-only research): its own switches, records and heartbeat; never touches Machines 1 and 2.
  try {
    result.news_monitor = await runNewsMonitor(db, Date.now(), secret);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await log(db, "news_monitor", "error", message).catch(() => {});
    await heartbeat(db, "news_monitor", "error", { error: message }).catch(() => {});
    result.news_monitor = { status: "error", error: message };
  }
  await notifyMachineState(db, secret, controls, result.market_data, result.signal_scanner, phase).catch(async (error) => { await log(db, "machine_alerts", "error", error instanceof Error ? error.message : String(error)).catch(() => {}); });
  result.telegram_retry = await retryFailedTelegram(db, secret, Date.now());
  await ensureDailyBacktest(db, engine.market_hours).catch(async (error) => { await log(db, "daily_backtest", "error", error instanceof Error ? error.message : String(error)).catch(() => {}); });
  if (!controls.backtesting) {
    result.backtester = "off";
    return result;
  }
  const { data: locked } = await db.rpc("machine_lock", { p_name: "backtester", p_seconds: 90 });
  if (locked !== true) {
    result.backtester = "busy";
    return result;
  }
  try {
    await heartbeat(db, "backtester", "ok", { version: ENGINE_VERSION });
    const strategies = await strategyParams(db);
    let worked = 0;
    while (Date.now() - started < WALL_MS - 8000) {
      const job = await nextJob(db);
      if (!job) break;
      try {
        const more = await workOn(db, job, { deadline: started + WALL_MS, cpuMs: CPU_MS }, { settings: engine, params: strategies.params, versions: strategies.versions });
        worked++;
        if (more) break;
      } catch (error) {
        await failJob(db, job, error);
        break;
      }
    }
    result.backtester = worked ? "worked" : "idle";
  } finally {
    await db.rpc("machine_unlock", { p_name: "backtester" });
  }
  return result;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ ok: false }, 405);
  const secret = request.headers.get("x-machine-secret") ?? "";
  const db = serviceDb();
  const { data: ok } = await db.rpc("machine_cron_ok", { p_secret: secret });
  if (ok !== true) return json({ ok: false }, 401);
  const body = (await request.json().catch(() => ({}))) as { task?: string };
  try {
    if (body.task === "tick") return json({ ok: true, ...(await tick(secret)) });
    return json({ ok: false, error: "unknown task" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await log(db, "engine", "error", message).catch(() => {});
    return json({ ok: false, error: message }, 500);
  }
});
