// BTCUSD BiQuote Day Trade + Scalp engine. Public signals are gated by active machine subscriptions; no execution.
import { analyse, closedIndex, knownSwings } from "../engine/analysis.ts";
import { candles as loadCandles, heartbeat, log, strategyParams, type DB } from "./db.ts";
import type { EngineSettings } from "../engine/types.ts";
import type { Candles } from "../engine/types.ts";
import { TF_MS, type TF } from "../engine/types.ts";

const DAY = 86_400_000;
const BOT_PATH = "/functions/v1/telegram-bot";
type SetupKind = "day_trade" | "scalp";
type BtcSettings = { visibility: "private" | "public"; day_trade_enabled: boolean; scalp_enabled: boolean; allow_new_setups?: boolean; customer_delivery_enabled?: boolean; member_telegram_enabled?: boolean; execution_enabled?: boolean };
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
  if (i < minimum.entry || s < minimum.setup || x < minimum.context) return null;
  const E = analyse(entry, atrPeriod), S = analyse(setup, atrPeriod), C = analyse(context, atrPeriod);
  const atr = E.atr[i], current = entry.c[i], valid = Number.isFinite(atr) && atr > 0;
  const minStopAtr = Number(params.min_stop_atr ?? 0.35);
  const maxStopAtr = Number(params.max_stop_atr ?? 2.5);
  const bufferAtr = Number(params.stop_buffer_atr ?? 0.12);
  let dir: 1 | -1 | 0 = 0, marketBias: 1 | -1 | 0 = 0, stop = NaN, target = NaN, rr = NaN;
  let biasDetail = "", triggerDetail = "", retestDetail = "", confirmationDetail = "", stopDetail = "", targetDetail = "";

  if (kind === "day_trade") {
    const h4Trend = C.st.trend[x] as number, h1Trend = S.st.trend[s] as number;
    const bias = h4Trend !== 0 && h4Trend === h1Trend ? h4Trend : 0;
    marketBias = bias as 1 | -1 | 0;
    biasDetail = bias === 1 ? "BUY · H4 and H1 market structure bullish"
      : bias === -1 ? "SELL · H4 and H1 market structure bearish"
      : "FAIL · H4 structure " + h4Trend + ", H1 structure " + h1Trend + "; waiting for alignment";
    const latestStructureEvent = E.st.events.filter(e => e.i < i && e.i >= i - 12).at(-1);
    const breakout = latestStructureEvent?.dir === bias ? latestStructureEvent : undefined;
    if (valid && bias !== 0 && breakout) {
      dir = bias as 1 | -1;
      const level = breakout.level, tolerance = Number(params.retest_tolerance_atr ?? 0.25) * atr;
      const retest = dir === 1
        ? entry.l[i] >= level - tolerance && entry.l[i] <= level + tolerance && entry.c[i] > level
        : entry.h[i] >= level - tolerance && entry.h[i] <= level + tolerance && entry.c[i] < level;
      const candleConfirm = dir === 1 ? entry.c[i] > entry.o[i] && entry.c[i] > level
        : entry.c[i] < entry.o[i] && entry.c[i] < level;
      triggerDetail = "PASS · M15 " + (dir === 1 ? "swing-high" : "swing-low") + " breakout at " + level.toFixed(2);
      retestDetail = retest ? "PASS · price retested the M15 breakout level"
        : "FAIL · waiting for price to retest the breakout level";
      confirmationDetail = candleConfirm ? "PASS · M15 candle closed in breakout direction"
        : "FAIL · waiting for directional M15 candle close";
      let extreme = dir === 1 ? Infinity : -Infinity;
      for (let k = Math.max(breakout.i + 1, i - 8); k <= i; k++)
        extreme = dir === 1 ? Math.min(extreme, entry.l[k]) : Math.max(extreme, entry.h[k]);
      stop = extreme - dir * bufferAtr * atr;
      const risk = dir * (current - stop), riskAtr = risk / atr;
      const riskValid = risk > 0 && riskAtr >= minStopAtr && riskAtr <= maxStopAtr;
      stopDetail = riskValid ? "PASS · SL beyond retest structure; risk " + riskAtr.toFixed(2) + " ATR"
        : "FAIL · structural SL risk " + (Number.isFinite(riskAtr) ? riskAtr.toFixed(2) : "n/a") + " ATR outside " + minStopAtr.toFixed(2) + "–" + maxStopAtr.toFixed(2);
      const opposing = dir === 1
        ? knownSwings(E.highs, i - 1, 20).filter(v => v.price > current).map(v => v.price).sort((a,b)=>a-b)[0]
        : knownSwings(E.lows, i - 1, 20).filter(v => v.price < current).map(v => v.price).sort((a,b)=>b-a)[0];
      const structureR = opposing === undefined ? NaN : dir * (opposing - current) / risk;
      rr = Number.isFinite(structureR) ? Math.min(3, structureR * 0.9) : NaN;
      const targetValid = riskValid && rr >= 1.5;
      target = current + dir * rr * risk;
      targetDetail = targetValid ? "PASS · " + rr.toFixed(2) + "R target within 1.5R–3R"
        : "FAIL · only " + (Number.isFinite(rr) ? rr.toFixed(2) : "n/a") + "R room; minimum 1.5R";
    } else {
      triggerDetail = "FAIL · no recent M15 swing breakout aligned with H4/H1 structure";
      retestDetail = "FAIL · waiting for breakout and retest";
      confirmationDetail = "FAIL · no closed directional confirmation candle";
      stopDetail = "FAIL · no confirmed setup structure for SL";
      targetDetail = "FAIL · target cannot be validated before entry and SL";
    }
  } else {
    const bias = S.st.trend[s] as number;
    marketBias = bias as 1 | -1 | 0;
    biasDetail = bias === 1 ? "BUY · M15 market structure bullish"
      : bias === -1 ? "SELL · M15 market structure bearish" : "FAIL · M15 direction is not established";
    const highs = knownSwings(E.highs, i - 1, 20), lows = knownSwings(E.lows, i - 1, 20);
    const sweptLow = bias === 1 ? lows.find(v => entry.l[i] < v.price && entry.c[i] > v.price) : undefined;
    const sweptHigh = bias === -1 ? highs.find(v => entry.h[i] > v.price && entry.c[i] < v.price) : undefined;
    const sweep = sweptLow ?? sweptHigh;
    if (valid && bias !== 0 && sweep) {
      dir = bias as 1 | -1;
      triggerDetail = "PASS · M5 " + (dir === 1 ? "sell-side" : "buy-side") + " liquidity swept and reclaimed " + sweep.price.toFixed(2);
      const candleConfirm = dir === 1 ? entry.c[i] > entry.o[i] && entry.c[i] > sweep.price
        : entry.c[i] < entry.o[i] && entry.c[i] < sweep.price;
      retestDetail = "PASS · M5 candle swept liquidity and closed back inside the range";
      confirmationDetail = candleConfirm ? "PASS · reclaim candle closed in M15 bias direction"
        : "FAIL · waiting for directional reclaim candle close";
      stop = dir === 1 ? entry.l[i] - bufferAtr * atr : entry.h[i] + bufferAtr * atr;
      const risk = dir * (current - stop), riskAtr = risk / atr;
      const riskValid = risk > 0 && riskAtr >= minStopAtr && riskAtr <= maxStopAtr;
      stopDetail = riskValid ? "PASS · SL beyond sweep wick; risk " + riskAtr.toFixed(2) + " ATR"
        : "FAIL · sweep-wick SL risk " + (Number.isFinite(riskAtr) ? riskAtr.toFixed(2) : "n/a") + " ATR outside " + minStopAtr.toFixed(2) + "–" + maxStopAtr.toFixed(2);
      const opposing = dir === 1
        ? highs.filter(v => v.price > current).map(v => v.price).sort((a,b)=>a-b)[0]
        : lows.filter(v => v.price < current).map(v => v.price).sort((a,b)=>b-a)[0];
      const availableR = opposing === undefined ? NaN : dir * (opposing - current) / risk;
      rr = Math.min(1.5, availableR * 0.9);
      target = Number.isFinite(rr) ? current + dir * rr * risk : NaN;
      const targetValid = riskValid && rr >= 1.0;
      targetDetail = targetValid ? "PASS · nearest opposing liquidity offers " + rr.toFixed(2) + "R"
        : "FAIL · nearest opposing liquidity offers " + (Number.isFinite(rr) ? rr.toFixed(2) : "no measurable") + "R; minimum 1.0R";
    } else {
      triggerDetail = "FAIL · no M5 liquidity sweep in the M15 market direction";
      retestDetail = "FAIL · waiting for M5 liquidity sweep and reclaim";
      confirmationDetail = "FAIL · no closed directional reclaim candle";
      stopDetail = "FAIL · no sweep wick available for structural SL";
      targetDetail = "FAIL · nearest opposing liquidity cannot yet be measured";
    }
  }
  const checks: Check[] = [
    { label: "Historical candles ready", ok: true, detail: entry.tf + "/" + setup.tf + "/" + context.tf + " closed-candle data ready" },
    { label: "Indicators valid", ok: valid, detail: valid ? "ATR " + atr.toFixed(2) + " valid" : "ATR unavailable or invalid" },
    { label: kind === "day_trade" ? "H4/H1 structure alignment" : "M15 market direction", ok: marketBias !== 0, detail: biasDetail },
    { label: kind === "day_trade" ? "M15 swing breakout" : "M5 liquidity sweep", ok: triggerDetail.startsWith("PASS"), detail: triggerDetail },
    { label: kind === "day_trade" ? "Breakout retest" : "Range reclaim", ok: retestDetail.startsWith("PASS"), detail: retestDetail },
    { label: "Closed candle confirmation", ok: confirmationDetail.startsWith("PASS"), detail: confirmationDetail },
    { label: "Stop Loss / Target validation", ok: stopDetail.startsWith("PASS") && targetDetail.startsWith("PASS"), detail: "SL " + stopDetail + " · TP " + targetDetail },
  ];
  if (!checks.every(v => v.ok)) return { checks, setup: null as Setup | null };
  const risk = dir * (current - stop);
  return { checks, setup: { kind, tf: entry.tf as "M15" | "M5", direction: dir === 1 ? "buy" : "sell",
    entry: current, sl: stop, tp: target, risk, rr, candle: new Date(entry.t[i]).toISOString(), checks } as Setup };
}
async function notify(secret: string, eventKey: string, stateKey: string, message: string) {
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}${BOT_PATH}`, {
    method:"POST", headers:{"content-type":"application/json","x-machine-secret":secret},
    body:JSON.stringify({action:"machine_alert",event_key:eventKey,state_key:stateKey,message}),
    signal:AbortSignal.timeout(15_000),
  });
  return await response.json().catch(()=>({ok:false,status:response.status}));
}

async function deliverSubscriberSignal(secret: string, signalId: string) {
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}${BOT_PATH}`, {
    method: "POST", headers: { "content-type": "application/json", "x-machine-secret": secret },
    body: JSON.stringify({ action: "signal", signal_id: signalId }),
    signal: AbortSignal.timeout(20_000),
  });
  return await response.json().catch(() => ({ ok: false, status: response.status }));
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
    .eq("symbol","BTCUSD").eq("tf",tf).eq("source","biquote").gt("t",trade.last_checked_at ?? trade.opened_at).order("t").limit(500);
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
  const signalId = String(((trade.details ?? {}) as Record<string, unknown>).signal_id ?? "");
  if (signalId) {
    const { error: signalCloseError } = await db.from("trading_signals").update({
      status: outcome === "TP_HIT" ? "tp1" : "stopped", closed_at: exitAt,
    }).eq("id", signalId).eq("status", "active");
    if (signalCloseError) throw new Error("close BTC subscriber signal: " + signalCloseError.message);
  }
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

