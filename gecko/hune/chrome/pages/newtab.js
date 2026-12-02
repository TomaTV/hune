// SPDX-License-Identifier: MPL-2.0
//
// Hune new tab page. Runs with the system principal (it is registered as
// about:newtab and about:home by NoranekoStartup.sys.mts), so it reads the
// default search engine and the most visited sites directly, with no
// network request of its own.

"use strict";

(() => {
  const root = document.documentElement;
  const hasServices = typeof Services !== "undefined";

  // Theme: hune.theme.mode = system | day | night (same pref as the chrome).
  const dark = matchMedia("(prefers-color-scheme: dark)");
  function applyTheme() {
    let mode = "system";
    try {
      if (hasServices) mode = Services.prefs.getStringPref("hune.theme.mode", "system");
    } catch (_) { /* default */ }
    const theme = mode === "day" || mode === "night"
      ? mode
      : (dark.matches ? "night" : "day");
    root.setAttribute("hune-theme", theme);
  }
  applyTheme();
  dark.addEventListener("change", applyTheme);
  if (hasServices) {
    const observer = { observe: applyTheme };
    Services.prefs.addObserver("hune.theme.mode", observer);
    addEventListener("unload", () =>
      Services.prefs.removeObserver("hune.theme.mode", observer));
  }

  // Greeting by time of day.
  const hour = new Date().getHours();
  document.getElementById("greeting").textContent = hour < 5
    ? "Good night"
    : hour < 12
    ? "Good morning"
    : hour < 18
    ? "Good afternoon"
    : "Good evening";

  // Search: an address opens directly, anything else goes to the default
  // engine (DuckDuckGo unless the user changed it).
  const form = document.getElementById("search");
  const input = document.getElementById("q");
  function looksLikeAddress(text) {
    if (/\s/.test(text)) return false;
    if (/^[a-z][a-z0-9+.-]*:\/?\//i.test(text) || /^about:/i.test(text)) return true;
    return /^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/.*)?$/i.test(text);
  }
  async function target(text) {
    if (looksLikeAddress(text)) {
      return /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^localhost:/i.test(text)
        ? text
        : `https://${text}`;
    }
    try {
      const engine = await Services.search.getDefault();
      return engine.getSubmission(text).uri.spec;
    } catch (_) {
      return `https://duckduckgo.com/?q=${encodeURIComponent(text)}`;
    }
  }
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text) location.href = await target(text);
  });

  // Most visited sites, from local history (frecency). Nothing sponsored,
  // nothing pinned by default.
  async function topSites() {
    if (!hasServices) return [];
    const { NewTabUtils } = ChromeUtils.importESModule(
      "resource://gre/modules/NewTabUtils.sys.mjs",
    );
    const links = await NewTabUtils.activityStreamLinks.getTopSites({
      numItems: 8,
      includeFavicon: false,
      onePerDomain: true,
    });
    return (links || []).filter((l) => /^https?:/.test(l.url)).slice(0, 8);
  }
  function label(link) {
    try {
      return link.title || new URL(link.url).hostname.replace(/^www\./, "");
    } catch (_) {
      return link.url;
    }
  }
  topSites().then((links) => {
    const list = document.getElementById("sites");
    if (!links.length) {
      document.getElementById("empty").hidden = false;
      return;
    }
    for (const link of links) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = link.url;
      a.title = link.url;
      const img = document.createElement("img");
      img.alt = "";
      img.src = `page-icon:${link.url}`;
      img.onerror = () => { img.src = "chrome://hune-pages/content/favicon.svg"; };
      const span = document.createElement("span");
      span.textContent = label(link);
      a.append(img, span);
      li.append(a);
      list.append(li);
    }
  }).catch((e) => {
    console.error("[HuneNewTab]", e);
    document.getElementById("empty").hidden = false;
  });
})();
