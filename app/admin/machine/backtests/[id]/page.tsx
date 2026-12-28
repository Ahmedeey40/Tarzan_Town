import Link from "next/link";
import { notFound } from "next/navigation";
import { EquityChart } from "@/components/admin/equity-chart";
import { Empty, PageTitle, Panel, Pill, Stat, Table, Td, type Tone } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { twoZones } from "@/lib/machine/time";
import { getT } from "@/lib/locale";
import { STRATEGY_RULES, TIMEFRAME_LADDER } from "@/lib/machine/strategy-rules";

export const dynamic = "force-dynamic";

type Summary = {
  trades: number; win_rate: number; profit_factor: number | null; total_r: number; expectancy_r: number; risk_reward_ratio: number | null; planned_rr?: number | null; max_drawdown_r: number;
  wins: number; losses: number; breakeven: number; longest_losing_streak: number; avg_hold_minutes: number; total_usd?: number | null;
  avg_win_r?: number; avg_loss_r?: number; longest_winning_streak?: number; tp1_hits?: number; tp2_hits?: number; tp3_hits?: number; sl_hits?: number;
};
type Metrics = {
  headline: string; symbol?: string; market?: string; cost_model?: string; summary: Summary; streams: Record<string, Summary>; by_session: Record<string, Summary>; by_direction: Record<string, Summary>;
  by_month: Record<string, Summary>; by_year?: Record<string, Summary>; split?: { first_70: Summary; last_30: Summary } | null;
  strategy_versions?: Record<string, number>; by_outcome: Record<string, number>; equity: Record<string, { t: string; r: number }[]>;
  counts: Record<string, number>; notes: string[]; period: { from: string; to: string }; timeframes: string[];
  costs: { spread: number | null; minSpread: number; slippage: number; moveToBreakeven?: boolean };
  trade?: Record<string, string | number | null>;
  consensus: { mode: string; min_agree: number }; risk: Record<string, number | string | null>; data_source: string; engine_version: string;
};
type Trade = {
  id: string; strategy: string; timeframe: string; direction: string; opened_at: string; closed_at: string | null; entry: number; sl: number;
  tp1: number | null; tp2: number | null; tp3: number | null; outcome: string | null; r_multiple: number | null; session: string | null; explanation: string | null;
};
const UUID = /^[0-9a-f-]{36}$/i;
const PAGE = 100;
const rTone = (r: number): Tone => (r > 0 ? "ok" : r < 0 ? "bad" : "muted");
const pf = (value: number | null) => (value === null ? "∞" : value.toFixed(2));

