// SPDX-License-Identifier: MPL-2.0
//
// Built-in languages (hune/langpacks.ts), loaded at startup by
// NoranekoStartup.sys.mts before the first window.
//
// The package lists them in res/multilocale.txt, which Firefox reads to
// know its packaged languages. On Windows an unpacked runtime (no omni.ja)
// cannot read it: LocaleService asks for "res/multilocale.txt" and Windows
// file paths refuse the "/" (NS_ERROR_FILE_UNRECOGNIZED_PATH), so only
// en-US is seen. Here the two app sources of the L10nRegistry get the full
// list, as a multi-language build would have had them; the registry then
// sets Services.locale.availableLocales and Firefox picks the language
// (intl.locale.requested, empty: the system's).

function listedLocales() {
  const file = Services.dirsvc.get("GreD", Ci.nsIFile);
  file.append("res");
  file.append("multilocale.txt");
  if (!file.exists()) return [];
  return Cu.readUTF8File(file).split(",").map((l) => l.trim()).filter(
    Boolean,
  );
}

const locales = listedLocales();
const packaged = new Set(Services.locale.packagedLocales);
if (locales.some((l) => !packaged.has(l))) {
  // Same names, metasource and paths as the category entries of
  // components.manifest ("l10n-registry"), so these replace them.
  L10nRegistry.getInstance().updateSources([
    new L10nFileSource(
      "0-toolkit",
      "app",
      locales,
      "resource://gre/localization/{locale}/",
    ),
    new L10nFileSource(
      "5-browser",
      "app",
      locales,
      "resource://app/localization/{locale}/",
    ),
  ]);
}

export const builtInLocales = locales;

// One language for the menus and Hune's own pages: Firefox's
// intl.locale.requested (Services.locale.requestedLocales), empty for the
// system's. Hune's pages and window words read the language Firefox
// settled on (hune/chrome/pages/i18n.js, hune-theme/locale.ts).

/** The language the menus were built in at startup. */
export const startupLocale = Services.locale.appLocaleAsBCP47;

/** The built-in locale ("pt-BR") of a page language code ("pt"). */
export function localeOf(code) {
  return Services.locale.availableLocales.find(
    (l) => l.toLowerCase().split("-")[0] === code,
  );
}

/**
 * Asks for a language now, as Firefox's onboarding does: Fluent text
 * (menus, pages) switches at once; what is not Fluent switches at the
 * next start. A falsy code follows the system's language.
 */
export function requestLanguage(code) {
  const locale = code ? localeOf(code) : undefined;
  if (code && !locale) throw new Error(`language not built in: ${code}`);
  Services.locale.requestedLocales = locale ? [locale] : [];
}

/**
 * True when the language differs from the one Hune started in: what is
 * not Fluent (Hune's tab headings, Arabic's text direction) still shows
 * the old one until a restart.
 */
export function restartNeeded() {
  return Services.locale.appLocaleAsBCP47 !== startupLocale;
}

/** Restarts the browser, as Firefox does after a language change. */
export function restart() {
  const cancelQuit = Cc["@mozilla.org/supports-PRBool;1"].createInstance(
    Ci.nsISupportsPRBool,
  );
  Services.obs.notifyObservers(
    cancelQuit,
    "quit-application-requested",
    "restart",
  );
  if (!cancelQuit.data) {
    Services.startup.quit(
      Services.startup.eAttemptQuit | Services.startup.eRestart,
    );
  }
}
