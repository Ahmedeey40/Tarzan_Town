import { notFound } from "next/navigation";
import { Empty, Panel, Pill, Table, Td } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { isMachineKey, type MachineRow } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";

export const dynamic = "force-dynamic";

type Row = { symbol: string; classification: string | null; timeframe: string | null; outcome: string; r: number; closed_at: string | null };
type Line = { label: string; trades: number; wins: number; losses: number; winRate: number; pf: number | null; net: number; dd: number };

function summarize(label: string, rows: Row[]): Line {
  const done = rows.filter((r) => r.closed_at);
  const rs = [...done].sort((a, b) => Date.parse(a.closed_at!) - Date.parse(b.closed_at!)).map((r) => Number(r.r));
  const wins = rs.filter((r) => r > 0.05).length, losses = rs.filter((r) => r < -0.05).length;
  const gp = rs.filter((r) => r > 0).reduce((a, b) => a + b, 0), gl = -rs.filter((r) => r < 0).reduce((a, b) => a + b, 0);
  let eq = 0, peak = 0, dd = 0;
  for (const r of rs) { eq += r; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); }
  return { label, trades: rs.length, wins, losses, winRate: rs.length ? (100 * wins) / rs.length : 0, pf: gl > 0 ? gp / gl : null, net: gp - gl, dd };
}

const num = (v: number | null, d = 2) => (v == null ? "—" : v.toFixed(d));

export default async function MachineResults({ params }: { params: { key: string } }) {
  if (!isMachineKey(params.key)) notFound();
  const { locale } = getT();
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  const [{ data: row }, { data: results }] = await Promise.all([
    admin.db.from("machines").select("*").eq("key", params.key).maybeSingle(),
    admin.db.rpc("machine_results", { p_machine: params.key }),
  ]);
  if (!row) notFound();
  const machine = row as MachineRow;
  const rows = (results ?? []) as Row[];
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.symbol} · ${r.classification ?? "—"}${r.timeframe ? ` · ${r.timeframe}` : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const live = [summarize(locale === "so" ? "Wadar" : "Total", rows), ...[...groups].map(([k, v]) => summarize(k, v))].filter((l) => l.trades > 0);

  // validation table from the machine row (the numbers measured in the validation backtests)
  const v = machine.validation as Record<string, any>;
  const bt: { label: string; period: string; m: Record<string, number> }[] = [];
  for (const symbol of ["xauusd", "btcusd"]) {
    const block = v?.[symbol];
    if (!block) continue;
    for (const [k, m] of Object.entries(block)) if (m && typeof m === "object" && "trades" in (m as object)) bt.push({ label: `${symbol.toUpperCase()} · ${k.replace(/_/g, " ").toUpperCase()}`, period: block.period, m: m as Record<string, number> });
  }
  return (
    <div className="space-y-6">
      <Panel title={w.live} note={w.liveText}>
        {live.length === 0 ? <Empty text={w.noSignals} /> : (
          <Table head={["", w.trades, `${w.wins} / ${w.losses}`, w.winRate, w.pf, w.net, w.dd]}>
            {live.map((l) => (
              <tr key={l.label}>
                <Td className="font-medium text-white">{l.label}</Td>
                <Td>{l.trades}</Td><Td>{l.wins} / {l.losses}</Td><Td>{l.winRate.toFixed(1)}%</Td><Td>{num(l.pf)}</Td>
                <Td><Pill tone={l.net >= 0 ? "ok" : "bad"}>{l.net >= 0 ? "+" : ""}{l.net.toFixed(2)}R</Pill></Td><Td>{l.dd.toFixed(1)}R</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <Panel title={w.backtestResults} note={typeof v?.robustness === "string" ? v.robustness : undefined}>
        {bt.length === 0 ? <Empty text={machine.validation_status === "validated" ? "—" : w.lockedResearch} /> : (
          <Table head={["", w.trades, w.winRate, w.pf, w.net, w.dd]}>
            {bt.map((b) => (
              <tr key={b.label}>
                <Td><p className="font-medium text-white">{b.label}</p><p className="text-xs text-muted">{b.period}</p></Td>
                <Td>{b.m.trades}</Td><Td>{Number(b.m.win_rate).toFixed(1)}%</Td><Td>{Number(b.m.profit_factor).toFixed(2)}</Td>
                <Td><Pill tone={b.m.total_r >= 0 ? "ok" : "bad"}>{b.m.total_r >= 0 ? "+" : ""}{Number(b.m.total_r).toFixed(1)}R</Pill></Td><Td>{Number(b.m.max_drawdown_r).toFixed(1)}R</Td>
              </tr>
            ))}
          </Table>
        )}
        {typeof v?.caveat === "string" && <p className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs leading-5 text-amber-100"><b>{w.caveat}:</b> {v.caveat}</p>}
      </Panel>
    </div>
  );
}