export default async function BacktestReport({ params, searchParams }: { params: { id: string }; searchParams: { stream?: string; page?: string } }) {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  if (!UUID.test(params.id)) notFound();
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const [{ data: job }, { data: result }, { data: strategyRows }] = await Promise.all([
    m.db.from("backtest_jobs").select("*").eq("id", params.id).maybeSingle(),
    m.db.from("backtest_results").select("metrics").eq("job_id", params.id).maybeSingle(),
    m.db.from("strategies").select("key, name"),
  ]);
  const strategyNames = new Map(((strategyRows ?? []) as { key: string; name: string }[]).map((row) => [row.key, row.name]));
  const lang = locale === "so" || locale === "ar" ? locale : "en";
  if (!job) notFound();
  const metrics = (result?.metrics ?? null) as Metrics | null;
  const streamNames = metrics ? Object.keys(metrics.streams) : [];
  const stream = searchParams.stream && streamNames.includes(searchParams.stream) ? searchParams.stream : metrics?.headline ?? "";
  const page = Math.max(1, Math.min(10_000, Number(searchParams.page) || 1));
  const [base, tf] = stream.split(" · ");
  let query = m.db.from("backtest_trades").select("*", { count: "exact" }).eq("job_id", params.id);
  if (base) query = query.eq("strategy", base);
  if (tf) query = query.eq("timeframe", tf);
  const { data: trades, count } = await query.order("opened_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const s = metrics?.streams[stream];
  const link = (next: { stream?: string; page?: number }) => {
    const q = new URLSearchParams();
    if (next.stream ?? stream) q.set("stream", next.stream ?? stream);
    if (next.page && next.page > 1) q.set("page", String(next.page));
    return `/admin/machine/backtests/${params.id}?${q.toString()}`;
  };
  const reason = (key: string) => {
    const label = t(`m.rej_${key}`);
    return label === `m.rej_${key}` ? key : label;
  };
  // counts look like "M5 sr:low_rr" or "sr:low_rr"
  const filters = new Map<string, { setups: number; signals: number; other: [string, number][] }>();
  for (const [key, value] of Object.entries(metrics?.counts ?? {})) {
    const match = /^(?:(\w+) )?([a-z_]+):([a-z_]+)$/.exec(key);
    if (!match) continue;
    const name = match[1] && (metrics?.timeframes.length ?? 0) > 1 ? `${match[2]} · ${match[1]}` : match[2];
    const row = filters.get(name) ?? { setups: 0, signals: 0, other: [] };
    if (match[3] === "setups") row.setups += value;
    else if (match[3] === "signals") row.signals += value;
    else row.other.push([match[3], value]);
    filters.set(name, row);
  }
  return (
    <div className="space-y-6">
      <PageTitle title={job.name} text={t("m.honest")} action={<Link href="/admin/machine/backtests" className="btn-ghost btn-sm">← {t("m.backToJobs")}</Link>} />
      <Panel>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
          <Pill tone={job.status === "done" ? "ok" : job.status === "failed" ? "bad" : "info"}>{t(`m.st_${job.status}`)}</Pill>
          <span>{t("m.period")}: {metrics?.period ? `${metrics.period.from} → ${metrics.period.to}` : `${job.date_from} → ${job.date_to}`}</span>
          <Pill tone="info">{job.symbol || "XAUUSD"}</Pill><span className="font-mono text-xs">{job.timeframes.join(", ")}</span>
          <span className="text-xs text-muted">{job.strategy_keys.join(", ")}</span>
        </div>
        {job.error && <p className="mt-3 text-sm text-rose-300">{job.error}</p>}
        {!metrics && <p className="notice-info mt-4">{t("m.notFinished")} {Math.round(Number(job.progress))}%</p>}
        <p className="mt-3 text-xs text-muted">{t("m.dataRange2")}</p>
      </Panel>

      {(job.symbol || "XAUUSD") === "XAUUSD" && (job.strategy_keys as string[]).some((key) => key in STRATEGY_RULES) && (
        <Panel title={lang === "so" ? "Strategy kasta: xeerka iyo timeframe-ka" : lang === "ar" ? "كل استراتيجية: القواعد والإطار الزمني" : "Each strategy: rules and timeframes"}>
          <ul className="divide-y divide-line">
            {(job.strategy_keys as string[]).filter((key) => key in STRATEGY_RULES).map((key) => {
              const item = STRATEGY_RULES[key];
              const role = item.role === "primary"
                ? (lang === "so" ? "Trade samaysa" : lang === "ar" ? "تتداول" : "Trades")
                : item.role === "vote"
                  ? (lang === "so" ? "Codeyn keliya" : lang === "ar" ? "تصويت فقط" : "Vote only")
                  : (lang === "so" ? "Filter" : lang === "ar" ? "مرشح" : "Filter");
              const frames = (job.timeframes as string[]).map((tf) => `${tf} entry · ${TIMEFRAME_LADDER[tf]?.setup ?? "—"} setup · ${TIMEFRAME_LADDER[tf]?.context ?? "—"} context`).join(" | ");
              return (
                <li key={key} className="space-y-1 py-3">
                  <p className="font-semibold text-white">{strategyNames.get(key) ?? key} <Pill tone={item.role === "primary" ? "ok" : "muted"}>{role}</Pill></p>
                  <p className="font-mono text-xs text-amber-200">{frames}</p>
                  <p className="text-sm text-slate-300">{item.rules[lang]}</p>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      {metrics && s && (
        <>
          <div>
            <p className="mb-3 text-xs text-muted">{t("m.headline")}: <span className="font-semibold text-white">{stream}</span></p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              <Stat label={t("m.trades")} value={s.trades} />
              <Stat label={t("m.winRate")} value={`${s.win_rate}%`} />
              <Stat label={t("m.profitFactor")} value={s.trades === 0 ? "—" : pf(s.profit_factor)} tone={s.trades === 0 ? "muted" : s.profit_factor === null || s.profit_factor >= 1.2 ? "ok" : s.profit_factor >= 1 ? "warn" : "bad"} />
              <Stat label={t("m.totalR")} value={s.total_r.toFixed(2)} tone={rTone(s.total_r)} />
              <Stat label={t("m.expectancy")} value={s.expectancy_r.toFixed(3)} tone={rTone(s.expectancy_r)} />
              <Stat label="Avg R:R" value={s.risk_reward_ratio == null ? "—" : "1:" + s.risk_reward_ratio.toFixed(2)} />
              <Stat label={t("m.maxDd")} value={s.max_drawdown_r.toFixed(2)} tone="warn" />
              {job.symbol && job.symbol !== "XAUUSD" ? <Stat label={t("m.totalUsd")} value="—" /> : <Stat label={t("m.totalUsd")} value={s.total_usd == null ? "—" : (s.total_usd >= 0 ? "+" : "") + s.total_usd.toFixed(2)} tone={s.total_usd == null ? "muted" : rTone(s.total_usd)} />}
            </div>
          </div>
          <Panel title={t("m.details")}>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {([
                [t("m.avgWin"), s.avg_win_r?.toFixed(2) ?? "—"], [t("m.avgLoss"), s.avg_loss_r?.toFixed(2) ?? "—"],
                [t("m.winStreak"), s.longest_winning_streak ?? "—"], [t("m.streak"), s.longest_losing_streak],
                ["TP1", s.tp1_hits ?? "—"], ["TP2", s.tp2_hits ?? "—"], ["TP3", s.tp3_hits ?? "—"], ["SL", s.sl_hits ?? "—"],
                [t("m.avgHold"), `${s.avg_hold_minutes} ${t("m.minutes")}`], [t("m.wlb"), `${s.wins} / ${s.losses} / ${s.breakeven}`],
              ] as [string, string | number][]).map(([label, value]) => (
                <div key={label} className="rounded-xl border border-line p-3"><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 font-semibold text-white">{value}</dd></div>
              ))}
            </dl>
            {metrics.split && stream === metrics.headline && (
              <div className="mt-5">
                <h3 className="text-sm font-semibold text-white">{t("m.stability")}</h3>
                <p className="mt-1 text-xs text-muted">{t("m.stabilityNote")}</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {([[t("m.first70"), metrics.split.first_70], [t("m.last30"), metrics.split.last_30]] as const).map(([label, part]) => (
                    <div key={label} className="rounded-xl border border-line p-3 text-sm">
                      <p className="text-xs text-muted">{label}</p>
                      <p className="mt-1 text-white">{part.trades} · {part.win_rate}% · PF {part.trades ? pf(part.profit_factor) : "—"} · <span className={part.total_r >= 0 ? "text-emerald-300" : "text-rose-300"}>{part.total_r.toFixed(2)} R</span></p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Panel>
          <Panel title={t("m.equity")}>
            {(metrics.equity[stream] ?? []).length >= 2 ? <EquityChart points={metrics.equity[stream]} label={t("m.equity")} /> : <Empty text={s.trades === 0 ? t("m.noTradesStream") : t("m.noResults")} />}
          </Panel>
          <Panel title={t("m.streams")} note={t("m.streamsNote")}>
            <Table head={[t("m.stream"), t("m.trades"), t("m.winRate"), t("m.profitFactor"), t("m.totalR"), lang === "so" ? "RR-ka strategy-ga" : lang === "ar" ? "عائد الاستراتيجية" : "Strategy RR", t("m.expectancy"), t("m.maxDd"), t("m.streak"), ""]}>
              {Object.entries(metrics.streams).map(([name, row]) => (
                <tr key={name} className={name === stream ? "bg-white/[0.04]" : ""}>
                  <Td className="font-semibold text-white">{name}</Td>
                  <Td>{row.trades}</Td>
                  <Td>{row.win_rate}%</Td>
                  <Td>{pf(row.profit_factor)}</Td>
                  <Td><Pill tone={rTone(row.total_r)}>{row.total_r.toFixed(2)}</Pill></Td>
                  <Td className="font-mono text-xs">{row.planned_rr == null ? "—" : `1:${row.planned_rr.toFixed(2)}`}</Td>
                  <Td>{row.expectancy_r.toFixed(3)}</Td>
                  <Td>{row.max_drawdown_r.toFixed(2)}</Td>
                  <Td>{row.longest_losing_streak}</Td>
                  <Td>{name !== stream && row.trades > 0 && <Link href={link({ stream: name })} className="text-xs text-primary-300 hover:text-primary-400">{t("m.viewReport")}</Link>}</Td>
                </tr>
              ))}
            </Table>
          </Panel>
          <Panel title={`${t("m.bySession")} · ${t("m.byDirection")} · ${t("m.byMonth")} · ${t("m.byYear")}`} note={`${t("m.breakdownNote")} (${metrics.headline})`}>
            <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
              {([["bySession", metrics.by_session], ["byDirection", metrics.by_direction], ["byMonth", metrics.by_month], ["byYear", metrics.by_year ?? {}]] as const).map(([key, group]) => (
                <div key={key}>
                  <h3 className="mb-2 text-sm font-semibold text-white">{t(`m.${key}`)}</h3>
                  {Object.keys(group).length === 0 ? <Empty text={t("m.noResults")} /> : (
                    <ul className="divide-y divide-line text-sm">
                      {Object.entries(group).sort(([a], [b]) => a.localeCompare(b)).map(([name, row]) => (
                        <li key={name} className="flex items-center justify-between gap-2 py-2">
                          <span className="text-slate-300">{name}</span>
                          <span className="flex items-center gap-2 text-xs text-muted">{row.trades} · {row.win_rate}% <Pill tone={rTone(row.total_r)}>{row.total_r.toFixed(1)} R</Pill></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </Panel>
          <Panel title={t("m.filters")} note={t("m.filtersNote")}>
            {filters.size === 0 ? <Empty text={t("m.nothing")} /> : (
              <ul className="space-y-3 text-sm">
                {[...filters].map(([name, row]) => (
                  <li key={name} className="rounded-xl border border-line p-3">
                    <p className="font-semibold text-white">{name}</p>
                    <p className="mt-1 text-xs text-muted">{row.setups ? `${row.setups} ${t("m.rej_setups")} · ` : ""}{row.signals} {t("m.rej_signals")}</p>
                    {row.other.length > 0 && (
                      <p className="mt-2 flex flex-wrap gap-1.5">
                        {row.other.sort((a, b) => b[1] - a[1]).map(([key, value]) => <Pill key={key} tone="muted">{reason(key)}: {value}</Pill>)}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={t("m.assumptions")}>
            <ul className="list-disc space-y-1.5 ps-5 text-sm text-slate-300">
              <li>{metrics.data_source} · engine {metrics.engine_version}</li>
              <li>{t("m.costs")}: {metrics.costs.spread === null ? `${t("m.spreadFromData")} (≥ ${metrics.costs.minSpread})` : `spread ${metrics.costs.spread}`} · slippage {metrics.costs.slippage}</li>
              {metrics.trade && <li>{t("m.trade")}: TP1 {String(metrics.trade.tp1_r)}R · TP2/TP3 {metrics.trade.tp_mode === "fixed" ? `${metrics.trade.tp2_r}R / ${metrics.trade.tp3_r ?? "—"}R` : metrics.trade.tp_mode === "capped" ? `${metrics.trade.tp2_r}R / ${metrics.trade.tp3_r ?? "—"}R (liquidity first)` : t("m.tpLiquidity")} · {String(metrics.trade.tp1_close_pct)}% / {String(metrics.trade.tp2_close_pct)}% · {t("m.beRule")}: {t(`m.be${String(metrics.trade.breakeven).charAt(0).toUpperCase()}${String(metrics.trade.breakeven).slice(1)}`)}{Number(metrics.trade.breakeven_lock_r) ? ` +${metrics.trade.breakeven_lock_r}R` : ""}</li>}
              <li>{t("m.consensus")}: {t(`m.cons_${metrics.consensus.mode}`)} · {metrics.consensus.min_agree}</li>
              {metrics.strategy_versions && Object.keys(metrics.strategy_versions).length > 0 && <li>{t("m.versions")}: {Object.entries(metrics.strategy_versions).map(([key, v]) => `${key} v${v}`).join(" · ")}</li>}
              <li>min R:R {String(metrics.risk.min_rr)} · SL {String(metrics.risk.sl_atr_min)}–{String(metrics.risk.sl_atr_max)} ATR · {metrics.risk.max_signals_per_day ? `${metrics.risk.max_signals_per_day}/day` : "no daily limit"}{metrics.risk.direction_rule && metrics.risk.direction_rule !== "off" ? ` · ${metrics.risk.direction_rule}` : ""}</li>
              {metrics.notes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          </Panel>
        </>
      )}

      <Panel title={`${t("m.tradeList")}${stream ? ` · ${stream}` : ""} (${count ?? 0})`}>
        {(trades ?? []).length === 0 ? <Empty text={t("m.noResults")} /> : (
          <>
            <Table head={[t("m.time"), t("m.stream"), t("m.side"), "Entry", "SL", "TP1 / TP2 / TP3", t("m.rr"), t("m.result"), "R", t("m.usd")]}>
              {((trades ?? []) as Trade[]).map((trade) => (
                <tr key={trade.id}>
                  <Td className="whitespace-nowrap text-xs">{twoZones(trade.opened_at, zones, locale)}</Td>
                  <Td><span className="block text-white">{trade.strategy}</span><span className="font-mono text-xs text-muted">{trade.timeframe} · {trade.session}</span></Td>
                  <Td><Pill tone={trade.direction === "buy" ? "ok" : "bad"}>{trade.direction.toUpperCase()}</Pill></Td>
                  <Td className="font-mono text-xs">{Number(trade.entry).toFixed(job.symbol === "XAUUSD" ? 2 : 4)}</Td>
                  <Td className="font-mono text-xs">{Number(trade.sl).toFixed(job.symbol === "XAUUSD" ? 2 : 4)}</Td>
                  <Td className="font-mono text-xs">{[trade.tp1, trade.tp2, trade.tp3].map((v) => (v === null ? "—" : Number(v).toFixed(job.symbol === "XAUUSD" ? 2 : 4))).join(" / ")}</Td>
                  <Td className="font-mono text-xs">{(trade.tp3 ?? trade.tp2) === null ? "—" : `1:${(Math.abs(Number(trade.tp3 ?? trade.tp2) - Number(trade.entry)) / Math.max(Math.abs(Number(trade.entry) - Number(trade.sl)), 1e-9)).toFixed(2)}`}</Td>
                  <Td>
                    <span className="text-xs">{trade.outcome === "time" ? t("m.out_time") : trade.outcome === "open" ? t("m.out_open") : (trade.outcome ?? "").toUpperCase()}</span>
                    {trade.explanation && <span className="mt-1 block max-w-md text-xs leading-5 text-muted">{trade.explanation}</span>}
                  </Td>
                  <Td><Pill tone={rTone(Number(trade.r_multiple))}>{Number(trade.r_multiple) > 0 ? "+" : ""}{Number(trade.r_multiple).toFixed(2)}</Pill></Td>
                  <Td className={`font-mono text-xs ${Number(trade.r_multiple) >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{job.symbol && job.symbol !== "XAUUSD" ? "—" : (() => { const usd = Number(trade.r_multiple) * Math.abs(Number(trade.entry) - Number(trade.sl)); return `${usd >= 0 ? "+" : ""}${usd.toFixed(2)}`; })()}</Td>
                </tr>
              ))}
            </Table>
            <div className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? <Link href={link({ page: page - 1 })} className="btn-ghost btn-sm">← {t("m.prev")}</Link> : <span />}
              <span className="text-xs text-muted">{page} / {Math.max(1, Math.ceil((count ?? 0) / PAGE))}</span>
              {page * PAGE < (count ?? 0) ? <Link href={link({ page: page + 1 })} className="btn-ghost btn-sm">{t("m.next")} →</Link> : <span />}
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
