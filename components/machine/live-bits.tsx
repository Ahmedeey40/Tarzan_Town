"use client";
import { useEffect, useState } from "react";
import { saveTimezone } from "@/app/actions/machine";

const pad = (n: number) => String(n).padStart(2, "0");

/** How long a trade has been running, counting live. */
export function RunningTimer({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return <span className="font-mono tabular-nums" dir="ltr">{pad(Math.floor(s / 3600))}:{pad(Math.floor((s % 3600) / 60))}:{pad(s % 60)}</span>;
}

/** Time left on a plan: days, then hours and minutes, counting down. */
export function Countdown({ until, labels }: { until: string; labels: { days: string; ended: string } }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id); }, []);
  const ms = Date.parse(until) - now;
  if (ms <= 0) return <span className="text-rose-300">{labels.ended}</span>;
  const days = Math.floor(ms / 86_400_000), hours = Math.floor((ms % 86_400_000) / 3_600_000), minutes = Math.floor((ms % 3_600_000) / 60_000);
  return <span dir="ltr" className="font-mono tabular-nums"><span className="font-display text-2xl font-bold text-white">{days}</span> {labels.days} {pad(hours)}:{pad(minutes)}</span>;
}

/** A moment on the reader's own clock. */
export function LocalTime({ at }: { at: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(new Intl.DateTimeFormat(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(at)));
  }, [at]);
  return <time dateTime={at}>{text || at.slice(0, 16).replace("T", " ")}</time>;
}

/** Saves the browser's time zone once it differs from the saved one (machine messages then use it). */
export function TimezoneSync({ saved }: { saved: string | null }) {
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && zone !== saved) void saveTimezone(zone);
  }, [saved]);
  return null;
}
