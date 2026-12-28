"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Play, Power } from "lucide-react";
import { setMachineSwitch, startMachineBacktest, type Result } from "@/app/admin/machines/actions";

/** A big ON / OFF switch row: the label, the state, one button. */
export function SwitchRow({ machine, name, label, on, locked, labels }: {
  machine: string; name: string; label: string; on: boolean; locked?: boolean;
  labels: { on: string; off: string; saving: string };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<Result | null>(null);
  const flip = () => start(async () => {
    const result = await setMachineSwitch(machine, name, !on);
    setState(result.ok ? null : result);
    if (result.ok) router.refresh();
  });
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-white/[0.02] px-4 py-3">
      <div className="min-w-0">
        <p className="font-medium text-white">{label}</p>
        {state && <p role="status" className="mt-1 text-xs text-rose-300">{state.message}</p>}
      </div>
      <button type="button" onClick={flip} disabled={pending || (locked && !on)} aria-pressed={on}
        className={`inline-flex min-w-[96px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition disabled:opacity-50 ${on ? "bg-emerald-500/90 text-ink hover:bg-emerald-400" : "border border-line bg-white/[0.04] text-slate-300 hover:text-white"}`}>
        <Power size={15} /> {pending ? labels.saving : on ? labels.on : labels.off}
      </button>
    </div>
  );
}

/** START button for one prepared backtest. */
export function BacktestButton({ machine, id, label, start: startLabel }: { machine: string; id: string; label: string; start: string }) {
  const router = useRouter();
  const [pending, go] = useTransition();
  const [state, setState] = useState<Result | null>(null);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white/[0.02] px-4 py-3">
      <div>
        <p className="font-medium text-white">{label}</p>
        {state && <p role="status" className={`mt-1 text-xs ${state.ok ? "text-emerald-300" : "text-rose-300"}`}>{state.message}</p>}
      </div>
      <button type="button" disabled={pending} onClick={() => go(async () => { const r = await startMachineBacktest(machine, id); setState(r); if (r.ok) router.refresh(); })} className="btn-primary btn-sm">
        <Play size={14} /> {startLabel}
      </button>
    </div>
  );
}
