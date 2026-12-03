// SPDX-License-Identifier: MPL-2.0
//
// Translations for Hune's own pages (new tab, welcome, settings, history,
// bookmarks). The key is the English text, so a missing entry shows
// English. Each language is one file in locales/, loaded only when it is
// the one in use. At load, text nodes and a few attributes are translated
// in place; scripts call HuneI18n.t("English text") for what they build.
//
// Language: pref hune.locale = "auto" or one of LANGS. "auto" takes the
// first language other than English, among the interface's and the
// system's, that Hune has; English otherwise. Arabic pages are laid out
// right to left. Every language but English and French is machine-drafted
// and waits for a native speaker's review.

"use strict";

(() => {
  /** Languages Hune's pages speak, each in its own name. */
  const LANGS = [
    ["en", "English"],
    ["fr", "Français"],
    ["es", "Español"],
    ["de", "Deutsch"],
    ["it", "Italiano"],
    ["pt", "Português"],
    ["ru", "Русский"],
    ["zh", "中文"],
    ["ja", "日本語"],
    ["ko", "한국어"],
    ["hi", "हिन्दी"],
    ["ar", "العربية"],
  ];
  const CODES = new Set(LANGS.map(([code]) => code));
  const RTL = new Set(["ar"]);

  function lang() {
    const pref = Services.prefs.getStringPref("hune.locale", "en");
    if (CODES.has(pref)) return pref;
    const candidates = [
      Services.locale.appLocaleAsBCP47,
      ...(Services.locale.regionalPrefsLocales ?? []),
    ];
    // The build's own language is English, so the first other language
    // Hune has wins.
    for (const l of candidates) {
      const base = (l ?? "").toLowerCase().split("-")[0];
      if (base !== "en" && CODES.has(base)) return base;
    }
    return "en";
  }

  const current = lang();
  globalThis.HuneLocales ??= {};
  let dict = {};
  if (current !== "en") {
    try {
      Services.scriptloader.loadSubScript(
        `chrome://hune-pages/content/locales/${current}.js`,
        globalThis,
      );
      dict = globalThis.HuneLocales[current] ?? {};
    } catch (e) {
      console.error("[HuneI18n]", current, e);
    }
  }
  const has = (en) => Object.hasOwn(dict, en);
  const t = (en) => (has(en) ? dict[en] : en);

  function translate(rootNode) {
    if (current === "en") return;
    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const raw = node.nodeValue;
      const key = raw.replace(/\s+/g, " ").trim();
      if (!key || !has(key)) continue;
      // Keep the surrounding spaces of inline text (e.g. after <strong>).
      const lead = /^\s/.test(raw) && !/^[,.:;，。：、]/.test(dict[key])
        ? " "
        : "";
      const trail = /\s$/.test(raw) ? " " : "";
      node.nodeValue = lead + dict[key] + trail;
    }
    for (const attr of ["placeholder", "aria-label", "title"]) {
      for (const el of rootNode.querySelectorAll(`[${attr}]`)) {
        const v = el.getAttribute(attr);
        if (has(v)) el.setAttribute(attr, dict[v]);
      }
    }
  }

  document.documentElement.lang = current;
  if (RTL.has(current)) document.documentElement.dir = "rtl";
  if (has(document.title)) document.title = dict[document.title];
  translate(document.body);

  globalThis.HuneI18n = { t, lang: current, translate, LANGS };
})();
