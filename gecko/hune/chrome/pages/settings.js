// SPDX-License-Identifier: MPL-2.0
//
// Hune settings (G9), registered as about:settings by NoranekoStartup.sys.mts.
// A short page over Firefox's prefs: each row below names the pref it
// writes, so this file is also the list of what Hune exposes. Everything
// else stays in about:preferences ("All settings") and about:config
// (hune://config). Runs with the system principal.

"use strict";

(() => {
  const root = document.documentElement;
  const prefs = Services.prefs;
  const t = globalThis.HuneI18n?.t ?? ((s) => s);

  // --- theme (same rule as the other Hune pages) -------------------------
  const dark = matchMedia("(prefers-color-scheme: dark)");
  function applyTheme() {
    const m = prefs.getStringPref("hune.theme.mode", "system");
    root.setAttribute(
      "hune-theme",
      m === "day" || m === "night" ? m : (dark.matches ? "night" : "day"),
    );
  }
  applyTheme();
  dark.addEventListener("change", applyTheme);

  const chromeWindow = () => {
    try {
      return globalThis.browsingContext.topChromeWindow;
    } catch (_) {
      return null;
    }
  };
  const openTab = (url) => {
    const win = chromeWindow();
    if (win?.switchToTabHavingURI) win.switchToTabHavingURI(url, true);
    else location.href = url;
  };

  // --- pref access by type ------------------------------------------------
  const read = {
    bool: (p, d) => prefs.getBoolPref(p, d),
    int: (p, d) => prefs.getIntPref(p, d),
    string: (p, d) => prefs.getStringPref(p, d),
  };
  const write = {
    bool: (p, v) => prefs.setBoolPref(p, v),
    int: (p, v) => prefs.setIntPref(p, v),
    string: (p, v) => prefs.setStringPref(p, v),
  };

  // Floorp's inactivity unloading is one JSON pref.
  const UNLOAD_PREF = "floorp.tabs.autoUnload";
  function readUnload() {
    try {
      return JSON.parse(prefs.getStringPref(UNLOAD_PREF, "{}"));
    } catch (_) {
      return {};
    }
  }

  const DNS = {
    off: { mode: 5, uri: "" },
    quad9: { mode: 2, uri: "https://dns.quad9.net/dns-query" },
    mullvad: { mode: 2, uri: "https://dns.mullvad.net/dns-query" },
  };

  const SHUTDOWN_PREFS = [
    "privacy.clearOnShutdown_v2.cookiesAndStorage",
    // Firefox 161's names (historyFormDataAndDownloads is the old one).
    "privacy.clearOnShutdown_v2.browsingHistoryAndDownloads",
    "privacy.clearOnShutdown_v2.formdata",
    "privacy.clearOnShutdown_v2.cache",
  ];

  // --- the settings ---------------------------------------------------------
  // Menu items that can be hidden (Settings > Menus, pref hune.menus.hidden,
  // applied by browser-features/chrome/common/hune-menus).
  const MENUS_PREF = "hune.menus.hidden";
  const PAGE_MENU = [
    ["context-openlinkintab", "Open Link in New Tab"],
    ["context-openlinkinsplitview", "Open Link in Split View"],
    ["context-openlinkinusercontext-menu", "Open Link in New Container Tab"],
    ["context_openInWorkspace", "Open Link in Another Space"],
    ["context-openlink", "Open Link in New Window"],
    ["context-openlinkprivate", "Open Link in New Private Window"],
    ["context-previewlink", "Preview Link"],
    ["context-bookmarklink", "Bookmark Link…"],
    ["context-savelink", "Save Link As…"],
    ["context-stripOnShareLink", "Copy Clean Link"],
    ["context-sendlinktodevice", "Send Link to Device"],
    ["context-video-pictureinpicture", "Watch in Picture-in-Picture"],
    ["context-imagetext", "Copy Text From Image"],
    ["context-sendimage", "Email Image…"],
    ["context-setDesktopBackground", "Set Image as Desktop Background…"],
    ["context-take-screenshot", "Take Screenshot"],
    ["context-use-mini-window", "Move Section to Mini Window"],
    ["context-translate-selection", "Translate Selection…"],
    ["context-print-selection", "Print Selection…"],
    ["context-create-aitab", "Create Smart Page"],
    ["context-savepage", "Save Page As…"],
    ["context-sendpagetodevice", "Send to Device"],
    ["context-viewsource", "View Page Source"],
    ["context-inspect-a11y", "Inspect Accessibility Properties"],
    ["context-inspect", "Inspect"],
  ];
  const TAB_MENU = [
    ["context_moveTabToSplitView", "Add to Split View"],
    ["context_unloadTab", "Put Tab to Sleep"],
    ["context_duplicateTab", "Duplicate Tab"],
    ["context_bookmarkTab", "Bookmark Tab"],
    ["context_addNote", "Add Note"],
    ["context_MoveTabToOtherWorkspace", "Move Tab to Another Space"],
    ["context_reopenInContainer", "Open in New Container Tab"],
    ["context_createAITab", "Create Smart Page"],
    ["context_selectAllTabs", "Select All Tabs"],
    ["context_shareSelectedTabs", "Share"],
  ];

  // kind: toggle | choice | action | custom. "invert" shows the opposite of
  // a bool pref. "get"/"set" replace plain pref access when one row writes
  // several prefs.
  const SECTIONS = [
    {
      id: "general",
      title: "General",
      rows: [
        {
          kind: "choice",
          label: "When Hune starts",
          pref: "browser.startup.page",
          type: "int",
          fallback: 3,
          options: [[3, "Reopen my tabs"], [1, "New tab"]],
          hint: "Only the active tab loads; the others wait until you open them.",
        },
        {
          kind: "custom",
          label: "Default browser",
          render: renderDefaultBrowser,
          keywords: "default browser windows",
        },
        {
          kind: "custom",
          label: "Language",
          hint: "Hune's pages and the browser's menus.",
          render: renderLanguage,
          keywords:
            "langue idioma sprache lingua língua язык 语言 言語 언어 भाषा لغة french français english",
        },
        {
          kind: "action",
          label: "Welcome tour",
          hint: "Theme, import, search engine, layout and spaces, again.",
          button: "Run it again",
          run: () => openTab("about:welcome"),
          keywords: "onboarding import",
        },
      ],
    },
    {
      id: "import",
      title: "Import",
      rows: [
        {
          kind: "custom",
          stack: true,
          label: "Bring your things from another browser",
          hint: "Read on this computer, written into Hune. Nothing leaves your device.",
          render: (box) => {
            const host = document.createElement("div");
            box.append(host);
            globalThis.HuneImport?.mount(host);
          },
          keywords:
            "import migrate firefox chrome edge brave opera vivaldi safari librewolf zen bookmarks history passwords cookies tabs csv",
        },
      ],
    },
    {
      id: "appearance",
      title: "Appearance",
      rows: [
        {
          kind: "choice",
          label: "Theme",
          pref: "hune.theme.mode",
          type: "string",
          fallback: "system",
          options: [["system", "System"], ["day", "Day"], ["night", "Night"]],
          keywords: "dark light night day",
        },
        {
          kind: "toggle",
          label: "Compact mode",
          hint: "More room for the page: what is hidden comes back at the window edge. Ctrl+B.",
          pref: "hune.compact.enabled",
          fallback: false,
        },
        {
          kind: "choice",
          label: "Compact mode hides",
          pref: "hune.compact.mode",
          type: "string",
          fallback: "full",
          options: [["full", "Both bars"], ["top", "Top bar"], ["left", "Tabs"]],
          keywords: "compact zen focus full screen hide",
        },
        {
          kind: "toggle",
          label: "Tabs in a sidebar",
          hint: "Off puts the tabs back in a row at the top.",
          pref: "sidebar.verticalTabs",
          fallback: true,
          keywords: "vertical horizontal",
        },
      ],
    },
    {
      id: "wallpaper",
      title: "Wallpaper",
      rows: [
        {
          kind: "custom",
          stack: true,
          label: "New tab background",
          hint: "Shown on the new tab page only.",
          render: (box) => globalThis.HuneWallpaperSettings?.mount(box),
          keywords:
            "wallpaper background colour color gradient photo photos image desert dunes new tab",
        },
      ],
    },
    {
      id: "search",
      title: "Search",
      rows: [
        {
          kind: "custom",
          label: "Search engine",
          stack: true,
          render: renderEngines,
          keywords: "duckduckgo brave ecosia qwant startpage",
        },
        {
          kind: "toggle",
          label: "Search suggestions",
          hint: "Off: nothing you type is sent before you press Enter.",
          pref: "browser.search.suggest.enabled",
          fallback: false,
          // The engine's suggestions and their place in the address bar:
          // the first alone shows nothing there.
          get: () =>
            prefs.getBoolPref("browser.search.suggest.enabled", false) &&
            prefs.getBoolPref("browser.urlbar.suggest.searches", false),
          set: (on) => {
            prefs.setBoolPref("browser.search.suggest.enabled", on);
            prefs.setBoolPref("browser.urlbar.suggest.searches", on);
          },
          watch: [
            "browser.search.suggest.enabled",
            "browser.urlbar.suggest.searches",
          ],
        },
        {
          kind: "action",
          label: "Keyword shortcuts",
          hint: "Type a keyword before your search to use another engine.",
          button: "Edit",
          run: () => openTab("about:preferences#search"),
        },
      ],
    },
    {
      id: "privacy",
      title: "Privacy & security",
      rows: [
        {
          kind: "choice",
          label: "Tracking protection",
          pref: "browser.contentblocking.category",
          type: "string",
          fallback: "strict",
          options: [["strict", "Strict"], ["standard", "Standard"]],
          hint: "Strict blocks trackers, fingerprinting and cross-site cookies. Use Standard if a site breaks.",
          keywords: "trackers ads cookies fingerprinting",
        },
        {
          kind: "custom",
          label: "Block ads (uBlock Origin)",
          hint: "On downloads it from addons.mozilla.org. Off lets ads through on every site.",
          render: renderUblock,
          keywords: "ublock ads adblock blocker",
        },
        {
          kind: "toggle",
          label: "Hide cookie banners",
          hint: "Consent banners of the common tools are not shown. Nothing is accepted for you. Turn it off if a site stays locked.",
          pref: "hune.cookies.hideBanners",
          fallback: true,
          keywords: "cookie banner consent gdpr popup",
        },
        {
          kind: "toggle",
          label: "Clear cookies, site data and history when Hune closes",
          hint: "You stay signed out of sites after a restart.",
          pref: "privacy.sanitize.sanitizeOnShutdown",
          fallback: false,
          set: (on) => {
            prefs.setBoolPref("privacy.sanitize.sanitizeOnShutdown", on);
            if (on) for (const p of SHUTDOWN_PREFS) prefs.setBoolPref(p, true);
          },
          keywords: "cookies exit shutdown",
        },
        {
          kind: "toggle",
          label: "HTTPS only",
          hint: "Hune asks before opening a page without encryption.",
          pref: "dom.security.https_only_mode",
          fallback: true,
        },
        {
          kind: "choice",
          label: "Secure DNS",
          hint: "DNS over HTTPS hides the sites you visit from your network.",
          type: "custom",
          options: [["off", "Off"], ["quad9", "Quad9"], ["mullvad", "Mullvad"]],
          get: () => {
            const mode = prefs.getIntPref("network.trr.mode", 0);
            if (mode !== 2 && mode !== 3) return "off";
            const uri = prefs.getStringPref("network.trr.uri", "");
            return Object.keys(DNS).find((k) => DNS[k].uri === uri) ?? "off";
          },
          set: (v) => {
            prefs.setIntPref("network.trr.mode", DNS[v].mode);
            if (DNS[v].uri) prefs.setStringPref("network.trr.uri", DNS[v].uri);
          },
          watch: ["network.trr.mode", "network.trr.uri"],
          keywords: "doh dns over https",
        },
        {
          kind: "toggle",
          label: "Play DRM-protected content",
          hint: "Off by default. Some streaming sites need it.",
          pref: "media.eme.enabled",
          fallback: false,
          keywords: "drm widevine netflix streaming eme",
        },
        {
          kind: "action",
          label: "Site permissions",
          hint: "Camera, microphone, location, notifications.",
          button: "Manage",
          run: () => openTab("about:preferences#privacy-permissions"),
          keywords: "camera microphone location notifications",
        },
      ],
    },
    {
      id: "tabs",
      title: "Tabs & spaces",
      rows: [
        {
          kind: "choice",
          label: "Put inactive tabs to sleep",
          hint: "Sleeping tabs give their memory back and keep their scroll position.",
          type: "custom",
          options: [["15", "15 min"], ["30", "30 min"], ["60", "1 hour"], ["off", "Never"]],
          get: () => {
            const u = readUnload();
            return u.enabled === false ? "off" : String(u.minInactiveMinutes ?? 30);
          },
          set: (v) => {
            const u = readUnload();
            if (v === "off") u.enabled = false;
            else {
              u.enabled = true;
              u.minInactiveMinutes = Number(v);
            }
            prefs.setStringPref(UNLOAD_PREF, JSON.stringify(u));
          },
          watch: [UNLOAD_PREF],
          keywords: "unload memory discard",
        },
        {
          kind: "custom",
          stack: true,
          label: "Sites that never sleep",
          hint: "A site and its subdomains (example.com) or an address with * (https://mail.example.com/*). Also kept awake when memory runs low.",
          render: renderAwakeSites,
          keywords: "exclude exception never sleep awake keep unload whitelist",
        },
        {
          kind: "toggle",
          label: "Folded folders sleep",
          hint: "Folding a tab folder puts its tabs to sleep; each wakes when you open it.",
          pref: "hune.tabs.folderSleep",
          fallback: true,
          keywords: "groups folders memory",
        },
        {
          kind: "toggle",
          label: "Fold old sleeping tabs",
          hint: "Tabs asleep since before today, outside folders, gather under Earlier; click the heading to show them.",
          pref: "hune.tabs.foldEarlier",
          fallback: true,
          keywords: "earlier sleep asleep fold hide old tabs",
        },
        {
          kind: "action",
          label: "Memory",
          hint: "How much memory Hune and each tab use.",
          button: "Open",
          run: () => openTab("about:usage"),
          keywords: "memory usage cpu hune://memory",
        },
        {
          kind: "toggle",
          label: "Ctrl+T opens a quick search",
          hint: "The window blurs and the address field comes forward. The + button still opens the new tab page.",
          pref: "hune.launcher.enabled",
          fallback: true,
          keywords: "new tab launcher command bar",
        },
        {
          kind: "choice",
          label: "Glance",
          hint: "A link clicked with this key opens in a card over the page. Shift+click still opens a new window.",
          pref: "hune.glance.modifier",
          type: "string",
          fallback: "alt",
          options: [["alt", "Alt+click"], ["ctrl-alt", "Ctrl+Alt+click"], ["off", "Off"]],
          keywords: "preview peek link",
        },
        {
          kind: "toggle",
          label: "Each new space has its own cookies",
          hint: "Sign in to the same site with different accounts in different spaces.",
          pref: "hune.spaces.ownContainer",
          fallback: true,
          keywords: "workspaces containers accounts cookies",
        },
        {
          kind: "toggle",
          label: "Ctrl+Tab in recently used order",
          hint: "With previews of the tabs.",
          pref: "browser.ctrlTab.sortByRecentlyUsed",
          fallback: true,
        },
      ],
    },
    {
      id: "menus",
      title: "Menus",
      rows: [
        {
          kind: "custom",
          label: "Page menu",
          hint: "The menu of a right click on a page, a link or an image.",
          stack: true,
          render: (box) => renderMenu(box, PAGE_MENU),
          keywords: "context menu right click " + PAGE_MENU.map((i) => i[1]).join(" "),
        },
        {
          kind: "custom",
          label: "Tab menu",
          hint: "The menu of a right click on a tab.",
          stack: true,
          render: (box) => renderMenu(box, TAB_MENU),
          keywords: "context menu right click tab " + TAB_MENU.map((i) => i[1]).join(" "),
        },
      ],
    },
    {
      id: "passwords",
      title: "Passwords",
      rows: [
        {
          kind: "toggle",
          label: "Offer to save passwords",
          hint: "Stored on this device only.",
          pref: "signon.rememberSignons",
          fallback: true,
        },
        {
          kind: "action",
          label: "Saved passwords",
          hint: "Primary password, import and export as CSV.",
          button: "Open",
          run: () => openTab("about:logins"),
          keywords: "csv primary password logins",
        },
      ],
    },
    {
      id: "downloads",
      title: "Downloads",
      rows: [
        {
          kind: "toggle",
          label: "Ask where to save each file",
          pref: "browser.download.useDownloadDir",
          invert: true,
          fallback: true,
        },
        {
          kind: "action",
          label: "Downloads folder",
          button: "Change",
          run: () => openTab("about:preferences#general"),
          keywords: "folder directory",
        },
      ],
    },
    {
      id: "extensions",
      title: "Extensions & mods",
      rows: [
        {
          kind: "action",
          label: "Extensions",
          hint: "uBlock Origin is turned on or off in Privacy & security.",
          button: "Manage",
          run: () => openTab("about:addons"),
          keywords: "addons ublock",
        },
        {
          kind: "custom",
          label: "Mods",
          hint: "CSS files that change Hune's interface or the sites you visit. Yours live in the mods folder.",
          stack: true,
          render: renderMods,
          keywords: "css userchrome usercontent theme style mods",
        },
      ],
    },
    {
      id: "shortcuts",
      title: "Shortcuts",
      rows: [
        {
          kind: "custom",
          label: "Keyboard shortcuts",
          stack: true,
          render: renderShortcuts,
          hint: "Pages that use a key themselves keep it (a link in an editor, bold).",
          keywords: "Ctrl+K Ctrl+B Ctrl+H keyboard change turn off " +
            SHORTCUTS().map(([k, a]) => `${k} ${a}`).join(" "),
        },
      ],
    },
    {
      id: "about",
      title: "About",
      rows: [
        {
          kind: "custom",
          label: "Hune",
          stack: true,
          render: renderAbout,
          keywords: "version licence license credits flukx studio",
        },
      ],
    },
  ];

  function SHORTCUTS() {
    return [
      ["Ctrl+T", "Quick search in a new tab"],
      ["Alt+click", "Glance at a link"],
      ["Ctrl+Alt+wheel", "Zoom on a spot (Escape: back to 100 %)"],
      ["Ctrl+W", "Close tab"],
      ["Ctrl+Shift+T", "Reopen closed tab"],
      ["Ctrl+Tab", "Recent tabs"],
      ["Ctrl+L", "Address bar"],
      ["Ctrl+F", "Find in page"],
      ["Ctrl+Shift+O", "Bookmarks"],
      ["Ctrl+Shift+Y", "Downloads"],
      ["Ctrl+Shift+P", "Private window"],
    ];
  }

  // --- custom rows ------------------------------------------------------------
  /**
   * uBlock Origin on or off (HuneAdblock.sys.mjs): on installs it from
   * addons.mozilla.org when missing, off disables it.
   */
  function renderUblock(box) {
    const sw = document.createElement("button");
    sw.className = "switch";
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-label", t("Block ads (uBlock Origin)"));
    const state = document.createElement("span");
    state.className = "state";
    box.append(state, sw);
    const { AddonManager } = ChromeUtils.importESModule(
      "resource://gre/modules/AddonManager.sys.mjs",
    );
    const { HuneAdblock } = ChromeUtils.importESModule(
      "resource://hune-modules/HuneAdblock.sys.mjs",
    );
    let failed = false;
    const refresh = async () => {
      const now = await HuneAdblock.state();
      sw.disabled = now === "installing";
      sw.setAttribute(
        "aria-checked",
        String(now === "on" || now === "installing"),
      );
      state.textContent = now === "installing"
        ? t("Installing…")
        : failed
        ? t("Could not install. Check the connection and try again.")
        : "";
    };
    sw.addEventListener("click", async () => {
      const on = sw.getAttribute("aria-checked") !== "true";
      failed = false;
      const done = HuneAdblock.set(on).catch(() => {
        failed = on;
      });
      await refresh();
      await done;
      refresh();
    });
    const listener = {
      onEnabled: refresh,
      onDisabled: refresh,
      onInstalled: refresh,
      onUninstalled: refresh,
    };
    AddonManager.addAddonListener(listener);
    addEventListener("unload", () => AddonManager.removeAddonListener(listener));
    refresh().catch((e) => console.error("[HuneSettings] uBlock", e));
  }

  /**
   * The language of the menus and of Hune's pages, one setting with
   * about:preferences (intl.locale.requested, empty: the system's; see
   * HuneLanguages.sys.mjs). The page reloads in it; a restart button stays
   * while some menus still show the language Hune started in.
   */
  function renderLanguage(box) {
    const languages = ChromeUtils.importESModule(
      "resource://hune-modules/HuneLanguages.sys.mjs",
    );
    const select = document.createElement("select");
    select.className = "picker";
    select.setAttribute("aria-label", t("Language"));
    const langs = [
      ["", t("Automatic")],
      ...globalThis.HuneI18n.LANGS.filter(([code]) => languages.localeOf(code)),
    ];
    for (const [code, name] of langs) {
      const option = document.createElement("option");
      option.value = code;
      option.textContent = name;
      select.append(option);
    }
    select.value = prefs.getStringPref("intl.locale.requested", "")
      ? globalThis.HuneI18n.lang
      : "";
    select.addEventListener("change", () => {
      languages.requestLanguage(select.value);
      location.reload();
    });
    box.append(select);
    if (!languages.restartNeeded()) return;
    const state = document.createElement("span");
    state.className = "state";
    state.textContent = t("Some menus switch language after a restart.");
    const restart = document.createElement("button");
    restart.className = "action";
    restart.textContent = t("Restart Hune");
    restart.addEventListener("click", () => languages.restart());
    box.prepend(state);
    box.append(restart);
  }

  /**
   * The sites whose tabs never go to sleep: floorp.tabs.autoUnload's
   * excludePatterns, which the inactivity timer skips and which mark the
   * tabs undiscardable for Firefox's low-memory unloader too.
   */
  function renderAwakeSites(box) {
    const list = document.createElement("ul");
    list.className = "awake-sites";
    list.setAttribute("aria-label", t("Sites that never sleep"));
    const form = document.createElement("form");
    form.className = "awake-add";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "field mono";
    input.placeholder = "example.com";
    input.setAttribute("aria-label", t("Site to keep awake"));
    input.spellcheck = false;
    const add = document.createElement("button");
    add.type = "submit";
    add.className = "action";
    add.textContent = t("Add");
    form.append(input, add);
    box.append(list, form);

    const patterns = () => {
      const u = readUnload();
      return Array.isArray(u.excludePatterns) ? u.excludePatterns : [];
    };
    const save = (next) => {
      const u = readUnload();
      u.excludePatterns = next;
      prefs.setStringPref(UNLOAD_PREF, JSON.stringify(u));
    };
    const draw = () => {
      list.replaceChildren();
      for (const p of patterns()) {
        const li = document.createElement("li");
        const name = document.createElement("span");
        name.className = "mono";
        name.textContent = p;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove";
        remove.textContent = "×";
        remove.title = t("Remove");
        remove.setAttribute("aria-label", `${t("Remove")} ${p}`);
        remove.addEventListener("click", () => {
          save(patterns().filter((x) => x !== p));
        });
        li.append(name, remove);
        list.append(li);
      }
      list.hidden = !list.children.length;
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      // An address pasted whole keeps its scheme and path only with a *;
      // otherwise its host is enough.
      let value = input.value.trim();
      if (!value) return;
      if (!value.includes("*")) {
        try {
          value = new URL(value.includes("://") ? value : `https://${value}`)
            .hostname.replace(/^www\./, "");
        } catch (_) {
          input.setCustomValidity(t("Not a site address"));
          input.reportValidity();
          return;
        }
      }
      input.setCustomValidity("");
      if (!patterns().includes(value)) save([...patterns(), value]);
      input.value = "";
    });
    input.addEventListener("input", () => input.setCustomValidity(""));
    const observer = { observe: draw };
    prefs.addObserver(UNLOAD_PREF, observer);
    addEventListener("unload", () => prefs.removeObserver(UNLOAD_PREF, observer));
    draw();
  }

  function renderDefaultBrowser(box) {
    const state = document.createElement("span");
    state.className = "state";
    const button = document.createElement("button");
    button.className = "action";
    button.textContent = t("Make default");
    const refresh = () => {
      try {
        const shell = chromeWindow()?.getShellService?.();
        const isDefault = shell?.isDefaultBrowser(false, false);
        state.textContent = isDefault ? t("Hune is your default browser") : "";
        button.hidden = Boolean(isDefault);
      } catch (_) { /* portable build without shell service */ }
    };
    button.addEventListener("click", () => {
      try {
        ChromeUtils.importESModule(
          "resource://hune-modules/HuneDefaultBrowser.sys.mjs",
        ).HuneDefaultBrowser.openSettings();
        state.textContent = t("Pick Hune in Windows' default apps.");
      } catch (e) {
        console.error("[HuneSettings] default browser", e);
        state.textContent = t("Use the installed version for this.");
      }
    });
    refresh();
    box.append(state, button);
  }

  async function renderEngines(box) {
    const seg = document.createElement("div");
    seg.className = "segments";
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", t("Search engine"));
    box.append(seg);
    try {
      // Firefox 161 dropped Services.search; the service is a module export.
      const search = Services.search ?? ChromeUtils.importESModule(
        "moz-src:///toolkit/components/search/SearchService.sys.mjs",
      ).SearchService;
      await search.init?.();
      const engines = await search.getVisibleEngines();
      const current = await search.getDefault();
      for (const engine of engines) {
        const b = document.createElement("button");
        b.setAttribute("role", "radio");
        b.textContent = engine.name;
        // Hune's default (policies.json), shown as recommended.
        if (engine.name === "DuckDuckGo") {
          const badge = document.createElement("span");
          badge.className = "recommended";
          badge.textContent = t("Recommended");
          b.append(" ", badge);
        }
        b.setAttribute("aria-checked", String(engine.name === current.name));
        b.addEventListener("click", async () => {
          await search.setDefault(
            engine,
            search.CHANGE_REASON?.USER ?? Ci.nsISearchService?.CHANGE_REASON_USER ?? 1,
          );
          for (const o of seg.children) {
            o.setAttribute("aria-checked", String(o === b));
          }
        });
        seg.append(b);
      }
    } catch (e) {
      console.error("[HuneSettings] engines", e);
    }
  }

  // --- mods (G12): Floorp's user CSS loader, driven through the window --
  const DISABLED_PREF = "UserCSSLoader.disabled_list";
  function modsFolder() {
    const custom = prefs.getStringPref("UserCSSLoader.FOLDER", "");
    return custom ||
      PathUtils.join(Services.dirsvc.get("ProfD", Ci.nsIFile).path, "chrome", "CSS");
  }
  function askWindow(request) {
    chromeWindow()?.dispatchEvent(
      new CustomEvent("hune-mods", { detail: JSON.stringify(request) }),
    );
  }
  function isDisabled(name) {
    const list = decodeURIComponent(prefs.getStringPref(DISABLED_PREF, ""));
    return list.split("|").includes(name);
  }

  async function renderMods(box) {
    const list = document.createElement("div");
    list.className = "mods";
    const gallery = document.createElement("div");
    gallery.className = "gallery";
    const tools = document.createElement("div");
    tools.className = "mods-tools";
    const open = document.createElement("button");
    open.className = "action";
    open.textContent = t("Open the mods folder");
    open.addEventListener("click", () => askWindow({ action: "open" }));
    tools.append(open);
    box.append(list, tools, gallery);

    async function installed() {
      const folder = modsFolder();
      if (!(await IOUtils.exists(folder))) return [];
      return (await IOUtils.getChildren(folder))
        .map((p) => PathUtils.filename(p))
        .filter((n) => /\.css$/i.test(n) && !/\.uc\.css$/i.test(n))
        .sort();
    }

    async function refresh() {
      const names = await installed();
      list.replaceChildren();
      if (!names.length) {
        const empty = document.createElement("p");
        empty.className = "hint";
        empty.textContent = t("No mod yet. Add one below or put a .css file in the mods folder.");
        list.append(empty);
      }
      for (const name of names) {
        const row = document.createElement("div");
        row.className = "mod";
        const label = document.createElement("span");
        label.className = "mono";
        label.textContent = name;
        const sw = document.createElement("button");
        sw.className = "switch";
        sw.setAttribute("role", "switch");
        sw.setAttribute("aria-label", name);
        sw.setAttribute("aria-checked", String(!isDisabled(name)));
        sw.addEventListener("click", () => {
          const on = sw.getAttribute("aria-checked") !== "true";
          sw.setAttribute("aria-checked", String(on));
          askWindow({ action: "set", name, enabled: on });
        });
        row.append(label, sw);
        list.append(row);
      }
      renderGallery(names);
    }

    async function renderGallery(names) {
      let items = [];
      try {
        items = await (await fetch("chrome://hune-mods/content/gallery.json")).json();
      } catch (e) {
        console.error("[HuneSettings] mods gallery", e);
      }
      gallery.replaceChildren();
      for (const item of items) {
        const card = document.createElement("div");
        card.className = "mod-card";
        const kind = document.createElement("span");
        kind.className = "kind";
        kind.textContent = t(item.kind);
        const name = document.createElement("strong");
        name.textContent = t(item.name);
        const about = document.createElement("span");
        about.className = "hint";
        about.textContent = t(item.about);
        const add = document.createElement("button");
        add.className = "action";
        const has = names.includes(item.file);
        add.textContent = has ? t("Added") : t("Add");
        add.disabled = has;
        add.addEventListener("click", async () => {
          const css = await (await fetch(`chrome://hune-mods/content/${item.file}`)).text();
          await IOUtils.makeDirectory(modsFolder(), { ignoreExisting: true });
          await IOUtils.writeUTF8(PathUtils.join(modsFolder(), item.file), css);
          askWindow({ action: "rebuild" });
          setTimeout(refresh, 300);
        });
        card.append(kind, name, about, add);
        gallery.append(card);
      }
    }

    await refresh();
  }

  function renderMenu(box, items) {
    const list = document.createElement("div");
    list.className = "menu-items";
    const hidden = () =>
      new Set(prefs.getStringPref(MENUS_PREF, "").split(",").map((x) => x.trim()));
    for (const [id, name] of items) {
      const item = document.createElement("label");
      item.className = "check";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = !hidden().has(id);
      box.addEventListener("change", () => {
        const now = hidden();
        if (box.checked) now.delete(id);
        else now.add(id);
        now.delete("");
        prefs.setStringPref(MENUS_PREF, [...now].join(","));
      });
      const text = document.createElement("span");
      text.textContent = t(name);
      item.append(box, text);
      list.append(item);
    }
    box.append(list);
  }

  // Hune's own shortcuts, changeable (browser-features/chrome/common/
  // hune-theme/shortcuts.ts reads the same pref and table).
  const SHORTCUTS_PREF = "hune.shortcuts";
  const OWN_SHORTCUTS = [
    ["palette", "Command palette", "key_search", "hune-key-palette"],
    ["compact", "Compact mode", "viewBookmarksSidebarKb", "hune-key-compact"],
    ["history", "History", "key_gotoHistory", "hune-key-history"],
  ];
  const isMac = Services.appinfo.OS === "Darwin";

  function readChoices() {
    try {
      const v = JSON.parse(prefs.getStringPref(SHORTCUTS_PREF, "{}"));
      return v && typeof v === "object" ? v : {};
    } catch (_) {
      return {};
    }
  }
  function writeChoice(action, choice) {
    const all = readChoices();
    if (choice === undefined) delete all[action];
    else all[action] = choice;
    prefs.setStringPref(SHORTCUTS_PREF, JSON.stringify(all));
  }
  function browserDoc() {
    return Services.wm.getMostRecentWindow("navigator:browser")?.document;
  }
  /** A <key>'s combo, or null for one with no key. */
  function comboOfKey(el) {
    const key = (el.getAttribute("key") ?? "").toUpperCase();
    const keycode = el.getAttribute("keycode") ?? "";
    if (!key && !keycode) return null;
    return key
      ? { key, modifiers: el.getAttribute("modifiers") ?? "" }
      : { keycode, modifiers: el.getAttribute("modifiers") ?? "" };
  }
  /** One spelling per combo, to compare two of them. */
  function signature(c) {
    const mods = [...new Set((c.modifiers ?? "").split(/[,\s]+/).filter(Boolean)
      .map((m) => m === "accel" ? (isMac ? "meta" : "control") : m === "os" ? "meta" : m))]
      .sort().join(",");
    return `${mods}|${c.key ? c.key.toUpperCase() : c.keycode}`;
  }
  function comboParts(c) {
    const mods = (c.modifiers ?? "").split(/[,\s]+/).filter(Boolean);
    const has = (m) => mods.includes(m);
    const parts = [];
    if (has("accel")) parts.push(isMac ? "Cmd" : "Ctrl");
    if (has("control")) parts.push("Ctrl");
    if (has("meta") || has("os")) parts.push(isMac ? "Cmd" : "Meta");
    if (has("alt")) parts.push(isMac ? "Option" : "Alt");
    if (has("shift")) parts.push("Shift");
    parts.push(c.key ? c.key.toUpperCase() : (c.keycode ?? "").replace(/^VK_/, ""));
    return parts;
  }
  /** The combo a key press asks for, or null when it cannot be one. */
  function comboOfEvent(e) {
    let key = "";
    let keycode = "";
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) keycode = `VK_${e.key}`;
    else if (/^[a-z0-9]$/i.test(e.key)) key = e.key.toUpperCase();
    else if (/^(Key[A-Z]|Digit[0-9])$/.test(e.code)) key = e.code.slice(-1);
    else return null;
    const mods = [];
    if (isMac ? e.metaKey : e.ctrlKey) mods.push("accel");
    if (isMac ? e.ctrlKey : e.metaKey) mods.push(isMac ? "control" : "meta");
    if (e.altKey) mods.push("alt");
    if (e.shiftKey) mods.push("shift");
    // A character needs Ctrl, Alt or Cmd: alone (or with Shift) it would
    // be typed in pages. Same rule as shortcuts.ts.
    if (key && !mods.some((m) => m !== "shift")) return null;
    return key ? { key, modifiers: mods.join(",") } : { keycode, modifiers: mods.join(",") };
  }
  /** What already uses a combo in the browser window, or null. */
  function conflictOf(combo, ownIds) {
    const doc = browserDoc();
    const want = signature(combo);
    for (const el of doc?.querySelectorAll("key") ?? []) {
      if (ownIds.includes(el.id) || el.getAttribute("disabled") === "true") continue;
      const c = comboOfKey(el);
      if (!c || signature(c) !== want) continue;
      const own = OWN_SHORTCUTS.find(([, , ff, id]) => el.id === ff || el.id === id);
      if (own) return t(own[1]);
      const item = doc.querySelector(`menuitem[key="${CSS.escape(el.id)}"]`);
      return item?.getAttribute("label") || el.id;
    }
    // Floorp's own shortcut keys (command palette on F2...), read the
    // same way its module does.
    try {
      const cfg = JSON.parse(prefs.getStringPref("floorp.keyboardshortcut.config", "{}"));
      if (prefs.getBoolPref("floorp.keyboardshortcut.enabled", true)) {
        for (const sc of Object.values(cfg.shortcuts ?? {})) {
          const m = sc.modifiers ?? {};
          const mods = [m.ctrl && "control", m.meta && "meta", m.alt && "alt", m.shift && "shift"]
            .filter(Boolean).join(",");
          const k = String(sc.key ?? "");
          const c = /^F\d+$/.test(k)
            ? { keycode: `VK_${k}`, modifiers: mods }
            : { key: k.replace(/^(Key|Digit)/, ""), modifiers: mods };
          if (signature(c) === want) {
            return sc.action === "floorp-toggle-command-palette" ? t("Command palette") : sc.action;
          }
        }
      }
    } catch (_) { /* no config */ }
    return null;
  }

  function renderShortcuts(box) {
    const own = document.createElement("dl");
    own.className = "keys own-keys";
    const status = document.createElement("p");
    status.className = "hint keys-status";
    status.setAttribute("role", "status");
    const kbdLine = (dd, parts) => {
      parts.forEach((k, i) => {
        if (i) dd.append("+");
        const kbd = document.createElement("kbd");
        kbd.textContent = k;
        dd.append(kbd);
      });
    };
    const refreshers = [];
    for (const [action, label, ffId, ownId] of OWN_SHORTCUTS) {
      const dt = document.createElement("dt");
      dt.textContent = t(label);
      const dd = document.createElement("dd");
      const keys = document.createElement("span");
      keys.className = "combo";
      const change = document.createElement("button");
      change.type = "button";
      change.className = "action";
      const off = document.createElement("button");
      off.type = "button";
      off.className = "action";
      off.textContent = t("Turn off");
      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "action";
      reset.textContent = t("Reset");
      dd.append(keys, change, off, reset);
      own.append(dt, dd);

      let recording = false;
      const draw = () => {
        const choice = readChoices()[action];
        keys.textContent = "";
        if (choice === "off") {
          keys.textContent = t("Off");
        } else {
          const c = choice ?? (() => {
            const el = browserDoc()?.getElementById(ffId);
            return el ? comboOfKey(el) : null;
          })();
          if (c) kbdLine(keys, comboParts(c));
        }
        change.textContent = recording ? t("Press the keys…") : t("Change");
        change.setAttribute("aria-label", `${t(recording ? "Press the keys…" : "Change")}: ${t(label)}`);
        // Hidden but in place, so the buttons line up from row to row.
        off.style.visibility = choice === "off" ? "hidden" : "";
        reset.style.visibility = choice === undefined ? "hidden" : "";
      };
      const stop = () => {
        recording = false;
        change.removeEventListener("keydown", onKey, true);
        change.removeEventListener("blur", stop);
        draw();
      };
      const onKey = (e) => {
        if (["Control", "Alt", "Shift", "Meta", "OS", "AltGraph"].includes(e.key)) return;
        if (e.key === "Tab") return stop();
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") return stop();
        const combo = comboOfEvent(e);
        if (!combo) {
          status.textContent = t("Use Ctrl, Alt or Cmd with a letter or a digit, or a function key.");
          return;
        }
        const taken = conflictOf(combo, [ffId, ownId]);
        if (taken) {
          status.textContent = t("{keys} is already used: {what}.")
            .replace("{keys}", comboParts(combo).join("+")).replace("{what}", taken);
          return;
        }
        status.textContent = "";
        // Back to Firefox's own key: no choice to keep.
        const def = browserDoc()?.getElementById(ffId);
        const same = def && comboOfKey(def) && signature(comboOfKey(def)) === signature(combo);
        writeChoice(action, same ? undefined : combo);
        stop();
      };
      change.addEventListener("click", () => {
        if (recording) return stop();
        recording = true;
        status.textContent = t("Press the new keys, or Escape to cancel.");
        change.addEventListener("keydown", onKey, true);
        change.addEventListener("blur", stop);
        draw();
      });
      off.addEventListener("click", () => {
        writeChoice(action, "off");
        status.textContent = "";
      });
      reset.addEventListener("click", () => {
        // Firefox's own key may have been taken since: say so.
        const def = browserDoc()?.getElementById(ffId);
        const c = def && comboOfKey(def);
        writeChoice(action, undefined);
        const taken = c && conflictOf(c, [ffId, ownId]);
        status.textContent = taken
          ? t("{keys} is already used: {what}.")
            .replace("{keys}", comboParts(c).join("+")).replace("{what}", taken)
          : "";
      });
      refreshers.push(draw);
      draw();
    }
    // The window applies the pref first (an observer added earlier).
    const observer = { observe: () => setTimeout(() => refreshers.forEach((f) => f()), 0) };
    prefs.addObserver(SHORTCUTS_PREF, observer);
    addEventListener("unload", () => prefs.removeObserver(SHORTCUTS_PREF, observer));

    const dl = document.createElement("dl");
    dl.className = "keys";
    for (const [keys, action] of SHORTCUTS()) {
      const dt = document.createElement("dt");
      dt.textContent = t(action);
      const dd = document.createElement("dd");
      kbdLine(dd, keys.split("+"));
      dl.append(dt, dd);
    }
    box.append(own, status, dl);
  }

  async function renderAbout(box) {
    const line = document.createElement("p");
    line.className = "about-line";
    const engine = `Gecko ${Services.appinfo.platformVersion}`;
    line.textContent = engine;
    try {
      const dir = Services.dirsvc.get("GreD", Ci.nsIFile).path;
      const text = await IOUtils.readUTF8(PathUtils.join(dir, "HUNE-BUILD.txt"));
      // Hune's build line only: the runtime's line names the projects Hune
      // is built on, which only the About dialog shows.
      line.textContent = `${text.split("\n")[0]} · ${engine}`;
    } catch (_) { /* dev build: no build file */ }
    const credits = document.createElement("p");
    credits.className = "hint";
    credits.append(
      t(
        "Hune by Flukx Studio. Free software under the Mozilla Public License 2.0. ",
      ),
    );
    const lic = document.createElement("a");
    lic.href = "about:license";
    lic.textContent = t("Licences");
    credits.append(lic, ".");
    box.append(line, credits);
  }

  // --- rendering --------------------------------------------------------------
  const sectionsBox = document.getElementById("sections");
  const toc = document.getElementById("toc");
  const refreshers = [];

  function valueOf(row) {
    if (row.get) return row.get();
    const v = read[row.type ?? "bool"](row.pref, row.fallback);
    return row.invert ? !v : v;
  }

  function setValue(row, v) {
    if (row.set) return row.set(v);
    write[row.type ?? "bool"](row.pref, row.invert ? !v : v);
  }

  function buildRow(row) {
    const el = document.createElement("div");
    el.className = "row" + (row.stack ? " stack" : "");
    const text = document.createElement("div");
    text.className = "text";
    const label = document.createElement("div");
    label.className = "label";
    label.textContent = t(row.label);
    text.append(label);
    if (row.hint) {
      const hint = document.createElement("div");
      hint.className = "hint";
      hint.textContent = t(row.hint);
      text.append(hint);
    }
    el.append(text);
    const id = "s-" + Math.random().toString(36).slice(2, 8);
    label.id = id;

    if (row.kind === "toggle") {
      const sw = document.createElement("button");
      sw.className = "switch";
      sw.setAttribute("role", "switch");
      sw.setAttribute("aria-labelledby", id);
      const refresh = () => sw.setAttribute("aria-checked", String(valueOf(row)));
      sw.addEventListener("click", () => {
        setValue(row, !valueOf(row));
        refresh();
      });
      refresh();
      refreshers.push([row.watch ?? [row.pref], refresh]);
      el.append(sw);
    } else if (row.kind === "choice") {
      const seg = document.createElement("div");
      seg.className = "segments";
      seg.setAttribute("role", "radiogroup");
      seg.setAttribute("aria-labelledby", id);
      for (const [value, name] of row.options) {
        const b = document.createElement("button");
        b.setAttribute("role", "radio");
        b.dataset.value = String(value);
        b.textContent = t(name);
        b.addEventListener("click", () => {
          setValue(row, value);
          refresh();
          row.after?.();
        });
        seg.append(b);
      }
      const refresh = () => {
        const current = String(valueOf(row));
        for (const b of seg.children) {
          b.setAttribute("aria-checked", String(b.dataset.value === current));
        }
      };
      refresh();
      refreshers.push([row.watch ?? [row.pref], refresh]);
      el.append(seg);
    } else if (row.kind === "action") {
      const b = document.createElement("button");
      b.className = "action";
      b.textContent = t(row.button);
      b.addEventListener("click", row.run);
      el.append(b);
    } else if (row.kind === "custom") {
      row.render(el);
    }
    el.dataset.search = [
      row.label,
      t(row.label),
      row.hint,
      row.hint && t(row.hint),
      row.keywords,
      row.pref,
    ]
      .filter(Boolean).join(" ").toLowerCase();
    return el;
  }

  for (const s of SECTIONS) {
    const section = document.createElement("section");
    section.id = s.id;
    const h2 = document.createElement("h2");
    h2.textContent = t(s.title);
    const group = document.createElement("div");
    group.className = "group";
    for (const row of s.rows) group.append(buildRow(row));
    section.append(h2, group);
    section.dataset.search = `${s.title} ${t(s.title)}`.toLowerCase();
    sectionsBox.append(section);

    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = "#" + s.id;
    a.textContent = t(s.title);
    li.append(a);
    toc.append(li);
  }

  // Keep the page in step with prefs changed elsewhere (toolbar switch,
  // shortcuts, about:preferences).
  const watched = new Map();
  for (const [names, refresh] of refreshers) {
    for (const n of names) {
      if (!watched.has(n)) watched.set(n, []);
      watched.get(n).push(refresh);
    }
  }
  const observer = {
    observe(_s, _t, name) {
      for (const r of watched.get(name) ?? []) r();
      if (name === "hune.theme.mode") applyTheme();
    },
  };
  for (const n of [...watched.keys(), "hune.theme.mode"]) {
    prefs.addObserver(n, observer);
  }
  addEventListener("unload", () => {
    for (const n of [...watched.keys(), "hune.theme.mode"]) {
      prefs.removeObserver(n, observer);
    }
  });

  // --- search -----------------------------------------------------------------
  const filter = document.getElementById("filter");
  const nothing = document.getElementById("nothing");
  filter.addEventListener("input", () => {
    const q = filter.value.trim().toLowerCase();
    let any = false;
    for (const section of sectionsBox.children) {
      const titleHit = section.dataset.search.includes(q);
      let shown = 0;
      for (const row of section.querySelectorAll(".row")) {
        const hit = !q || titleHit || row.dataset.search.includes(q);
        row.hidden = !hit;
        if (hit) shown++;
      }
      section.hidden = shown === 0;
      toc.querySelector(`a[href="#${section.id}"]`).parentElement.hidden =
        section.hidden;
      any ||= shown > 0;
    }
    nothing.hidden = any;
  });

  // Links to about: pages open in a tab of their own.
  for (const a of document.querySelectorAll('a[href^="about:"]')) {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      openTab(a.getAttribute("href"));
    });
  }

  // --- table of contents follows the scroll -----------------------------------
  const links = new Map(
    [...toc.querySelectorAll("a")].map((a) => [a.hash.slice(1), a]),
  );
  // The current section is the last one whose top has passed a line at a
  // quarter of the window; at the very bottom, the last one shown.
  const mark = (id) => {
    for (const [key, a] of links) {
      if (key === id) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  };
  let pending = false;
  const follow = () => {
    pending = false;
    const shown = [...sectionsBox.children].filter((s) => !s.hidden);
    if (!shown.length) return;
    const line = innerHeight * 0.25;
    let current = shown[0];
    for (const s of shown) {
      if (s.getBoundingClientRect().top <= line) current = s;
    }
    const end = document.scrollingElement;
    if (end && end.scrollTop + innerHeight >= end.scrollHeight - 2) {
      const below = shown.filter((s) => s.getBoundingClientRect().top < innerHeight);
      if (below.length && below.at(-1).getBoundingClientRect().top > line) {
        current = below.at(-1);
      }
    }
    mark(current.id);
  };
  const onScroll = () => {
    if (!pending) {
      pending = true;
      requestAnimationFrame(follow);
    }
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  follow();

  if (location.hash) {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
})();
