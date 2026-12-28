import { notFound } from "next/navigation";
import { Empty, Panel, Pill, Table, Td, type Tone } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { fmt } from "@/lib/machine/machine-view";
import { isMachineKey, ZONES } from "@/lib/machine/machines";
import { machineWords, type MachineWords } from "@/lib/machine/machines-words";
import { twoZones } from "@/lib/machine/time";

export const dynamic = "force-dynamic";

type Signal = { id: string; symbol: string; direction: string; entry: number; sl: number; tp1: number; tp2: number | null; status: string; created_at: string; closed_at: string | null };
const TONE: Record<string, Tone> = { active: "info", tp1: "ok", tp2: "ok", tp3: "ok", stopped: "bad", breakeven: "warn", closed: "muted", invalidated: "muted" };

export default async function MachineSignals({ params }: { params: { key: string } }) {
  if (!isMachineKey(params.key)) notFound();
  const { locale } = getT();
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  const { data } = await admin.db.from("trading_signals").select("id,symbol,direction,entry,sl,tp1,tp2,status,created_at,closed_at")
    .eq("machine_key", params.key).order("created_at", { ascending: false }).limit(200);
  const signals = (data ?? []) as Signal[];
  const ids = signals.map((s) => s.id);
  const [{ data: analyses }, { data: results }] = ids.length
    ? await Promise.all([
        admin.db.from("signal_analysis").select("signal_id, details").in("signal_id", ids),
        admin.db.rpc("machine_results", { p_machine: params.key }),
      ])
    : [{ data: [] }, { data: [] }];
  const detail = (id: string) => (((analyses ?? []) as { signal_id: string; details: Record<string, unknown> }[]).find((a) => a.signal_id === id)?.details ?? {});
  const rOf = (id: string) => ((results ?? []) as { signal_id: string; r: number }[]).find((r) => r.signal_id === id)?.r;
  return (
    <Panel title={w.signals}>
      {signals.length === 0 ? <Empty text={w.noSignals} /> : (
        <Table head={[w.time, w.symbol, w.kind, w.side, w.entry, w.sl, w.tp, w.status, w.r]}>
          {signals.map((s) => {
            const d = detail(s.id);
            const r = rOf(s.id);
            return (
              <tr key={s.id}>
                <Td className="whitespace-nowrap text-xs">{twoZones(s.created_at, ZONES, locale)}</Td>
                <Td>{s.symbol}</Td>
                <Td className="text-xs">{String(d.classification ?? d.strategy ?? "—")} · {String(d.timeframe ?? "")}</Td>
                <Td><Pill tone={s.direction === "buy" ? "ok" : "bad"}>{s.direction === "buy" ? w.buy : w.sell}</Pill></Td>
                <Td>{fmt(s.entry)}</Td><Td>{fmt(s.sl)}</Td><Td>{fmt(s.tp1)}{s.tp2 != null ? ` / ${fmt(s.tp2)}` : ""}</Td>
                <Td><Pill tone={TONE[s.status] ?? "muted"}>{(w[`st_${s.status}` as keyof MachineWords] as string) ?? s.status}</Pill></Td>
                <Td className={r == null ? "" : Number(r) >= 0 ? "text-emerald-300" : "text-rose-300"}>{r == null ? "—" : `${Number(r) >= 0 ? "+" : ""}${Number(r).toFixed(2)}R`}</Td>
              </tr>
            );
          })}
        </Table>
      )}
    </Panel>
  );
}
