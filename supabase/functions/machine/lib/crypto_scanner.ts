// Private BTCUSD 24/7 research scanner. It stores research candidates and sends TEST SIGNALs to admins only.
// It never creates trading_signals, never delivers to members, and never executes orders.
import { newState, runSegment } from "../engine/backtest.ts";
import { analyse, closedIndex } from "../engine/analysis.ts";
import { strategyParams, candles as loadCandles, heartbeat, log, type DB } from "./db.ts";
import type { EngineSettings } from "../engine/types.ts";
import { TF_MS } from "../engine/types.ts";

const DAY = 86_400_000;
const BOT_PATH = "/functions/v1/telegram-bot";

type Session = { key: string; name: string; tz: string; start: string; end: string };

function sessionContext(now: number, configured: Session[]) {
  const defaults: Session[] = [
    { key: "asia", name: "Asia", tz: "Asia/Tokyo", start: "08:00", end: "17:00" },
    { key: "london", name: "London", tz: "Europe/London", start: "08:00", end: "17:00" },
    { key: "newyork", name: "New York", tz: "America/New_York", start: "08:00", end: "17:00" },
  ];
  const sessions = defaults.map((fallback) =>
    configured.find((item) => item.key === fallback.key) ?? fallback
  );
  const active = sessions.filter((session) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: session.tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(now));
    const get = (key: string) => parts.find((part) => part.type === key)?.value ?? "00";
    const current = Number(get("hour")) * 60 + Number(get("minute"));
    const [sh, sm] = session.start.split(":").map(Number);
    const [eh, em] = session.end.split(":").map(Number);
    const start = sh * 60 + sm;
    const end = eh * 60 + em;
    return start <= end ? current >= start && current < end : current >= start || current < end;
  });
  const label = active.length ? active.map((item) => item.name).join(" + ") : "24/7 · Between major sessions";
  return { label, active: active.map((item) => item.name), mode: "24/7" as const };
}

async function sendAdminTestSignal(secret: string, eventKey: string, direction: string, entry: number, sl: number, tp: number) {
  const riskDistance = Math.abs(entry - sl);
  const message = [
    "🧪 <b>TEST SIGNAL</b>",
    "",
    `<b>BTCUSD ${direction.toUpperCase()}</b>`,
    `<b>Risk:</b> 1R ($${riskDistance.toFixed(2)} entry-to-SL)`,
    `<b>Entry:</b> $${entry.toFixed(2)}`,
    `<b>SL:</b> $${sl.toFixed(2)}`,
    `<b>TP:</b> $${tp.toFixed(2)}`,
  ].join("\n");
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}${BOT_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-machine-secret": secret },
    body: JSON.stringify({ action: "machine_alert", event_key: eventKey, state_key: "btc_test_signal", message }),
    signal: AbortSignal.timeout(20_000),
  });
  return await response.json().catch(() => ({ ok: false, status: response.status }));
}

