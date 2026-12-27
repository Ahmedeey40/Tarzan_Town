// BTCUSD Day Trade + Scalp research engine.
// Audience, delivery and execution permissions are read from machine_settings.btc.
// Public delivery and live orders still require their separately implemented/licensed adapters.
import { analyse, closedIndex } from "../engine/analysis.ts";
import { candles as loadCandles, heartbeat, log, strategyParams, type DB } from "./db.ts";
import type { EngineSettings } from "../engine/types.ts";
import type { Candles } from "../engine/types.ts";
import { TF_MS, type TF } from "../engine/types.ts";

const DAY = 86_400_000;
const BOT_PATH = "/functions/v1/telegram-bot";
type SetupKind = "day_trade" | "scalp";
type BtcSettings = { visibility: "private" | "public"; day_trade_enabled: boolean; scalp_enabled: boolean; allow_new_setups?: boolean };
type Check = { label: string; ok: boolean; detail: string };
export function resolveBtcTradeExit(direction: "buy" | "sell", sl: number, tp: number, bar: { h: number; l: number }): "SL_HIT" | "TP_HIT" | null {
  const hitStop = direction === "buy" ? bar.l <= sl : bar.h >= sl;
  const hitTarget = direction === "buy" ? bar.h >= tp : bar.l <= tp;
  // OHLC does not reveal which level traded first; use the conservative stop-first assumption.
  if (hitStop) return "SL_HIT";
  if (hitTarget) return "TP_HIT";
  return null;
}

type Setup = { kind: SetupKind; tf: "M15" | "M5"; direction: "buy" | "sell"; entry: number; sl: number; tp: number; risk: number; rr: number; candle: string; checks: Check[] };

