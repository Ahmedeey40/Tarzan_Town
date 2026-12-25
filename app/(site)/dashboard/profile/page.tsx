import { ProfileForm } from "@/components/forms/account-forms";
import { getViewer } from "@/lib/data";
import { getT } from "@/lib/locale";

export default async function ProfilePage() {
  const { t } = getT();
  const { user, profile } = await getViewer();
  if (!user) return null;
  return (
    <div className="card max-w-2xl p-6 sm:p-8">
      <h2 className="mb-6 font-display text-xl font-bold text-white">{t("dash.profile")}</h2>
      <ProfileForm
        userId={user.id}
        profile={{ full_name: profile?.full_name ?? "", bio: profile?.bio ?? null, avatar_url: profile?.avatar_url ?? null, is_public: profile?.is_public ?? true }}
        labels={{ fullName: t("form.fullName"), bio: t("form.bio"), optional: t("form.optional"), upload: t("form.upload"), uploading: t("form.uploading"), imageRules: t("form.imageRules"), publicProfile: t("form.publicProfile"), save: t("common.save"), saving: t("common.saving") }}
      />
    </div>
  );
}
