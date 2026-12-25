"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Trash2 } from "lucide-react";
import { deleteRow, quickSet } from "@/app/admin/actions";

export function QuickButton({ resource, id, set, label, tone = "ghost" }: { resource: string; id: string; set: Record<string, string | boolean>; label: string; tone?: "ghost" | "primary" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(async () => { const result = await quickSet(resource, id, set); if (!result.ok) alert(result.message); router.refresh(); })}
      className={`${tone === "primary" ? "btn-primary" : "btn-ghost"} btn-sm`}>{label}</button>
  );
}

export function DeleteButton({ resource, id, label, confirm, after }: { resource: string; id: string; label: string; confirm: string; after?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} aria-label={label} title={label}
      onClick={() => { if (!window.confirm(confirm)) return; start(async () => { const result = await deleteRow(resource, id); if (!result.ok) { alert(result.message); return; } if (after) router.replace(after); router.refresh(); }); }}
      className="btn-danger btn-sm"><Trash2 size={14} /><span className="sr-only sm:not-sr-only">{label}</span></button>
  );
}
