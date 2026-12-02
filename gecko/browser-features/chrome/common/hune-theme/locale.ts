/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The few words Hune adds to the browser window, in English and French.
// Same rule as Hune's pages (hune/chrome/pages/i18n.js): pref hune.locale
// = auto | en | fr; auto picks French when the interface or the system is.

export const LOCALE_PREF = "hune.locale";

const FR: Record<string, string> = {
  "Today": "Aujourd'hui",
  "Earlier": "Plus tôt",
  "Theme: follows the system": "Thème : comme le système",
  "Theme: day": "Thème : jour",
  "Theme: night": "Thème : nuit",
  "Personal": "Personnel",
  "Spaces": "Espaces",
  "New space": "Nouvel espace",
  "click for the next space": "cliquer pour l'espace suivant",
};

/** "fr" or "en", from the pref and, for "auto", the given locales. */
export function pickLang(
  pref: string,
  locales: (string | undefined)[],
): "fr" | "en" {
  if (pref === "fr" || pref === "en") return pref;
  return locales.some((l) => /^fr\b/i.test(l ?? "")) ? "fr" : "en";
}

/** Hune's language for the browser window, read now. */
export function huneLang(): "fr" | "en" {
  return pickLang(Services.prefs.getStringPref(LOCALE_PREF, "auto"), [
    Services.locale.appLocaleAsBCP47,
    ...(Services.locale.regionalPrefsLocales ?? []),
  ]);
}

/** English text in Hune's language. */
export function tr(en: string, lang: "fr" | "en" = huneLang()): string {
  return lang === "fr" ? FR[en] ?? en : en;
}
