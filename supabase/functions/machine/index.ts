// The XAUUSD Trading Machine engine, as a Supabase Edge Function.
import { heartbeat, loadSettings, log, markSource, serviceDb, sourceEnabled, strategyParams, candles as loadCandles, type DB } from "./lib/db.ts";
import { decideAlerts, readMemory, SCANNER_STALE_MS, type HealthIssue, type MarketCondition } from "./lib/alerts.ts";
import { dueTimeframes, rangeChunks, storeRange, storeWindow } from "./lib/biquote.ts";
import { historyEnd } from "./lib/algospecial.ts";

import { runCryptoBackfill } from "./lib/crypto_backfill.ts";
import { scanCryptoResearch } from "./lib/crypto_scanner.ts";
import { setupDiagnostics as bbrSetupDiagnostics } from "./engine/strategies/bbr_fvg.ts";
import { ENGINE_VERSION, failJob, nextJob, workOn } from "./lib/jobs.ts";
import { runSegment, newState } from "./engine/backtest.ts";
import { STRATEGIES } from "./engine/strategies/index.ts";
import type { NewsEvent } from "./engine/types.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const WALL_MS = 45_000;
const CPU_MS = 900;
const DAY = 86_400_000;
const SIGNAL_TF = "M5" as const;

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
  const frames: Array<"M5" | "M15" | "H1" | "H4"> = [];
  if (minute % 5 === 0) frames.push("M5");
  if (minute % 15 === 0) frames.push("M15");
  if (minute === 0) frames.push("H1", "H4");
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