async function openTrade(db: DB, secret: string, setup: Setup, publish: boolean, memberTelegram: boolean) {
  const {data:existing,error}=await db.from("btc_research_trades").select("id").eq("setup_type",setup.kind).eq("status","OPEN").maybeSingle();
  if(error) throw new Error("check existing BTC trade: "+error.message);
  if(existing) return {status:"already_open"};

  const openedAt = new Date(Date.parse(setup.candle)+(setup.tf==="M5"?TF_MS.M5:TF_MS.M15)).toISOString();
  let signalId: string | null = null;
  if (publish) {
    const dedupeKey = `BTCUSD:${setup.kind}:${setup.tf}:entry:${setup.candle}`;
    const { data: priorSignal, error: priorSignalError } = await db.from("trading_signals")
      .select("id").eq("dedupe_key", dedupeKey).maybeSingle();
    if (priorSignalError) throw new Error("check duplicate BTC subscriber signal: " + priorSignalError.message);
    signalId = priorSignal?.id ?? null;
    if (!signalId) {
      const insertedSignal = await db.from("trading_signals").insert({
        symbol: "BTCUSD", direction: setup.direction, entry: setup.entry, sl: setup.sl,
        tp1: setup.tp, tp2: null, tp3: null, status: "active", created_at: openedAt, dedupe_key: dedupeKey,
      }).select("id").single();
      if (insertedSignal.error) {
        if (insertedSignal.error.code === "23505") {
          const { data: duplicate } = await db.from("trading_signals").select("id").eq("dedupe_key", dedupeKey).maybeSingle();
          signalId = duplicate?.id ?? null;
        } else {
          throw new Error("save BTC subscriber signal: " + insertedSignal.error.message);
        }
      } else {
        signalId = insertedSignal.data?.id ?? null;
      }
    }
    if (!signalId) throw new Error("BTC subscriber signal insert returned no id");
    const { error: analysisError } = await db.from("signal_analysis").upsert({
      signal_id: signalId,
      details: {
        strategy: setup.kind === "day_trade" ? "btc_day_trade" : "btc_scalp",
        timeframe: setup.tf, rr: setup.rr, direction: setup.direction,
        provider: "BiQuote", source: "biquote", checks: setup.checks,
        feed_notice: "BiQuote indicative pricing; not an exchange execution quote.",
        execution: false,
      },
    }, { onConflict: "signal_id" });
    if (analysisError) throw new Error("save BTC signal analysis: " + analysisError.message);
  }

  const {data:trade,error:insertError}=await db.from("btc_research_trades").insert({
    symbol:"BTCUSD",setup_type:setup.kind,timeframe:setup.tf,direction:setup.direction,
    entry:setup.entry,sl:setup.sl,tp:setup.tp,rr:setup.rr,risk:setup.risk,
    opened_at:openedAt,last_checked_at:setup.candle,signal_candle:setup.candle,
    status:"OPEN",source:"biquote",
    details:{scope:publish?"public_subscription_gated":"private_research",signal_id:signalId,
      provider:"BiQuote",execution:false,customer_delivery:publish,checks:setup.checks},
  }).select("id").single();
  if(insertError) {
    if(insertError.code==="23505") return {status:"already_open"};
    if(signalId) await db.from("trading_signals").update({status:"invalidated",closed_at:new Date().toISOString()}).eq("id",signalId).eq("status","active");
    throw new Error("save BTC lifecycle trade: "+insertError.message);
  }
  const passedChecks=setup.checks.map((check)=>`• ${check.label}: ${check.detail}`).join("\n");
  const audience = publish ? "Public subscriber signal (active subscription required)." : "Private research only.";
  const message=`🟢 <b>BTCUSD ${setup.kind==="day_trade"?"DAY TRADE":"SCALP"} · 7/7 SETUP CONFIRMED</b>\n\n<b>${setup.direction.toUpperCase()}</b>\nEntry: ${setup.entry.toFixed(2)}\nSL: ${setup.sl.toFixed(2)}\nTP: ${setup.tp.toFixed(2)}\nTarget: ${setup.rr.toFixed(2)}R\n\n<b>Validation</b>\n${passedChecks}\n\n${audience} No trade execution.`;
  const alert=await notify(secret,`btc-trade:${trade.id}:OPEN`,"btc_trade_open",message);
  const telegram = signalId && memberTelegram ? await deliverSubscriberSignal(secret, signalId) : { skipped: "member_telegram_off" };
  return {status:"opened",trade_id:trade.id,signal_id:signalId,alert,telegram};
}