function aligned(entry: Candles, setup: Candles, context: Candles, params: Record<string, unknown>, atrPeriod: number, kind: SetupKind) {
  const i = entry.t.length - 1;
  const s = closedIndex(entry, setup)[i], x = closedIndex(entry, context)[i];
  const minimum = kind === "day_trade" ? { entry: 60, setup: 50, context: 20 } : { entry: 80, setup: 60, context: 40 };
  if (i < minimum.entry || s < minimum.setup || x < minimum.context) return { checks: [] as Check[], setup: null as Setup | null, direction: "unconfirmed", evidence: [] as { timeframe: string; direction: string }[] };
  const E = analyse(entry, atrPeriod), H = analyse(setup, atrPeriod), C = analyse(context, atrPeriod);
  const atr = E.atr[i], fast = E.ema20[i], slow = E.ema50[i], rsi = E.rsi[i], macd = E.macd[i];
  const hf = H.ema20[s], hs = H.ema50[s], cf = C.ema20[x], cs = C.ema50[x];
  const valid = [atr, fast, slow, rsi, macd, hf, hs, cf, cs].every(Number.isFinite) && atr > 0;
  const rMin = Number(params.rsi_min ?? 48), rMax = Number(params.rsi_max ?? 68);
  const entryTrend = valid ? (fast > slow ? 1 : fast < slow ? -1 : 0) : 0;
  const setupTrend = valid ? (hf > hs ? 1 : hf < hs ? -1 : 0) : 0;
  const contextTrend = valid ? (cf > cs ? 1 : cf < cs ? -1 : 0) : 0;
  const biasDir = entryTrend !== 0 && entryTrend === setupTrend && setupTrend === contextTrend ? entryTrend : 0;
  const momentumDir = valid && macd > 0 && rsi >= rMin && rsi <= rMax ? 1
    : valid && macd < 0 && rsi >= 100-rMax && rsi <= 100-rMin ? -1 : 0;
  const dir = biasDir !== 0 && momentumDir === biasDir ? biasDir : 0;
  const evidence = [
    { timeframe: entry.tf, direction: entryTrend === 1 ? "buy" : entryTrend === -1 ? "sell" : "neutral" },
    { timeframe: setup.tf, direction: setupTrend === 1 ? "buy" : setupTrend === -1 ? "sell" : "neutral" },
    { timeframe: context.tf, direction: contextTrend === 1 ? "buy" : contextTrend === -1 ? "sell" : "neutral" },
  ];
  const direction = biasDir === 1 ? "buy" : biasDir === -1 ? "sell" : "unconfirmed";
  const lookback = kind === "day_trade" ? 5 : 4;
  let touched = false;
  for (let k = Math.max(1, i-lookback+1); dir && k <= i; k++) {
    const distance = dir === 1 ? Math.abs(entry.l[k]-E.ema20[k]) : Math.abs(entry.h[k]-E.ema20[k]);
    if (Number.isFinite(distance) && distance <= Number(params.pullback_atr ?? (kind === "day_trade" ? .3 : .2))*E.atr[k]) touched = true;
  }
  const candle = dir === 1 ? entry.c[i] > entry.o[i] && entry.c[i] > fast : dir === -1 ? entry.c[i] < entry.o[i] && entry.c[i] < fast : false;
  let extreme = dir === 1 ? Infinity : -Infinity;
  const swing = kind === "day_trade" ? 8 : 6;
  for (let k = Math.max(0, i-swing+1); dir && k <= i; k++) extreme = dir === 1 ? Math.min(extreme, entry.l[k]) : Math.max(extreme, entry.h[k]);
  const entryPrice = entry.c[i], stop = extreme - dir * Number(params.stop_buffer_atr ?? .2) * atr;
  const risk = dir ? dir * (entryPrice-stop) : NaN;
  const riskAtr = risk / atr;
  const riskValid = dir !== 0 && risk > 0 && riskAtr >= Number(params.min_stop_atr ?? .35) && riskAtr <= Number(params.max_stop_atr ?? 2.5);
  // Day Trade may target up to 3R only when the recent market structure leaves room.
  // Scalp uses a conservative 1.5R baseline, also capped by the nearest structure.
  const desiredR = kind === "day_trade" ? 3 : 1.5;
  const structureLookback = kind === "day_trade" ? 48 : 30;
  let nearest = dir === 1 ? Infinity : -Infinity;
  for (let k = Math.max(0, i-structureLookback); dir && k < i; k++) {
    if (dir === 1 && entry.h[k] > entryPrice) nearest = Math.min(nearest, entry.h[k]);
    if (dir === -1 && entry.l[k] < entryPrice) nearest = Math.max(nearest, entry.l[k]);
  }
  const structureR = Number.isFinite(nearest) ? dir * (nearest-entryPrice) / risk : Infinity;
  const rr = Math.min(desiredR, structureR * .9);
  const targetValid = rr >= (kind === "day_trade" ? 1.5 : 1.0);
  const checks: Check[] = [
    {label:"Historical candles ready",ok:true,detail:`${entry.tf}/${setup.tf}/${context.tf} data ready`},
    {label:"Indicators valid",ok:valid,detail:valid?"ATR, EMA, RSI and MACD ready":"Indicator values missing"},
    {label:"Multi-timeframe trend",ok:biasDir!==0,detail:biasDir===1?`${entry.tf} BUY · ${setup.tf} BUY · ${context.tf} BUY`:biasDir===-1?`${entry.tf} SELL · ${setup.tf} SELL · ${context.tf} SELL`:`${entry.tf} ${evidence[0].direction.toUpperCase()} · ${setup.tf} ${evidence[1].direction.toUpperCase()} · ${context.tf} ${evidence[2].direction.toUpperCase()} — alignment missing`},
    {label:"Momentum confirmation",ok:momentumDir!==0 && momentumDir===biasDir,detail:valid?`${momentumDir===1?"BUY":momentumDir===-1?"SELL":"NEUTRAL"} · RSI ${rsi.toFixed(1)} · MACD ${macd.toFixed(3)}`:"Not available"},
    {label:"EMA20 pullback",ok:touched,detail:touched?"Pullback confirmed":"Waiting for pullback"},
    {label:"Closed candle confirmation",ok:candle,detail:candle?"Directional candle closed":"Waiting for confirmation"},
    {label:"Stop and target validation",ok:riskValid && targetValid,detail:riskValid && targetValid?`Risk ${riskAtr.toFixed(2)} ATR · Target ${rr.toFixed(2)}R`:"Risk/structure does not support a valid target"},
  ];
  if (!checks.every(v=>v.ok)) return { checks, setup: null as Setup | null, direction, evidence };
  return { checks, direction, evidence, setup: { kind, tf: entry.tf as "M15"|"M5", direction: dir===1?"buy":"sell", entry: entryPrice, sl: stop,
    tp: entryPrice + dir*rr*risk, risk, rr, candle: new Date(entry.t[i]).toISOString(), checks } as Setup };
}

