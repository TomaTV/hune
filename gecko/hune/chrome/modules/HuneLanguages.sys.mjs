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