async function scanSetup(db: DB, secret: string, engine: EngineSettings, kind: SetupKind, enabled: boolean, allowNew: boolean, params: Record<string, unknown>, publish: boolean, memberTelegram: boolean) {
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
  if(!instrument?.enabled || instrument.venue!=="biquote") throw new Error("BTCUSD BiQuote instrument is disabled or invalid.");
  const priorInfo=(prior?.info??{}) as Record<string,unknown>;
  const evaluated=aligned(entry,setup,context,params,engine.risk.atr_period,kind);
  const checks=evaluated?.checks??[];
  const progress=checks.filter(v=>v.ok).length;
  const complete=checks.length===7 && checks.every(v=>v.ok);
  const currentBar=new Date(latest).toISOString();
  const biasLabel=kind==="day_trade"?"H4/H1 structure alignment":"M15 market direction";
  const biasDetail=checks.find(v=>v.label===biasLabel)?.detail??"";
  const direction=evaluated?.setup?.direction??(biasDetail.startsWith("BUY")?"buy":biasDetail.startsWith("SELL")?"sell":"none");
  const signature=JSON.stringify({direction,checks:checks.map(v=>[v.label,v.ok,v.label==="Stop Loss / Target validation"?[v.detail.includes("SL FAIL"),v.detail.includes("TP FAIL")]:null])});
  const priorProgress=Number(priorInfo.progress??-1);
  const priorSignature=String(priorInfo.diagnostic_signature??"");
  const sameState=priorProgress===progress && priorSignature===signature;
  const nowIso=new Date(now).toISOString();
  const sixSince=progress===6 ? (sameState && typeof priorInfo.six_of_seven_since==="string" ? priorInfo.six_of_seven_since : nowIso) : null;
  const progressSince=sameState && typeof priorInfo.progress_since==="string" ? priorInfo.progress_since : nowIso;
  const previousSixSince=typeof priorInfo.six_of_seven_since==="string" ? priorInfo.six_of_seven_since : null;
  const previousWasSix=priorProgress===6 && previousSixSince!==null;
  const leavingSix=previousWasSix && (progress!==6 || priorSignature!==signature);
  const previousSixDuration=leavingSix ? Math.max(0,Math.floor((now-Date.parse(previousSixSince!))/1000)) : null;
  const previousChecks=Array.isArray(priorInfo.checks)?priorInfo.checks as Check[]:[];
  const sixOutcome=leavingSix ? (complete ? "completed" : progress===6 ? "changed" : "dropped") : priorInfo.last_six_of_seven_outcome??null;
  const lastSixDropReasons=leavingSix ? (complete ? [] : previousChecks.filter(v=>!v.ok).map(v=>`${v.label}: ${v.detail}`)) : priorInfo.last_six_of_seven_drop_reasons??[];
  if(leavingSix) {
    const event=complete ? "6/7 setup completed at 7/7" : progress===6 ? "6/7 setup changed: blocker or direction changed" : "6/7 setup dropped before entry";
    await log(db,`btc_${kind}`,complete?"info":"warning",event,{
      symbol:"BTCUSD",timeframe:tf,previous_progress:priorProgress,new_progress:progress,
      six_of_seven_since:previousSixSince,duration_seconds:previousSixDuration,
      previous_direction:priorInfo.direction??"none",direction,
      previous_failures:previousChecks.filter(v=>!v.ok).map(v=>({check:v.label,reason:v.detail})),
      new_failures:checks.filter(v=>!v.ok).map(v=>({check:v.label,reason:v.detail})),
      previous_bar:priorInfo.last_bar??null,current_bar:currentBar,
    }).catch(()=>{});
  }
  const baseInfo={progress,required:7,checks,last_bar:currentBar,direction,diagnostic_signature:signature,progress_since:progressSince,
    six_of_seven_since:sixSince,six_of_seven_duration_seconds:sixSince?Math.max(0,Math.floor((now-Date.parse(sixSince))/1000)):0,
    last_six_of_seven_duration_seconds:previousSixDuration??priorInfo.last_six_of_seven_duration_seconds??null,
    last_six_of_seven_outcome:sixOutcome,
    last_six_of_seven_drop_at:leavingSix&&!complete?nowIso:priorInfo.last_six_of_seven_drop_at??null,
    last_six_of_seven_drop_reasons:lastSixDropReasons};
  if(priorInfo.last_bar===currentBar) {
    const info={...baseInfo,status:complete?"ready_waiting_next_candle":"building"};
    await heartbeat(db,`btc_${kind}`,complete?"ready":"scanning",info);
    return info;
  }
  if(complete && !sameState) await log(db,`btc_${kind}`,"info","BTC setup passed all 7 checks (7/7)",{symbol:"BTCUSD",timeframe:tf,direction,entry:evaluated?.setup?.entry,sl:evaluated?.setup?.sl,tp:evaluated?.setup?.tp,rr:evaluated?.setup?.rr,checks}).catch(()=>{});
  let opened:unknown={status:"no_valid_setup"};
  if(evaluated?.setup) opened=await openTrade(db,secret,evaluated.setup,publish,memberTelegram);
  const info={...baseInfo,status:complete?"ready":"building",trade:opened};
  await heartbeat(db,`btc_${kind}`,complete?"ready":"scanning",info);
  return info;
}

