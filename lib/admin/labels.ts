import type { Translate } from "../i18n";

/** Words the admin forms need, in the visitor's language. */
export const formLabels = (t: Translate) => ({
  upload: t("form.upload"), uploading: t("form.uploading"), imageRules: t("form.imageRules"), remove: t("admin.remove"),
  pasteLink: t("admin.pasteLink"), save: t("common.save"), saving: t("common.saving"), back: t("admin.backToList"),
  translations: t("admin.translations"), markdown: t("admin.markdown"), makeSlug: t("admin.makeSlug"), addRow: t("admin.addRow"),
  saved: t("admin.settingsSaved"),
});
