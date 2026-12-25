"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setRole } from "@/app/admin/actions";

export default function RoleButton({ id, role, label, confirm }: { id: string; role: "user" | "admin"; label: string; confirm: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button disabled={pending} onClick={() => { if (!window.confirm(confirm)) return; start(async () => { const result = await setRole(id, role); if (!result.ok) alert(result.message); router.refresh(); }); }}
      className={`${role === "admin" ? "btn-ghost" : "btn-danger"} btn-sm`}>{label}</button>
  );
}
