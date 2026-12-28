import { notFound } from "next/navigation";
import { SwitchRow } from "@/components/admin/machine-controls";
import { Empty, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { isMachineKey, MACHINES, readSwitches, ZONES, type MachineRow } from "@/lib/machine/machines";
import { machineWords, type MachineWords } from "@/lib/machine/machines-words";
import { fmt, streamState } from "@/lib/machine/machine-view";
import NewsOverview from "@/components/admin/news-overview";
import { twoZones } from "@/lib/machine/time";

export const dynamic = "force-dynamic";

type Beat = { worker: string; status: string; last_seen: string; info: Record<string, unknown> };
type Signal = { id: string; symbol: string; direction: string; entry: number; sl: number; tp1: number; status: string; created_at: string };

export default async function MachineOverview({ params }: { params: { key: string } }) {
  if (!isMachineKey(params.key)) notFound();
  const { locale } = getT();
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  const { data: row } = await admin.db.from("machines").select("*").eq("key", params.key).maybeSingle();
  if (!row) notFound();
  const machine = row as MachineRow;
  const def = MACHINES[machine.key];
  const [switches, { data: beats }, { data: signals }] = await Promise.all([
    readSwitches(admin.db, machine),
    admin.db.from("worker_heartbeats").select("worker,status,last_seen,info").in("worker", ["signal_scanner", "crypto_signal_scanner", "market_data", "crypto_market_data"]),
    admin.db.from("trading_signals").select("id,symbol,direction,entry,sl,tp1,status,created_at").eq("machine_key", machine.key).order("created_at", { ascending: false }).limit(5),
  ]);
  const beat = (name: string) => ((beats ?? []) as Beat[]).find((b) => b.worker === name);
  const locked = machine.validation_status !== "validated";
  const labels = { on: w.on, off: w.off, saving: w.saving };
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        {machine.key === "news" && <NewsOverview locale={locale} />}
        {machine.key !== "news" && <Panel title={w.streams} note={w.streamsText}>
          {def.streams.length === 0 ? <Empty text={w.lockedResearch} /> : (
            <div className="grid gap-3 md:grid-cols-3">
              {def.streams.map((stream) => {
                const st = ((beat(stream.worker)?.info?.streams ?? {}) as Record<string, Record<string, unknown>>)[stream.key] ?? {};
                const state = streamState(w, st.status as string | undefined);
                const checks = Object.entries((st.checks ?? {}) as Record<string, number>).filter(([k]) => !["setups", "signals"].includes(k));
                return (
                  <div key={stream.key} className="rounded-2xl border border-line bg-white/[0.02] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-white">{stream.label}</p>
                      <Pill tone="info">{stream.target}</Pill>
                    </div>
                    <div className="mt-3"><Pill tone={state.tone}>{state.text}</Pill></div>
                    <dl className="mt-3 space-y-1 text-xs text-muted">
                      <div className="flex justify-between gap-2"><dt>{w.lastCandle}</dt><dd className="text-slate-300">{typeof st.last_bar === "string" ? twoZones(st.last_bar, ZONES, locale) : "—"}</dd></div>
                      <div className="flex justify-between gap-2"><dt>{w.openTrades}</dt><dd className="text-slate-300">{typeof st.open_positions === "number" ? st.open_positions : "—"}</dd></div>
                    </dl>
                    {checks.length > 0 && <p className="mt-3 text-xs leading-5 text-muted">{w.rejected}: {checks.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>}

        {machine.key !== "news" && <Panel title={w.latestSignals}>
          {(signals ?? []).length === 0 ? <Empty text={w.noSignals} /> : (
            <Table head={[w.time, w.symbol, w.side, w.entry, w.sl, w.tp, w.status]}>
              {((signals ?? []) as Signal[]).map((s) => (
                <tr key={s.id}>
                  <Td className="whitespace-nowrap text-xs">{twoZones(s.created_at, ZONES, locale)}</Td>
                  <Td>{s.symbol}</Td>
                  <Td><Pill tone={s.direction === "buy" ? "ok" : "bad"}>{s.direction === "buy" ? w.buy : w.sell}</Pill></Td>
                  <Td>{fmt(s.entry)}</Td><Td>{fmt(s.sl)}</Td><Td>{fmt(s.tp1)}</Td>
                  <Td>{w[`st_${s.status}` as keyof MachineWords] ?? s.status}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>}
      </div>

      <div className="space-y-6">
        <Panel title={w.controls} note={locked && def.needsValidation.includes("master") ? w.lockedResearch : w.controlsText}>
          <div className="space-y-3">
            {def.switches.map((key) => (
              <SwitchRow key={key} machine={machine.key} name={key} label={w[`sw_${key}` as keyof MachineWords] as string}
                on={switches[key]} locked={locked && def.needsValidation.includes(key)} labels={labels} />
            ))}
          </div>
        </Panel>
        <Panel title="Market data">
          <ul className="space-y-2 text-sm">
            {(["market_data", "crypto_market_data"] as const).map((name) => {
              const b = beat(name);
              const fresh = b?.last_seen && Date.now() - Date.parse(b.last_seen) < 3 * 60_000 && b.status === "ok";
              return (
                <li key={name} className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">{name === "market_data" ? "XAUUSD (BiQuote)" : "BTCUSD (BiQuote)"}</span>
                  <Pill tone={fresh ? "ok" : b ? "warn" : "muted"}>{b ? `${b.status} · ${twoZones(b.last_seen, ZONES, locale)}` : "—"}</Pill>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