function cryptoSetupChecks(entry: Awaited<ReturnType<typeof loadCandles>>, setup: Awaited<ReturnType<typeof loadCandles>>, context: Awaited<ReturnType<typeof loadCandles>>, params: Record<string, number | string | boolean>, atrPeriod: number) {
  const i = entry.t.length - 1, s = closedIndex(entry, setup)[i], x = closedIndex(entry, context)[i];
  if (i < 60 || s < 50 || x < 20) return { checks: [{ label: "M15/H1/H4 history", ok: false, detail: "Below strategy minimum" }], blockers: ["insufficient_history"], direction: "none" };
  const E = analyse(entry, atrPeriod), H = analyse(setup, atrPeriod), C = analyse(context, atrPeriod);
  const atr = E.atr[i], fast = E.ema20[i], slow = E.ema50[i], rsi = E.rsi[i], macd = E.macd[i];
  const hf = H.ema20[s], hs = H.ema50[s], cf = C.ema20[x], cs = C.ema50[x];
  const valid = [atr,fast,slow,rsi,macd,hf,hs,cf,cs].every(Number.isFinite) && atr > 0;
  const rMin = Number(params.rsi_min ?? 48), rMax = Number(params.rsi_max ?? 68);
  const dir = valid && fast > slow && hf > hs && cf > cs && macd > 0 && rsi >= rMin && rsi <= rMax ? 1
    : valid && fast < slow && hf < hs && cf < cs && macd < 0 && rsi >= 100-rMax && rsi <= 100-rMin ? -1 : 0;
  let touched = false;
  const lookback = Math.max(2, Math.min(8, Math.floor(Number(params.pullback_lookback ?? 4))));
  for (let k = Math.max(1, i-lookback+1); dir && k <= i; k++) {
    const distance = dir === 1 ? Math.abs(entry.l[k]-E.ema20[k]) : Math.abs(entry.h[k]-E.ema20[k]);
    if (Number.isFinite(distance) && distance <= Number(params.pullback_atr ?? .25)*E.atr[k]) touched = true;
  }
  const candle = dir === 1 ? entry.c[i] > entry.o[i] && entry.c[i] > fast : dir === -1 ? entry.c[i] < entry.o[i] && entry.c[i] < fast : false;
  let extreme = dir === 1 ? Infinity : -Infinity;
  for (let k = Math.max(0, i - 5); dir && k <= i; k++) extreme = dir === 1 ? Math.min(extreme, entry.l[k]) : Math.max(extreme, entry.h[k]);
  const entryPrice = entry.c[i], stop = extreme - dir * Number(params.stop_buffer_atr ?? .2) * atr;
  const riskAtr = dir ? dir * (entryPrice - stop) / atr : NaN;
  const riskValid = dir !== 0 && riskAtr > 0 && riskAtr >= Number(params.min_stop_atr ?? .5) && riskAtr <= Number(params.max_stop_atr ?? 2.2);
  const checks = [
    {label:"M15/H1/H4 history",ok:true,detail:`M15 ${entry.t.length} · H1 ${setup.t.length} · H4 ${context.t.length}`},
    {label:"Indicators valid",ok:valid,detail:valid?"ATR/EMA/RSI/MACD ready":"Indicator values missing"},
    {label:"Trend + EMA20/50 alignment",ok:dir!==0,detail:dir===1?"BUY alignment":dir===-1?"SELL alignment":"Timeframes/momentum not aligned"},
    {label:"RSI + MACD confirmation",ok:dir!==0,detail:valid?`RSI ${rsi.toFixed(1)} · MACD ${macd.toFixed(4)}`:"Not available"},
    {label:"EMA20 pullback",ok:touched,detail:touched?"Pullback found":"No qualifying pullback yet"},
    {label:"Closed candle confirmation",ok:candle,detail:candle?"Directional candle confirmed":"Waiting for directional close"},
    {label:"SL distance / risk validation",ok:riskValid,detail:Number.isFinite(riskAtr)?`Stop distance ${riskAtr.toFixed(2)} ATR`:"Waiting for valid direction/entry"}
  ];
  return {checks,blockers:checks.filter(v=>!v.ok).map(v=>v.label),direction:dir===1?"BUY":dir===-1?"SELL":"none"};
}