async function scanCryptoResearchUnlocked(db: DB, now: number, engine: EngineSettings, btc: BtcSettings, secret: string) {
  const publish = btc.visibility === "public" && btc.customer_delivery_enabled === true;
  const memberTelegram = publish && btc.member_telegram_enabled === true;
  const {data:instrument,error}=await db.from("market_instruments").select("symbol,venue,enabled").eq("symbol","BTCUSD").maybeSingle();
  if(error) throw new Error("load BTCUSD instrument: "+error.message);
  if(!instrument?.enabled || instrument.venue!=="biquote") {
    await heartbeat(db,"crypto_signal_scanner","off",{reason:"BTCUSD BiQuote instrument is disabled or missing."});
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
    const params=strategyState.params.btc_setup ?? {};
    const [day,scalp]=await Promise.all([
      scanSetup(db,secret,engine,"day_trade",dayEnabled,btc.allow_new_setups!==false,params,publish,memberTelegram),
      scanSetup(db,secret,engine,"scalp",scalpEnabled,btc.allow_new_setups!==false,params,publish,memberTelegram),
    ]);
    await heartbeat(db,"crypto_signal_scanner","ok",{
      symbol:"BTCUSD",provider:"BiQuote",source:"biquote",mode:btc.visibility==="public"?"public_subscription_gated":"private_research",
      day_trade:day,scalp,monitoring:{day_trade:dayMonitor,scalp:scalpMonitor},close_alerts_retried:closeAlertsRetried,
      customer_delivery:publish,admin_telegram_delivery:"admin_only_via_machine_alerts",member_telegram_delivery:memberTelegram,execution:false,at:new Date(now).toISOString(),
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
