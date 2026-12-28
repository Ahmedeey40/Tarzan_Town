import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Empty, Pill, type Tone } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { loadMachines, MACHINES, machineName, readSwitches } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";

export const dynamic = "force-dynamic";
const STATUS_TONE: Record<string, Tone> = { validated: "ok", research: "warn", validating: "info", failed: "bad" };

export default async function MachinesPage() {
  const { locale } = getT();
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  const machines = await loadMachines(admin.db);
  const states = await Promise.all(machines.map((m) => readSwitches(admin.db, m)));
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">{w.machines}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">{w.machinesText}</p>
      </div>
      {machines.length === 0 ? <Empty text="—" /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {machines.map((m, i) => (
            <Link key={m.key} href={`/admin/machines/${m.key}`} className="card group block p-6 transition hover:ring-1 hover:ring-amber-400/40">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">{w.machines} · {MACHINES[m.key]?.number}</p>
              <h2 className="mt-1 font-display text-xl font-bold text-white">{machineName(m, locale)}</h2>
              <div className="mt-4 flex flex-wrap gap-2">
                <Pill tone={states[i].master ? "ok" : "muted"}>{states[i].master ? w.running : w.stopped}</Pill>
                <Pill tone={STATUS_TONE[m.validation_status]}>{w[m.validation_status]}</Pill>
                <Pill tone="info">{w.version} {m.strategy_version}</Pill>
              </div>
              <p className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-primary-300">{w.overview} <ArrowRight size={15} className="transition group-hover:translate-x-1" /></p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
