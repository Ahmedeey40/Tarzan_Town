"use client";
import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

export function Submit({ children, pending, className = "btn-primary" }: { children: ReactNode; pending: string; className?: string }) {
  const status = useFormStatus();
  return (
    <button type="submit" className={className} disabled={status.pending}>
      {status.pending ? pending : children}
    </button>
  );
}

export function Notice({ state }: { state: { ok: boolean; message: string } | null }) {
  if (!state?.message) return null;
  return <p role="status" className={state.ok ? "notice-ok" : "notice-error"}>{state.message}</p>;
}