async function scanLiveSignal(db: DB, now: number, secret: string, calendarReady: boolean, engine: Awaited<ReturnType<typeof loadSettings>>["engine"], controls: Awaited<ReturnType<typeof loadSettings>>["controls"]) {
  if (!(controls.master && controls.auto && controls.scanner && controls.signals)) return { status: "off" };
  const { data: locked } = await db.rpc("machine_lock", { p_name: "signal_scanner", p_seconds: 50 });
  if (locked !== true) return { status: "busy" };
  try {
    const [{ data: latest }, { data: previous }] = await Promise.all([
      db.from("market_candles").select("t").eq("symbol", "XAUUSD").eq("tf", SIGNAL_TF).order("t", { ascending: false }).limit(1).maybeSingle(),
      db.from("worker_heartbeats").select("info,last_seen").eq("worker", "signal_scanner").maybeSingle(),
    ]);
    if (!latest?.t) { await heartbeat(db, "signal_scanner", "warning", { reason: "no_m5_data" }); return { status: "no_data" }; }
    const lastOpen = Date.parse(latest.t);
    const closeAt = lastOpen + 5 * 60_000;
    const maxBarAge = Math.max(engine.risk.stale_data_seconds * 1000, 10 * 60_000);
    if (!Number.isFinite(lastOpen) || closeAt > now || now - closeAt > maxBarAge) {
      await heartbeat(db, "signal_scanner", "stale", { last_bar: latest.t, close_at: new Date(closeAt).toISOString(), max_bar_age_ms: maxBarAge });
      return { status: "stale" };
    }
    const previousInfo = (previous?.info ?? {}) as Record<string, unknown>;
    const lastScanned = typeof previousInfo.last_bar === "string" ? previousInfo.last_bar : null;
    if (lastScanned === latest.t) return { status: "idle", last_bar: latest.t };

    const [{ data: configuredStrategies, error: strategyError }, strategyState] = await Promise.all([
      db.from("strategies").select("key,enabled,implemented,current_version,sort")
        .eq("enabled", true).eq("implemented", true).order("sort"),
      strategyParams(db),
    ]);
    if (strategyError) throw new Error("load enabled strategies: " + strategyError.message);
    const builtKeys = new Set(STRATEGIES.map((item) => item.key));
    const strategyKeys = (configuredStrategies ?? [])
      .map((item: { key: string }) => item.key)
      .filter((key: string) => builtKeys.has(key));
    const hasPrimary = STRATEGIES.some((item) => strategyKeys.includes(item.key) && item.primary && Boolean(item.setup));
    if (!hasPrimary) {
      await heartbeat(db, "signal_scanner", "off", { reason: "no_enabled_primary_strategy", enabled_strategies: strategyKeys, last_bar: latest.t });
      return { status: "no_enabled_primary_strategy", enabled_strategies: strategyKeys };
    }

    // The live scanner evaluates every enabled, implemented XAUUSD strategy through the same
    // shared engine used by backtests. Non-primary strategies (e.g. Technical) act as filters.
    const from = now - 14 * DAY;
    const [entry, setup, context] = await Promise.all([
      loadCandles(db, "XAUUSD", "M5", from, now + 1),
      loadCandles(db, "XAUUSD", "H1", from, now + 1),
      loadCandles(db, "XAUUSD", "H4", from, now + 1),
    ]);
    if (entry.t.length < 200 || setup.t.length < 20 || context.t.length < 10) {
      await heartbeat(db, "signal_scanner", "warning", { reason: "insufficient_history", bars: { M5: entry.t.length, H1: setup.t.length, H4: context.t.length }, last_bar: latest.t, enabled_strategies: strategyKeys });
      return { status: "insufficient_history" };
    }
    if (new Date(entry.t[entry.t.length - 1]).toISOString() !== new Date(lastOpen).toISOString()) {
      await heartbeat(db, "signal_scanner", "warning", { reason: "latest_candle_mismatch", last_bar: latest.t });
      return { status: "data_mismatch" };
    }

    if (engine.news.mode !== "adaptive" && !calendarReady) {
      await heartbeat(db, "signal_scanner", "warning", { reason: "news_calendar_unavailable", last_bar: latest.t });
      return { status: "news_unavailable" };
    }
    const newsRows = await db.from("news_events").select("name, country, impact, scheduled_at, time_mode")
      .gte("scheduled_at", new Date(now - 14 * DAY).toISOString())
      .lte("scheduled_at", new Date(now + 2 * 60 * 60_000).toISOString()).limit(500);
    if (newsRows.error && engine.news.mode !== "adaptive") {
      await heartbeat(db, "signal_scanner", "warning", { reason: "news_calendar_query_failed", last_bar: latest.t });
      return { status: "news_unavailable" };
    }
    const news: NewsEvent[] = (newsRows.data ?? []).map((row: { name: string; country: string; impact: string; scheduled_at: string; time_mode?: string }) => ({
      name: row.name, country: row.country, impact: row.impact.toLowerCase() as NewsEvent["impact"], at: Date.parse(row.scheduled_at), timeMode: row.time_mode ?? "exact",
    })).filter((event) => Number.isFinite(event.at) && ["low", "medium", "high"].includes(event.impact));

    const run = runSegment({
      entry, setup, context, from: entry.t[0], to: lastOpen + 1,
      strategies: strategyKeys, params: strategyState.params, settings: engine, news,
      costs: { spread: null, minSpread: engine.trade.min_spread, slippage: engine.trade.slippage, commission: engine.trade.commission },
      maxHoldHours: engine.trade.max_hold_intraday_hours, final: false, state: newState(),
    });

    const newSetups = run.state.open.filter((position) => position.createdAt === closeAt);
    const setupAlerts: unknown[] = [];
    if (controls.telegram_machine_alerts) {
      for (const newSetup of newSetups) {
        const streamKey = newSetup.stream.replace(/[^a-z0-9_]/gi, "_");
        try {
          const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-bot`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-machine-secret": secret },
            body: JSON.stringify({
              action: "machine_alert",
              event_key: `setup:XAUUSD:${streamKey}:${newSetup.timeframe}:${latest.t}`,
              state_key: "xauusd_setup_found",
              message: `🔎 <b>XAUUSD SETUP FOUND — ENTRY WAITING</b>\nStrategy: <b>${newSetup.strategies.join(" + ")}</b>\nSetup: <b>${newSetup.stream}</b> · ${newSetup.timeframe}\nDirection: <b>${newSetup.dir === 1 ? "BUY" : "SELL"}</b>\nPlanned Entry: <b>${newSetup.entry.toFixed(3)}</b>\nStop Loss: <b>${newSetup.sl.toFixed(3)}</b>\nTake Profit: <b>${newSetup.tp1.toFixed(3)}</b>\n\nSetup alert only. No customer signal is sent until the entry is filled.`,
            }),
            signal: AbortSignal.timeout(20_000),
          });
          setupAlerts.push(await response.json().catch(() => ({ ok: false, status: response.status })));
        } catch (error) {
          setupAlerts.push({ ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
    }

    const previousOpen = lastScanned ? Date.parse(lastScanned) : NaN;
    const gapBars = Number.isFinite(previousOpen) ? (lastOpen - previousOpen) / (5 * 60_000) : Infinity;
    // Never emit a delayed entry from an old session after the market was closed or scanner paused.
    const previousClose = gapBars >= 0 && gapBars <= 2 ? previousOpen + 5 * 60_000 : lastOpen;
    const positions = [...run.state.open, ...run.trades.map((trade) => trade.position)];
    const newlyFilled = positions
      .filter((position) => position.filledAt !== null && position.filledAt >= previousClose && position.filledAt <= closeAt)
      .filter((position, index, all) => all.findIndex((other) => other.stream === position.stream && other.createdAt === position.createdAt) === index);

    const recent = await db.from("trading_signals").select("id")
      .eq("symbol", "XAUUSD").gte("created_at", new Date(now - DAY).toISOString());
    if (recent.error) throw new Error("load recent XAUUSD signals: " + recent.error.message);
    const recentIds = (recent.data ?? []).map((row: { id: string }) => row.id);
    const recentAnalyses = recentIds.length
      ? await db.from("signal_analysis").select("details").in("signal_id", recentIds)
      : { data: [], error: null };
    if (recentAnalyses.error) throw new Error("load recent signal strategies: " + recentAnalyses.error.message);
    const dailyCounts = new Map<string, number>();
    for (const row of recentAnalyses.data ?? []) {
      const details = (row.details ?? {}) as Record<string, unknown>;
      const stream = typeof details.strategy === "string" ? details.strategy : "";
      if (stream) dailyCounts.set(stream, (dailyCounts.get(stream) ?? 0) + 1);
    }

    const createdSignals: string[] = [];
    const telegram: unknown[] = [];
    for (const candidate of newlyFilled) {
      const stream = candidate.stream;
      const dedupeKey = `XAUUSD:${stream}:${candidate.timeframe}:entry:${new Date(candidate.createdAt).toISOString()}`;
      const { data: existing, error: existingError } = await db.from("trading_signals").select("id").eq("dedupe_key", dedupeKey).maybeSingle();
      if (existingError) throw new Error("check duplicate signal: " + existingError.message);
      let signalId = existing?.id as string | undefined;

      if (!signalId) {
        const limit = engine.risk.max_signals_per_day;
        if (limit && (dailyCounts.get(stream) ?? 0) >= limit) continue;
        const filledAt = candidate.filledAt!;
        const inserted = await db.from("trading_signals").insert({
          symbol: "XAUUSD",
          direction: candidate.dir === 1 ? "buy" : "sell",
          entry: candidate.fill,
          sl: candidate.sl0,
          tp1: candidate.tp1,
          tp2: candidate.tp2 ?? null,
          tp3: candidate.tp3 ?? null,
          status: "active",
          created_at: new Date(filledAt).toISOString(),
          dedupe_key: dedupeKey,
        }).select("id").single();
        if (inserted.error) {
          if (inserted.error.code === "23505") {
            const { data: duplicate } = await db.from("trading_signals").select("id").eq("dedupe_key", dedupeKey).maybeSingle();
            signalId = duplicate?.id as string | undefined;
          } else {
            throw new Error("save entry signal: " + inserted.error.message);
          }
        } else {
          signalId = inserted.data?.id as string | undefined;
          dailyCounts.set(stream, (dailyCounts.get(stream) ?? 0) + 1);
        }
      }
      if (!signalId) continue;

      const risk = Math.abs(candidate.fill - candidate.sl0);
      const analysis = await db.from("signal_analysis").upsert({
        signal_id: signalId,
        details: {
          strategy: stream,
          strategies: candidate.strategies,
          strategy_version: strategyState.versions[stream] ?? null,
          strategy_versions: Object.fromEntries(candidate.strategies.map((key) => [key, strategyState.versions[key] ?? null])),
          timeframe: candidate.timeframe,
          order_type: candidate.type,
          direction: candidate.dir === 1 ? "buy" : "sell",
          risk_distance: risk,
          // RR of the strategy's own final target (TP3, else TP2); TP1 is only the first partial at 1R.
          rr: risk > 0 ? Math.abs((candidate.tp3 ?? candidate.tp2 ?? candidate.tp1) - candidate.fill) / risk : null,
          rr_tp1: risk > 0 ? Math.abs(candidate.tp1 - candidate.fill) / risk : null,
          rr_tp2: risk > 0 && candidate.tp2 != null ? Math.abs(candidate.tp2 - candidate.fill) / risk : null,
          rr_tp3: risk > 0 && candidate.tp3 != null ? Math.abs(candidate.tp3 - candidate.fill) / risk : null,
          reasons: candidate.reasons,
          session: candidate.session,
          setup_created_at: new Date(candidate.createdAt).toISOString(),
          entry_filled_at: new Date(candidate.filledAt!).toISOString(),
          entry_confirmed: true,
        },
      }, { onConflict: "signal_id" });
      if (analysis.error) throw new Error("save entry analysis: " + analysis.error.message);

      if (controls.telegram) {
        try {
          const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-bot`, {
            method: "POST", headers: { "content-type": "application/json", "x-machine-secret": secret },
            body: JSON.stringify({ action: "signal", signal_id: signalId }),
            signal: AbortSignal.timeout(20_000),
          });
          telegram.push({ signal_id: signalId, ...(await response.json().catch(() => ({ ok: false, status: response.status }))) });
        } catch (error) {
          telegram.push({ signal_id: signalId, ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
      createdSignals.push(signalId);
    }

    const result = createdSignals.length ? "entry_confirmed" : newSetups.length ? "setup_found_waiting_entry" : "no_new_setup_or_entry";
    const setupCounts = Object.fromEntries(Object.entries(run.state.counts).filter(([key]) => key.endsWith(":setups")));
    const setupChecks = strategyKeys.includes("bbr_fvg") ? bbrSetupDiagnostics(entry) : null;
    await heartbeat(db, "signal_scanner", "ok", {
      result, signal_ids: createdSignals, setup_candle: newSetups.length ? latest.t : null,
      last_bar: latest.t, enabled_strategies: strategyKeys, setups_seen: setupCounts,
      setup_alerts: setupAlerts, setup_checks: setupChecks, telegram,
    });
    return { status: result, signal_ids: createdSignals, setup_alerts: setupAlerts, telegram, enabled_strategies: strategyKeys, last_bar: latest.t };
  } finally {
    await db.rpc("machine_unlock", { p_name: "signal_scanner" });
  }
}

/**
 * Send idempotent start/end notifications for each configured trading session.
 * Sessions are informational for BTC research and never gate the 24/7 BTC scanner.
 * Only Admin/Super Admin Telegram links receive these machine alerts.
 */
async function notifySessionTransitions(db: DB, secret: string, controls: Awaited<ReturnType<typeof loadSettings>>["controls"], now: Date) {
  if (!controls.telegram_machine_alerts || !controls.master) return { status: "off" };
  const { data: setting, error } = await db.from("machine_settings").select("value").eq("key", "sessions").maybeSingle();
  if (error) throw new Error("load trading sessions: " + error.message);
  const value = (setting?.value ?? {}) as { list?: Array<{ key?: string; name?: string; tz?: string; start?: string; end?: string }> };
  const sessions = Array.isArray(value.list) ? value.list : [];
  const partsFor = (date: Date, tz: string) => new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {} as Record<string, string>);
  let sent = 0, due = 0;
  for (const session of sessions) {
    if (!session.key || !session.name || !session.tz || !session.start || !session.end) continue;
    const local = partsFor(now, session.tz);
    // FX sessions are weekday sessions; never announce a weekend as an active market session.
    if (local.weekday === "Sat" || local.weekday === "Sun") continue;
    const localDate = local.year + "-" + local.month + "-" + local.day;
    const minuteOfDay = Number(local.hour) * 60 + Number(local.minute);
    for (const phase of ["start", "end"] as const) {
      const scheduled = phase === "start" ? session.start : session.end;
      const [hour, minute] = scheduled.split(":").map(Number);
      if (!Number.isFinite(hour) || !Number.isFinite(minute)) continue;
      const delta = minuteOfDay - (hour * 60 + minute);
      // Cron runs every minute. A short grace window catches a delayed tick without sending stale alerts.
      if (delta < 0 || delta > 3) continue;
      const eventKey = `session:${session.key}:${localDate}:${phase}`;
      const { data: prior, error: priorError } = await db.from("machine_alert_events")
        .select("status").eq("event_key", eventKey).maybeSingle();
      if (priorError) throw new Error("load session alert state: " + priorError.message);
      if (prior?.status === "sent") continue;
      due++;
      const eventAt = new Date(now.getTime() - delta * 60_000);
      const mogadishu = partsFor(eventAt, "Africa/Mogadishu");
      const mogadishuTime = mogadishu.hour + ":" + mogadishu.minute;
      const started = phase === "start";
      const message = [
        started ? "🟢 <b>" + session.name.toUpperCase() + " SESSION STARTED</b>" : "🔴 <b>" + session.name.toUpperCase() + " SESSION ENDED</b>",
        "",
        "Session time: <b>" + scheduled + " " + session.tz + "</b>",
        "Mogadishu time: <b>" + mogadishuTime + "</b>",
        started ? "The session is now open." : "The session is now closed.",
      ].join("\n");
      const response = await fetch((Deno.env.get("SUPABASE_URL") ?? "") + "/functions/v1/telegram-bot", {
        method: "POST",
        headers: { "content-type": "application/json", "x-machine-secret": secret },
        body: JSON.stringify({ action: "machine_alert", event_key: eventKey, state_key: "session_" + phase, message }),
        signal: AbortSignal.timeout(20_000),
      });
      const result = await response.json().catch(() => ({ ok: false, status: response.status }));
      if (!response.ok || result?.ok !== true) {
        await log(db, "session_alerts", "warning", "Session Telegram notification failed", { event_key: eventKey, response: result }).catch(() => {});
      } else {
        sent += Number(result.sent ?? 0);
      }
    }
  }
  await heartbeat(db, "session_alerts", "ok", { sent, due, checked_at: now.toISOString() });
  return { status: "ok", sent, due };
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
/** Queue one rolling 30-day BBR + FVG M5 validation per New York calendar day.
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
    const name = "Daily auto test — BBR FVG M5 — " + runDate;
    const { data: existing } = await db.from("backtest_jobs").select("id,status").eq("name", name).limit(1).maybeSingle();
    if (existing) {
      await heartbeat(db, "daily_backtest", existing.status, { run_date: runDate, job_id: existing.id, checked_at: now.toISOString() });
      return;
    }
    const { data: previousDaily } = await db.from("backtest_jobs").select("id,name,status")
      .like("name", "Daily auto test — BBR FVG M5 — %").in("status", ["queued", "running", "paused"]).limit(1).maybeSingle();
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
    const dateFrom = new Date(dateTo.getTime() - 29 * DAY);
    const fromDay = dateFrom.toISOString().slice(0, 10);
    const toDay = archiveDay;
    const toExclusive = new Date(Date.UTC(dateTo.getUTCFullYear(), dateTo.getUTCMonth(), dateTo.getUTCDate() + 1));
    const { count } = await db.from("market_candles").select("t", { count: "exact", head: true }).eq("symbol", "XAUUSD").eq("tf", "M5")
      .gte("t", new Date(fromDay + "T00:00:00.000Z").toISOString()).lt("t", toExclusive.toISOString());
    const expected = Math.max(1, Math.floor((30 / 7 * 5 * 23 * 60) / 5));
    const coverage = Math.min(1, (count ?? 0) / expected);

    const { count: active } = await db.from("backtest_jobs").select("id", { count: "exact", head: true }).in("status", ["queued", "running", "paused"]);
    if ((active ?? 0) >= 10) {
      await heartbeat(db, "daily_backtest", "waiting_for_slot", { run_date: runDate, archive_day: archiveDay, coverage_pct: Math.round(coverage * 100), checked_at: now.toISOString(), reason: "Backtest queue is full." });
      return;
    }
    const { data: source } = await db.from("market_data_sources").select("id").eq("kind", "historical").eq("enabled", true).order("priority").limit(1).maybeSingle();
    const { data: job, error } = await db.from("backtest_jobs").insert({
      name, strategy_keys: ["bbr_fvg"], timeframes: ["M5"], date_from: fromDay, date_to: toDay,
      params: {}, data_source_id: source?.id ?? null, status: "queued", progress: 0,
    }).select("id").single();
    if (error) throw new Error("Daily backtest queue failed: " + error.message);
    await heartbeat(db, "daily_backtest", "queued", {
      run_date: runDate, job_id: job.id, date_from: fromDay, date_to: toDay,
      archive_day: archiveDay, coverage_pct: Math.round(coverage * 100), checked_at: now.toISOString(),
      reason: "Queued against the latest fully archived XAUUSD window; the worker will fetch any missing source chunks.",
    });
    await log(db, "daily_backtest", "info", "Automatic daily BBR + FVG M5 backtest queued for latest archived window", {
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
  // BTCUSD runs 24/7 from BiQuote data. When Admin enables public delivery, signals are subscription-gated.
  // Raw market data is never exposed, and live execution remains disabled.
  // Existing BTC research trades keep monitoring even if global switches pause new entries.
  // The per-setup switches only stop new setups; an already OPEN trade is still tracked to TP/SL.
  // BTC entries use the machine master/auto/scanner controls, independently of XAUUSD market hours.
  const btcCanOpen = controls.master && controls.auto && controls.scanner;
  const btcRuntimeSettings = { ...btc, allow_new_setups: btcCanOpen };
  try {
    result.crypto_signal_scanner = await scanCryptoResearch(db, Date.now(), engine, btcRuntimeSettings, secret);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await log(db, "crypto_signal_scanner", "error", message).catch(() => {});
    await heartbeat(db, "crypto_signal_scanner", "error", {
      error: message, at: new Date().toISOString(), symbol: "BTCUSD",
      customer_delivery: false, member_telegram_delivery: false, execution: false,
    }).catch(() => {});
    result.crypto_signal_scanner = { status: "error", error: message };
  }
  const calendar = await syncNewsCalendar(db, Date.now());
  result.news_calendar = calendar;
  result.news_history = await syncNewsHistory(db, Date.now());
  if (phase !== "open") {
    const { data: latest } = await db.from("market_candles").select("t").eq("symbol", "XAUUSD").eq("tf", SIGNAL_TF).order("t", { ascending: false }).limit(1).maybeSingle();
    const status = phase === "break" ? "market_break" : "market_closed";
    await heartbeat(db, "signal_scanner", status, { reason: "Waiting for the configured XAUUSD market schedule to reopen.", last_bar: latest?.t ?? null });
    result.signal_scanner = { status, last_bar: latest?.t ?? null };
  } else {
    try {
      result.signal_scanner = await scanLiveSignal(db, Date.now(), secret, calendar.status === "fresh", engine, controls);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await log(db, "signal_scanner", "error", message).catch(() => {});
      await heartbeat(db, "signal_scanner", "error", { error: message }).catch(() => {});
      result.signal_scanner = { status: "error", error: message };
    }
  }
  await notifyMachineState(db, secret, controls, result.market_data, result.signal_scanner, phase).catch(async (error) => { await log(db, "machine_alerts", "error", error instanceof Error ? error.message : String(error)).catch(() => {}); });
  result.session_alerts = await notifySessionTransitions(db, secret, controls, new Date()).catch(async (error) => { const message = error instanceof Error ? error.message : String(error); await log(db, "session_alerts", "error", message).catch(() => {}); return { status: "error", error: message }; });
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
