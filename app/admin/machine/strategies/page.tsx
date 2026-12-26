import { StrategyControls } from "@/components/admin/machine-forms";
import { PageTitle, Pill } from "@/components/admin/machine-ui";
import { machineAdmin } from "@/lib/machine/admin-data";
import { formatDate } from "@/lib/format";
import { pick, type Text } from "@/lib/i18n";
import { getT } from "@/lib/locale";

type Strategy = { id: string; key: string; name: string; description: Text; enabled: boolean; implemented: boolean; current_version: number };
type Version = { strategy_id: string; version: number; params: Record<string, unknown>; notes: string | null; created_at: string };

export default async function MachineStrategies() {
  const { locale, t } = getT();
  const m = await machineAdmin();
  if (!m) return null;
  const [{ data: strategies }, { data: versions }] = await Promise.all([
    m.db.from("strategies").select("*").order("sort"),
    m.db.from("strategy_versions").select("strategy_id, version, params, notes, created_at").order("version", { ascending: false }),
  ]);
  const byStrategy = new Map<string, Version[]>();
  for (const version of (versions ?? []) as Version[]) byStrategy.set(version.strategy_id, [...(byStrategy.get(version.strategy_id) ?? []), version]);
  return (
    <div className="space-y-6">
      <PageTitle title={t("m.strategies")} text={t("m.stratNote")} />
      <div className="grid gap-4 lg:grid-cols-2">
        {((strategies ?? []) as Strategy[]).map((strategy) => {
          const list = byStrategy.get(strategy.id) ?? [];
          const current = list.find((version) => version.version === strategy.current_version) ?? list[0];
          return (
            <article key={strategy.id} className="card space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">{strategy.name}</h2>
                  <p className="mt-1 text-sm text-muted">{pick(strategy.description, locale)}</p>
                </div>
                <div className="flex gap-2">
                  <Pill tone={strategy.implemented ? "ok" : "warn"}>{strategy.implemented ? t("m.built") : t("m.notBuilt")}</Pill>
                  <Pill tone="muted">{t("m.version")} {strategy.current_version}</Pill>
                </div>
              </div>
              <StrategyControls id={strategy.id} strategyKey={strategy.key} enabled={strategy.enabled} params={JSON.stringify(current?.params ?? {}, null, 2)} labels={{
                on: t("m.enabled"), off: t("m.off"), params: t("m.params"), saveVersion: t("m.saveVersion"), notes: t("m.versionNotes"),
                rr: locale === "so" ? "Risk / Reward (R)" : locale === "ar" ? "المخاطرة إلى العائد (R)" : "Risk / Reward (R)",
                expiryBars: locale === "so" ? "Dhammadka amarka sugaya (M5 bars)" : locale === "ar" ? "انتهاء الأمر المعلق (شموع M5)" : "Pending order expiry (M5 bars)",
              }} />
              {list.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-xs text-muted">{t("m.versions")} ({list.length})</summary>
                  <ul className="mt-2 space-y-1 text-xs text-muted">
                    {list.map((version) => <li key={version.version}>v{version.version} · {formatDate(version.created_at, locale)}{version.notes ? ` · ${version.notes}` : ""}</li>)}
                  </ul>
                </details>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
