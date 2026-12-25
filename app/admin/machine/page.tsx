import Link from "next/link";
import { Bot, FlaskConical, ReceiptText, Wallet, Zap } from "lucide-react";
import { PageTitle, Panel, Pill, Stat } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { marketState, twoZones } from "@/lib/machine/time";
import { formatDate } from "@/lib/format";
import { getT } from "@/lib/locale";

export default async function MachineOverview() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const zones: [string, string] = [m.settings.sessions.display_tz, m.settings.sessions.second_tz];
  const count = async (table: string, build?: (q: any) => any) => {
    let query = m.db.from(table).select("*", { count: "exact", head: true });
    if (build) query = build(query);
    const { count: total } = await query;
    return total ?? 0;
  };
  const now = new Date().toISOString();
  const [sources, product, waiting, activeSubs, linked, jobs, activeSignals] = await Promise.all([
    m.db.from("market_data_sources").select("name, kind, last_ok_at").eq("enabled", true).order("priority"),
    m.db.from("products").select("slug, published").eq("kind", "machine").limit(1).maybeSingle(),
    count("payments", (q) => q.eq("status", "submitted")),
    count("subscriptions", (q) => q.eq("status", "active").lte("starts_at", now).gt("ends_at", now)),
    count("telegram_links"),
    count("backtest_jobs", (q) => q.in("status", ["queued", "running", "paused"])),
    count("trading_signals", (q) => q.in("status", ["active", "tp1", "tp2"])),
  ]);
  const market = marketState(m.settings.market_hours);
  const scanner = m.heartbeats.find((beat) => beat.worker === "market_scanner");
  const live = (sources.data ?? []).filter((source) => source.kind === "live");
  const c = m.settings.controls;
  return (
    <div className="space-y-6">
      <PageTitle title={t("admin.machine")} text={twoZones(new Date(), zones, locale)} />
      {product.data && !product.data.published && (
        <p className="notice-info">{t("m.productHidden")} <Link className="underline" href={`/products/${product.data.slug}`}>{t("m.openProduct")}</Link></p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("m.machineStatus")} value={c.master ? t("m.on") : t("m.off")} tone={c.master ? "ok" : "bad"} />
        <Stat label={t("m.market")} value={t(market === "open" ? "m.marketOpen" : market === "break" ? "m.marketBreak" : "m.marketClosed")} tone={market === "open" ? "ok" : "warn"} hint={t("m.marketNote")} />
        <Stat label={t("m.dataSource")} value={live[0]?.name ?? t("m.noSource")} tone={live[0] ? "info" : "bad"} />
        <Stat label={t("m.lastScan")} value={scanner ? twoZones(scanner.last_seen, zones, locale) : t("m.never")} tone={scanner && m.fresh(scanner) ? "ok" : "muted"} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { href: "/admin/machine/payments", icon: Wallet, label: t("m.pendingPayments"), value: waiting, warn: waiting > 0 },
          { href: "/admin/machine/subscriptions", icon: ReceiptText, label: t("m.activeSubs"), value: activeSubs },
          { href: "/admin/machine/telegram", icon: Bot, label: t("m.linkedTelegram"), value: linked },
          { href: "/admin/machine/backtests", icon: FlaskConical, label: t("m.jobs"), value: `${jobs}/10` },
          { href: "/admin/machine/signals", icon: Zap, label: t("m.activeSignals"), value: activeSignals },
        ].map((item) => (
          <Link key={item.href} href={item.href} className={`card card-hover flex items-center gap-3 p-4 ${item.warn ? "border-amber-400/50" : ""}`}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-400/10 text-amber-300"><item.icon size={18} /></span>
            <span className="min-w-0"><span className="block font-display text-xl font-bold text-white">{item.value}</span><span className="block truncate text-xs text-muted">{item.label}</span></span>
          </Link>
        ))}
      </div>
      <Panel title={t("m.workers")}>
        {m.heartbeats.length === 0 ? (
          <p className="notice-info">{t("m.noWorkers")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {m.heartbeats.map((beat) => (
              <li key={beat.worker} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="font-mono text-slate-200">{beat.worker}</span>
                <span className="flex items-center gap-3 text-xs text-muted">{formatDate(beat.last_seen, locale)} <Pill tone={m.fresh(beat) ? "ok" : "bad"}>{m.fresh(beat) ? t("m.workerOk") : t("m.workerOffline")}</Pill></span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