async function scanCryptoResearchUnlocked(db: DB, now: number, engine: EngineSettings, secret: string) {
  // BTCUSD trades 24/7. London/New York/Asia labels are informational only; never block scanning by session.
  const sessionState = sessionContext(now, engine.sessions.list as Session[]);

  const { data: instrument, error: instrumentError } = await db.from("market_instruments")
    .select("symbol,venue").eq("asset_class", "crypto").eq("symbol", "BTCUSD").eq("enabled", true).maybeSingle();
  if (instrumentError) throw new Error("load BTCUSD research instrument: " + instrumentError.message);
  if (!instrument) {
    await heartbeat(db, "crypto_signal_scanner", "off", { reason: "BTCUSD Coinbase instrument is disabled or missing." });
    return { status: "instrument_off", scanned: 0, candidates: 0 };
  }
  if (instrument.venue !== "coinbase_exchange") throw new Error("BTCUSD research scanner requires Coinbase Exchange source.");

  const strategyState = await strategyParams(db);
  const settings = structuredClone(engine);
  settings.news.mode = "adaptive"; // No FX news-calendar dependency for this private crypto research scan.
  settings.market_hours.close_day = -1; // Crypto is scanned 24/7; London/New York session labels are informational only.
  settings.risk.max_spread_points = null;

  const [{ data: latest }, { data: previous }] = await Promise.all([
    db.from("market_candles").select("t").eq("symbol", "BTCUSD").eq("tf", "M15")
      .order("t", { ascending: false }).limit(1).maybeSingle(),
    db.from("worker_heartbeats").select("status,info").eq("worker", "crypto_signal_scanner").maybeSingle(),
  ]);
  if (!latest?.t) {
    await heartbeat(db, "crypto_signal_scanner", "warning", { reason: "no_m15_data", session: sessionState.label });
    return { status: "no_data", scanned: 0, candidates: 0 };
  }
  const lastOpen = Date.parse(latest.t);
  const closeAt = lastOpen + TF_MS.M15;
  const staleLimit = Math.max(engine.risk.stale_data_seconds * 1000, TF_MS.M15 * 2);
  if (!Number.isFinite(lastOpen) || closeAt > now || now - closeAt > staleLimit) {
    await heartbeat(db, "crypto_signal_scanner", "stale", { reason: "latest_m15_candle_stale", last_bar: latest.t, close_at: new Date(closeAt).toISOString(), session: sessionState.label });
    return { status: "stale", last_bar: latest.t, scanned: 0, candidates: 0 };
  }
  const previousInfo = (previous?.info ?? {}) as Record<string, unknown>;
  if (previousInfo.last_bar === latest.t && previous?.status !== "candidate_saved_alert_not_sent") {
    await heartbeat(db, "crypto_signal_scanner", "idle", {
      mode: "private_admin_test", provider: "Coinbase Exchange BTC-USD", symbol: "BTCUSD",
      session: sessionState.label, last_bar: latest.t, scanned: 0, candidates: 0,
      reason: "Latest closed M15 candle was already scanned.",
      setup_checks: previousInfo.setup_checks ?? [], setup_blockers: previousInfo.setup_blockers ?? [], setup_direction: previousInfo.setup_direction ?? "none",
      customer_delivery: false, member_telegram_delivery: false, admin_test_telegram: true, execution: false,
      at: new Date(now).toISOString(),
    });
    return { status: "idle", last_bar: latest.t, scanned: 0, candidates: 0 };
  }

  const from = now - 30 * DAY;
  const [entry, setup, context] = await Promise.all([
    loadCandles(db, "BTCUSD", "M15", from, now + 1),
    loadCandles(db, "BTCUSD", "H1", from, now + 1),
    loadCandles(db, "BTCUSD", "H4", from, now + 1),
  ]);
  const bars = { M15: entry.t.length, H1: setup.t.length, H4: context.t.length };
  const setupDiagnostics = cryptoSetupChecks(entry, setup, context, strategyState.params.crypto_trend ?? {}, engine.risk.atr_period);
  if (entry.t.length < 80 || setup.t.length < 55 || context.t.length < 25) {
    await heartbeat(db, "crypto_signal_scanner", "warning", { reason: "insufficient_history", bars, last_bar: latest.t, session: sessionState.label });
    return { status: "insufficient_history", bars, scanned: 1, candidates: 0 };
  }
  if (new Date(entry.t[entry.t.length - 1]).toISOString() !== new Date(lastOpen).toISOString()) {
    await heartbeat(db, "crypto_signal_scanner", "warning", { reason: "latest_candle_mismatch", bars, last_bar: latest.t, session: sessionState.label });
    return { status: "data_mismatch", bars, scanned: 1, candidates: 0 };
  }

  const run = runSegment({
    entry, setup, context, from: lastOpen, to: lastOpen + 1,
    strategies: ["crypto_trend"], params: strategyState.params, settings, news: [],
    // Coinbase candles do not provide bid/ask spread; this test output is not an executable fill.
    costs: { spread: null, minSpread: 0, slippage: 0, commission: 0 },
    maxHoldHours: settings.trade.max_hold_intraday_hours, final: false, state: newState(),
  });
  const candidate = run.state.open.find((position) => position.stream === "crypto_trend" && position.createdAt === closeAt);
  let alert: unknown = { skipped: "no_new_setup" };
  let candidateCount = 0;
  if (candidate) {
    const dedupeKey = `BTCUSD:crypto_trend:M15:${latest.t}`;
    const saved = await db.from("crypto_signal_candidates").upsert({
      symbol: "BTCUSD", timeframe: "M15", strategy: "crypto_trend",
      direction: candidate.dir === 1 ? "buy" : "sell",
      entry: candidate.entry, sl: candidate.sl, tp1: candidate.tp1, tp2: candidate.tp2,
      candle_open: latest.t, created_at: new Date(closeAt).toISOString(),
      dedupe_key: dedupeKey, source: "coinbase_exchange", cost_model: "not_included",
      status: "research_only",
      details: {
        reference_price_type: "signal_candle_close_not_executable_fill",
        reasons: candidate.reasons, session: sessionState.label,
        higher_timeframes: ["H1", "H4"], source_license_scope: "private_non_commercial_research_only",
        spread_slippage_commission: "not_included", candle_close_at: new Date(closeAt).toISOString(),
      },
    }, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
    if (saved.error) throw new Error("save private BTCUSD research candidate: " + saved.error.message);
    if (saved.data?.length || previous?.status === "candidate_saved_alert_not_sent") {
      candidateCount = 1;
      const eventKey = `btc-test:BTCUSD:M15:${latest.t}`;
      alert = await sendAdminTestSignal(secret, eventKey, candidate.dir === 1 ? "BUY" : "SELL", candidate.entry, candidate.sl, candidate.tp1);
    }
  }

  const alertData = alert as { sent?: number; failed?: number; skipped?: string; ok?: boolean };
  const status = candidateCount && alertData.sent ? "test_signal_sent" : candidateCount ? "candidate_saved_alert_not_sent" : "no_setup";
  await heartbeat(db, "crypto_signal_scanner", status, {
    mode: "private_admin_test", provider: "Coinbase Exchange BTC-USD", symbol: "BTCUSD",
    session: sessionState.label, session_mode: "24/7", active_sessions: sessionState.active, session_hours: "24/7 · every closed M15 candle",
    last_bar: latest.t, bars, scanned: 1, candidates: candidateCount,
    alert, setup_checks: setupDiagnostics.checks, setup_blockers: setupDiagnostics.blockers, setup_direction: setupDiagnostics.direction,
    customer_delivery: false, member_telegram_delivery: false, admin_test_telegram: true, execution: false,
    at: new Date(now).toISOString(),
  });
  if (candidateCount && !alertData.sent) {
    await log(db, "crypto_signal_scanner", "warning", "BTCUSD test candidate saved but admin Telegram delivery was not confirmed", { alert, candle: latest.t });
  }
  return { status, symbol: "BTCUSD", session: sessionState.label, last_bar: latest.t, bars, scanned: 1, candidates: candidateCount, alert };
}

/** Prevent overlapping cron ticks from scanning the same M15 candle concurrently. */
export async function scanCryptoResearch(db: DB, now: number, engine: EngineSettings, secret: string) {
  const { data: locked } = await db.rpc("machine_lock", { p_name: "crypto_signal_scanner", p_seconds: 45 });
  if (locked !== true) return { status: "busy", mode: "private_admin_test", scanned: 0, candidates: 0 };
  try {
    return await scanCryptoResearchUnlocked(db, now, engine, secret);
  } finally {
    await db.rpc("machine_unlock", { p_name: "crypto_signal_scanner" });
  }
}