async function notify(secret: string, eventKey: string, stateKey: string, message: string) {
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}${BOT_PATH}`, {
    method:"POST", headers:{"content-type":"application/json","x-machine-secret":secret},
    body:JSON.stringify({action:"machine_alert",event_key:eventKey,state_key:stateKey,message}),
    signal:AbortSignal.timeout(15_000),
  });
  return await response.json().catch(()=>({ok:false,status:response.status}));
}

async function monitorOpenTrade(db: DB, secret: string, kind: SetupKind, tf: "M5"|"M15") {
  const {data: trade,error}=await db.from("btc_research_trades").select("*")
    .eq("setup_type",kind).eq("status","OPEN").maybeSingle();
  if(error) throw new Error("load open BTC "+kind+" trade: "+error.message);
  if(!trade) return {status:"searching"};
  const openEventKey=`btc-trade:${trade.id}:OPEN`;
  const {data:openAlert}=await db.from("machine_alert_events").select("status").eq("event_key",openEventKey).maybeSingle();
  if(openAlert?.status!=="sent") {
    const openMessage=`🟢 <b>BTCUSD ${kind==="day_trade"?"DAY TRADE":"SCALP"} · OPEN</b>\n\n<b>${String(trade.direction).toUpperCase()}</b>\nEntry: ${Number(trade.entry).toFixed(2)}\nSL: ${Number(trade.sl).toFixed(2)}\nTP: ${Number(trade.tp).toFixed(2)}\nTarget: ${Number(trade.rr).toFixed(2)}R\n\nTrade is open. The machine will monitor it until TP or SL.`;
    await notify(secret,openEventKey,"btc_trade_open",openMessage);
  }
  const {data:bars,error:barError}=await db.from("market_candles").select("t,h,l,c")
    .eq("symbol","BTCUSD").eq("tf",tf).gt("t",trade.last_checked_at ?? trade.opened_at).order("t").limit(500);
  if(barError) throw new Error("load BTC trade monitoring candles: "+barError.message);
  let outcome: "TP_HIT"|"SL_HIT"|null=null, exitPrice=0, exitAt="";
  for(const bar of bars??[]) {
    const hit=resolveBtcTradeExit(trade.direction as "buy"|"sell",Number(trade.sl),Number(trade.tp),{h:Number(bar.h),l:Number(bar.l)});
    if(hit) { outcome=hit; exitPrice=hit==="SL_HIT"?Number(trade.sl):Number(trade.tp); exitAt=bar.t; break; }
  }
  const lastBar=(bars??[]).at(-1);
  if(!outcome) {
    if(lastBar) await db.from("btc_research_trades").update({last_checked_at:lastBar.t}).eq("id",trade.id).eq("status","OPEN");
    return {status:"open",trade_id:trade.id,checked:bars?.length??0};
  }
  const r=outcome==="TP_HIT"?Number(trade.rr):-1;
  const {data:closed,error:updateError}=await db.from("btc_research_trades").update({
    status:outcome,exit_price:exitPrice,closed_at:exitAt,result_r:r,last_checked_at:exitAt,
  }).eq("id",trade.id).eq("status","OPEN").select("id");
  if(updateError) throw new Error("close BTC research trade: "+updateError.message);
  if(closed?.length) {
    const message=outcome==="TP_HIT"
      ? `🎉 <b>BTCUSD ${kind==="day_trade"?"DAY TRADE":"SCALP"} · TARGET HIT</b>\n\n${trade.direction.toUpperCase()} · +${r.toFixed(2)}R\nEntry: $${Number(trade.entry).toFixed(2)}\nExit: $${exitPrice.toFixed(2)}\n\nNice result. The setup is closed and the scanner is looking for the next valid opportunity.`
      : `💪 <b>BTCUSD ${kind==="day_trade"?"DAY TRADE":"SCALP"} · STOP LOSS HIT</b>\n\n${trade.direction.toUpperCase()} · -1.00R\nEntry: $${Number(trade.entry).toFixed(2)}\nExit: $${exitPrice.toFixed(2)}\n\nOne trade does not define the process. The setup is closed; the scanner will wait for the next valid opportunity.`;
    await notify(secret,`btc-trade:${trade.id}:${outcome}`, "btc_trade_closed", message);
  }
  return {status:outcome,trade_id:trade.id,result_r:r};
}

async function retryClosedTradeAlerts(db: DB, secret: string, now: number) {
  const since=new Date(now-2*DAY).toISOString();
  const {data:closed,error}=await db.from("btc_research_trades").select("id,setup_type,direction,entry,exit_price,rr,result_r,status,closed_at")
    .in("status",["TP_HIT","SL_HIT"]).gte("closed_at",since).order("closed_at",{ascending:false}).limit(30);
  if(error) throw new Error("load BTC closed trades for Telegram retry: "+error.message);
  let retried=0;
  for(const trade of closed??[]) {
    const outcome=trade.status as "TP_HIT"|"SL_HIT";
    const eventKey="btc-trade:"+trade.id+":"+outcome;
    const {data:prior}=await db.from("machine_alert_events").select("status").eq("event_key",eventKey).maybeSingle();
    if(prior?.status==="sent") continue;
    const kind=trade.setup_type==="day_trade"?"DAY TRADE":"SCALP";
    const r=Number(trade.result_r??(outcome==="TP_HIT"?trade.rr:-1));
    const won=outcome==="TP_HIT";
    const message=won
      ? ["🎉 <b>BTCUSD "+kind+" · TARGET HIT</b>","",String(trade.direction).toUpperCase()+" · +"+r.toFixed(2)+"R","Entry: $"+Number(trade.entry).toFixed(2),"Exit: $"+Number(trade.exit_price).toFixed(2),"","Nice result. The setup is closed and the scanner is looking for the next valid opportunity."].join("\n")
      : ["💪 <b>BTCUSD "+kind+" · STOP LOSS HIT</b>","",String(trade.direction).toUpperCase()+" · -1.00R","Entry: $"+Number(trade.entry).toFixed(2),"Exit: $"+Number(trade.exit_price).toFixed(2),"","One trade does not define the process. The setup is closed; the scanner will wait for the next valid opportunity."].join("\n");
    await notify(secret,eventKey,"btc_trade_closed",message);
    retried++;
  }
  return retried;
}

async function openTrade(db: DB, secret: string, setup: Setup) {
  const {data:existing,error}=await db.from("btc_research_trades").select("id").eq("setup_type",setup.kind).eq("status","OPEN").maybeSingle();
  if(error) throw new Error("check existing BTC trade: "+error.message);
  if(existing) return {status:"already_open"};
  const {data:trade,error:insertError}=await db.from("btc_research_trades").insert({
    symbol:"BTCUSD",setup_type:setup.kind,timeframe:setup.tf,direction:setup.direction,
    entry:setup.entry,sl:setup.sl,tp:setup.tp,rr:setup.rr,risk:setup.risk,
    opened_at:new Date(Date.parse(setup.candle)+(setup.tf==="M5"?TF_MS.M5:TF_MS.M15)).toISOString(),
    last_checked_at:setup.candle,
    signal_candle:setup.candle,status:"OPEN",source:"coinbase_exchange",
    details:{scope:"research_trade",checks:setup.checks},
  }).select("id").single();
  if(insertError) {
    if(insertError.code==="23505") return {status:"already_open"};
    throw new Error("save BTC research trade: "+insertError.message);
  }
  const message=`🟢 <b>BTCUSD ${setup.kind==="day_trade"?"DAY TRADE":"SCALP"} · OPEN</b>\n\n<b>${setup.direction.toUpperCase()}</b>\nEntry: $${setup.entry.toFixed(2)}\nSL: $${setup.sl.toFixed(2)}\nTP: $${setup.tp.toFixed(2)}\nTarget: ${setup.rr.toFixed(2)}R\n\nTrade is open. The machine will monitor it until TP or SL.`;
  const alert=await notify(secret,`btc-trade:${trade.id}:OPEN`,"btc_trade_open",message);
  return {status:"opened",trade_id:trade.id,alert};
}

async function scanSetup(db: DB, secret: string, engine: EngineSettings, kind: SetupKind, enabled: boolean, allowNew: boolean, params: Record<string, unknown>) {
  if(!enabled) {
    await heartbeat(db,`btc_${kind}`,"off",{enabled:false,progress:0,required:7,checks:[]});
    return {status:"off",checks:[],progress:0,required:7};
  }
  if(!allowNew) {
    await heartbeat(db,`btc_${kind}`,"paused",{enabled:true,progress:0,required:7,checks:[],reason:"Global machine switches pause new BTC entries; open trades remain monitored."});
    return {status:"paused",checks:[],progress:0,required:7};
  }
  const tf=kind==="day_trade"?"M15":"M5";
  const setupTf=kind==="day_trade"?"H1":"M15";
  const contextTf=kind==="day_trade"?"H4":"H1";
  const now=Date.now(), from=now-30*DAY;
  const [entry,setup,context]=await Promise.all([
    loadCandles(db,"BTCUSD",tf,from,now+1),
    loadCandles(db,"BTCUSD",setupTf,from,now+1),
    loadCandles(db,"BTCUSD",contextTf,from,now+1),
  ]);
  const latest=entry.t.at(-1);
  if(!latest || latest+(tf==="M5"?TF_MS.M5:TF_MS.M15)>now ||
    now-(latest+(tf==="M5"?TF_MS.M5:TF_MS.M15))>Math.max(engine.risk.stale_data_seconds*1000,TF_MS[tf]*2)) {
    const info={status:"waiting_for_fresh_candle",checks:[],progress:0,required:7};
    await heartbeat(db,`btc_${kind}`,"stale",info);
    return info;
  }
  const [{data:instrument},{data:prior}]=await Promise.all([
    db.from("market_instruments").select("venue,enabled").eq("symbol","BTCUSD").maybeSingle(),
    db.from("worker_heartbeats").select("info").eq("worker",`btc_${kind}`).maybeSingle(),
  ]);
  if(!instrument?.enabled || instrument.venue!=="coinbase_exchange") throw new Error("BTCUSD Coinbase instrument is disabled or invalid.");
  const priorInfo=(prior?.info??{}) as Record<string,unknown>;
  const evaluated=aligned(entry,setup,context,params,engine.risk.atr_period,kind);
  const checks=evaluated?.checks??[];
  const complete=checks.length===7 && checks.every(v=>v.ok);
  const currentBar=new Date(latest).toISOString();
  if(priorInfo.last_bar===currentBar) {
    const info={status:complete?"ready_waiting_next_candle":"building",progress:checks.filter(v=>v.ok).length,required:7,checks,last_bar:currentBar,direction:evaluated?.direction??"unconfirmed",evidence:evaluated?.evidence??[]};
    await heartbeat(db,`btc_${kind}`,info.status==="ready_waiting_next_candle"?"ready":"scanning",info);
    return info;
  }
  let opened:unknown={status:"no_valid_setup"};
  if(evaluated?.setup) opened=await openTrade(db,secret,evaluated.setup);
  const info={status:complete?"ready":"building",progress:checks.filter(v=>v.ok).length,required:7,checks,last_bar:currentBar,direction:evaluated?.direction??"unconfirmed",evidence:evaluated?.evidence??[],trade:opened};
  await heartbeat(db,`btc_${kind}`,complete?"ready":"scanning",info);
  return info;
}

async function scanCryptoResearchUnlocked(db: DB, now: number, engine: EngineSettings, btc: BtcSettings, secret: string) {
  // Visibility is an Admin-selected audience mode; it must not stop private market research.
  // Actual public delivery is separately gated by verified data redistribution rights.
  const {data:instrument,error}=await db.from("market_instruments").select("symbol,venue,enabled").eq("symbol","BTCUSD").maybeSingle();
  if(error) throw new Error("load BTCUSD instrument: "+error.message);
  if(!instrument?.enabled || instrument.venue!=="coinbase_exchange") {
    await heartbeat(db,"crypto_signal_scanner","off",{reason:"BTCUSD Coinbase research instrument is disabled or missing."});
    return {status:"instrument_off"};
  }
    // Monitor first, on every cron tick, even when the current entry candle has not changed.
    const [dayMonitor,scalpMonitor]=await Promise.all([
      monitorOpenTrade(db,secret,"day_trade","M15"),
      monitorOpenTrade(db,secret,"scalp","M5"),
    ]);
    const closeAlertsRetried=await retryClosedTradeAlerts(db,secret,now);
    const dayEnabled=btc.day_trade_enabled===true, scalpEnabled=btc.scalp_enabled===true;
    const strategyState=await strategyParams(db);
    const params=strategyState.params.crypto_trend ?? {};
    const [day,scalp]=await Promise.all([
      scanSetup(db,secret,engine,"day_trade",dayEnabled,btc.allow_new_setups!==false,params),
      scanSetup(db,secret,engine,"scalp",scalpEnabled,btc.allow_new_setups!==false,params),
    ]);
    await heartbeat(db,"crypto_signal_scanner","ok",{
      symbol:"BTCUSD",provider:"Coinbase Exchange BTC-USD",mode:btc.visibility==="public"?"public_selected_no_delivery":"private_research",
      day_trade:day,scalp,monitoring:{day_trade:dayMonitor,scalp:scalpMonitor},close_alerts_retried:closeAlertsRetried,
      visibility:btc.visibility,
      customer_delivery_enabled:btc.customer_delivery_enabled===true,
      admin_telegram_enabled:btc.admin_telegram_enabled===true,
      member_telegram_enabled:btc.member_telegram_enabled===true,
      execution_enabled:btc.execution_enabled===true,
      distribution_status:"configured_switches_only",
      at:new Date(now).toISOString(),
    });
    return {status:"ok",day_trade:day,scalp,monitoring:{day_trade:dayMonitor,scalp:scalpMonitor},close_alerts_retried:closeAlertsRetried};

}

/** Serialize scanner and lifecycle state transitions across cron ticks. */
export async function scanCryptoResearch(db: DB, now: number, engine: EngineSettings, btc: BtcSettings, secret: string) {
  const {data:locked}=await db.rpc("machine_lock",{p_name:"btc_trade_lifecycle",p_seconds:50});
  if(locked!==true) return {status:"busy"};
  try { return await scanCryptoResearchUnlocked(db,now,engine,btc,secret); }
  finally { await db.rpc("machine_unlock",{p_name:"btc_trade_lifecycle"}); }
}
