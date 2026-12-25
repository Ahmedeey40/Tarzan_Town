import { Empty, PageTitle, Panel, Pill, Table, Td, type Tone } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { twoZones } from "@/lib/machine/time";
import { getT } from "@/lib/locale";

type Signal = { id: string; symbol: string; direction: string; entry: number; sl: number; tp1: number; tp2: number | null; tp3: number | null; status: string; created_at: string };
const TONE: Record<string, Tone> = { active: "info", tp1: "ok", tp2: "ok", tp3: "ok", stopped: "bad", breakeven: "warn", invalidated: "muted", closed: "muted" };

export default async function MachineSignals() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const { data } = await m.db.from("trading_signals").select("*").order("created_at", { ascending: false }).limit(100);
  const signals = (data ?? []) as Signal[];
  const ids = signals.map((signal) => signal.id);
  const [{ data: updates }, { data: deliveries }] = ids.length
    ? await Promise.all([
        m.db.from("signal_updates").select("signal_id, kind, price, new_sl, created_at").in("signal_id", ids).order("created_at"),
        m.db.from("telegram_deliveries").select("signal_id, status").in("signal_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  const updatesOf = (id: string) => ((updates ?? []) as { signal_id: string; kind: string; created_at: string }[]).filter((row) => row.signal_id === id);
  const sent = (id: string) => ((deliveries ?? []) as { signal_id: string; status: string }[]).filter((row) => row.signal_id === id && row.status === "sent").length;
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.signals")} />
      <Panel>
        {signals.length === 0 ? <Empty text={t("m.noSignals")} /> : (
          <Table head={[t("m.time"), "", t("m.entry"), t("m.sl"), "TP1 / TP2 / TP3", t("admin.status"), t("m.updates"), "Telegram"]}>
            {signals.map((signal) => (
              <tr key={signal.id}>
                <Td className="whitespace-nowrap text-xs">{twoZones(signal.created_at, zones, locale)}</Td>
                <Td><Pill tone={signal.direction === "buy" ? "ok" : "bad"}>{signal.symbol} {signal.direction === "buy" ? t("m.buy") : t("m.sell")}</Pill></Td>
                <Td>{signal.entry}</Td>
                <Td>{signal.sl}</Td>
                <Td>{[signal.tp1, signal.tp2, signal.tp3].filter((value) => value !== null).join(" / ")}</Td>
                <Td><Pill tone={TONE[signal.status]}>{t(`m.sig_${signal.status}`)}</Pill></Td>
                <Td className="text-xs">{updatesOf(signal.id).map((update) => update.kind).join(", ") || "—"}</Td>
                <Td>{sent(signal.id)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
