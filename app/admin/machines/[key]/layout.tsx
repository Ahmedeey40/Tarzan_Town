import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import MachineTabs from "@/components/admin/machine-tabs";
import { Pill, type Tone } from "@/components/admin/machine-ui";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { isMachineKey, MACHINES, machineName, readSwitches, type MachineRow } from "@/lib/machine/machines";
import { machineWords } from "@/lib/machine/machines-words";

export const dynamic = "force-dynamic";

const STATUS_TONE: Record<string, Tone> = { validated: "ok", research: "warn", validating: "info", failed: "bad" };

export default async function MachineLayout({ children, params }: { children: ReactNode; params: { key: string } }) {
  if (!isMachineKey(params.key)) notFound();
  const { locale } = getT();
  const w = machineWords(locale);
  const admin = await adminDb();
  if (!admin) return null;
  const { data: row } = await admin.db.from("machines").select("*").eq("key", params.key).maybeSingle();
  if (!row) notFound();
  const machine = row as MachineRow;
  const [switches, { data: product }] = await Promise.all([
    readSwitches(admin.db, machine),
    machine.product_id ? admin.db.from("products").select("slug, published").eq("id", machine.product_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const base = `/admin/machines/${machine.key}`;
  return (
    <div className="space-y-6">
      <header className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-amber-400/10 via-transparent to-transparent px-5 py-5 sm:px-6">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">{w.machines} · {MACHINES[machine.key].number}</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">{machineName(machine, locale)}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <Pill tone={switches.master ? "ok" : "muted"}>{switches.master ? w.running : w.stopped}</Pill>
              <Pill tone={STATUS_TONE[machine.validation_status]}>{w[machine.validation_status]}</Pill>
              <Pill tone="info">{w.version} {machine.strategy_version}</Pill>
              {product && <Pill tone={product.published ? "ok" : "muted"}>{w.product}: {product.slug} · {product.published ? w.visible : w.hidden}</Pill>}
            </div>
          </div>
        </div>
        <div className="border-t border-line px-3 py-2 sm:px-4">
          <MachineTabs base={base} tabs={[
            { href: "", label: w.overview }, { href: "signals", label: w.signals }, { href: "results", label: w.results },
            ...(MACHINES[machine.key].backtests.length ? [{ href: "backtests", label: w.backtests }] : []), { href: "strategy", label: w.strategy },
          ]} />
        </div>
      </header>
      {children}
    </div>
  );
}
