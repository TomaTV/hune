// SPDX-License-Identifier: MPL-2.0
//
// The logic of hune://extensions that does not need the browser: which
// add-ons are listed, the toolbar widget of an extension, its site access
// and the mods' state. Plain functions on globalThis.HuneExtModel, so the
// page and hune/extensions_test.ts share them.

"use strict";

(() => {
  const PRIVATE_PERM = "internal:privateBrowsingAllowed";
  const ALL_SITES = ["<all_urls>", "*://*/*", "http://*/*", "https://*/*"];

  /** Extensions the user installed or Hune ships (uBlock Origin), not
   *  themes, plugins, dictionaries, language packs or built-in parts. */
  function listed(addon) {
    return addon.type === "extension" && !addon.hidden && !addon.isSystem &&
      !addon.isBuiltin;
  }

  /** Same order as the mock-up: enabled first, then by name. */
  function sorted(addons, locale = "en") {
    return [...addons].sort((a, b) =>
      (Number(a.userDisabled) - Number(b.userDisabled)) ||
      a.name.localeCompare(b.name, locale)
    );
  }

  /** The id of the toolbar button Firefox makes for an extension's action
   *  (ExtensionCommon.makeWidgetId + "-browser-action"). */
  function widgetId(addonId) {
    return addonId.toLowerCase().replace(/[^a-z0-9_-]/g, "_") +
      "-browser-action";
  }

  const isAllSites = (origin) => ALL_SITES.includes(origin);

  /** Whether the extension asks for every site, so a site access choice
   *  makes sense. */
  function asksAllSites(origins = []) {
    return origins.some(isAllSites);
  }

  /** "all" when every site is granted now, "click" when none is. */
  function siteAccess(grantedOrigins = []) {
    return grantedOrigins.some(isAllSites) ? "all" : "click";
  }

  /** The origins to grant or take back for a site access choice. */
  function siteAccessChange(origins, access) {
    return {
      permissions: [],
      origins: origins.filter(isAllSites),
      grant: access === "all",
    };
  }

  const allowedInPrivate = (permissions = []) =>
    permissions.includes(PRIVATE_PERM);

  /** Whether a mod's file shows in the list (not a user script). */
  const isMod = (name) => /\.css$/i.test(name) && !/\.uc\.css$/i.test(name);

  /** Disabled mods from the "UserCSSLoader.disabled_list" pref value. */
  function disabledMods(pref) {
    let list = "";
    try {
      list = decodeURIComponent(pref ?? "");
    } catch (_) {
      list = "";
    }
    return list.split("|").filter(Boolean);
  }

  /** The text of the count under the title. */
  function count(n, t) {
    return n === 1 ? t("1 extension") : t("{n} extensions").replace("{n}", n);
  }

  globalThis.HuneExtModel = {
    PRIVATE_PERM,
    listed,
    sorted,
    widgetId,
    asksAllSites,
    siteAccess,
    siteAccessChange,
    allowedInPrivate,
    isMod,
    disabledMods,
    count,
  };
})();
