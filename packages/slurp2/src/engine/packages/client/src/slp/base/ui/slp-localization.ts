import i18next from "i18next";
import english from "../../locales/en.json";

/**
 * Slurp's own i18next instance. slp-client-entry.tsx puts it inside <I18nextProvider>, so components read it through
 * `useTranslation()`. Never `.use(initReactI18next)`: that would make it the Engine's global instance.
 *
 * Code outside React with no `t` handed in (the `errorMessage` helpers, the backup requests) reads it here. The global
 * `i18next` import is the Engine's instance, whose catalog has none of Slurp's keys.
 */
export const slpLocalization = i18next.createInstance();

void slpLocalization.init({
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  lng: "en",
  resources: { en: { translation: english } },
});
