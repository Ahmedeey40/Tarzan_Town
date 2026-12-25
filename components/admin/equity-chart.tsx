/** Cumulative R after each trade, as a small SVG line (server-rendered, no script). */
export function EquityChart({ points, label }: { points: { t: string; r: number }[]; label: string }) {
  if (points.length < 2) return null;
  const width = 640;
  const height = 200;
  const pad = 28;
  const values = [0, ...points.map((p) => p.r)];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => pad + (i / (points.length - 1)) * (width - pad * 2);
  const y = (r: number) => pad + ((max - r) / span) * (height - pad * 2);
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.r).toFixed(1)}`).join(" ");
  const last = points[points.length - 1].r;
  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="h-auto w-full">
        <line x1={pad} x2={width - pad} y1={y(0)} y2={y(0)} stroke="currentColor" className="text-white/20" strokeDasharray="4 4" />
        <polyline points={line} fill="none" strokeWidth="2.5" strokeLinejoin="round" className={last >= 0 ? "stroke-emerald-400" : "stroke-rose-400"} />
        <text x={pad} y={14} className="fill-slate-400 text-[11px]">{max.toFixed(1)} R</text>
        <text x={pad} y={height - 6} className="fill-slate-400 text-[11px]">{min.toFixed(1)} R</text>
        <text x={width - pad} y={14} textAnchor="end" className={`text-[12px] font-semibold ${last >= 0 ? "fill-emerald-300" : "fill-rose-300"}`}>{last.toFixed(2)} R</text>
      </svg>
      <figcaption className="flex justify-between text-xs text-muted"><span>{points[0].t.slice(0, 10)}</span><span>{points[points.length - 1].t.slice(0, 10)}</span></figcaption>
    </figure>
  );
}
