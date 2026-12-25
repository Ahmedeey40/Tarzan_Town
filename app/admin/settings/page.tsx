import SettingsEditor from "@/components/admin/settings-editor";
import { SECTIONS } from "@/lib/admin/settings-sections";
import { adminDb } from "@/lib/admin/guard";
import { formLabels } from "@/lib/admin/labels";
import { getT } from "@/lib/locale";

export default async function SettingsPage() {
  const { locale, t } = getT();
  const admin = await adminDb();
  if (!admin) return null;
  const { data } = await admin.db.from("settings").select("key, value");
  const settings = Object.fromEntries((data ?? []).map((row) => [row.key, row.value ?? {}]));
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <h1 className="font-display text-3xl font-bold text-white">{t("admin.settings")}</h1>
      <p className="notice-info">{t("admin.translations")}</p>
      <SettingsEditor sections={SECTIONS(t)} settings={settings} locale={locale} labels={formLabels(t)} />
    </div>
  );
}
