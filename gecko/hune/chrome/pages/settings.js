// SPDX-License-Identifier: MPL-2.0
//
// Hune settings (G9), registered as about:settings by NoranekoStartup.sys.mts.
// A short page over Firefox's prefs: each row below names the pref it
// writes, so this file is also the list of what Hune exposes. Everything
// else stays in about:preferences ("All settings") and about:config
// (hune://config). Runs with the system principal.

"use strict";

(() => {
  // about:preferences is Hune's settings (hune-pages/url.ts): the backup of
  // tabs and spaces is reached through an actor that matches about:settings
  // and about:hub only, so the page moves there, to the matching section.
  if (!/^about:(settings|hub)([?#]|$)/.test(location.href)) {
    const wanted = ChromeUtils.importESModule(
      "resource://hune-modules/HuneSettingsCore.mjs",
    ).sectionFor(location.hash);
    location.replace("about:settings" + (wanted ? "#" + wanted : ""));
    return;
  }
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

  const core = ChromeUtils.importESModule(
    "resource://hune-modules/HuneSettingsCore.mjs",
  );
  const IS_WINDOWS = Services.appinfo.OS === "WINNT";

  // Floorp's inactivity unloading is one JSON pref.
  const UNLOAD_PREF = core.UNLOAD_PREF;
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

  // Sections of the nav, each its own page at hune://settings/<id>
  // (about:settings#<id>). Rows: kind toggle | choice (segmented) | select |
  // range | action | custom. "invert" shows the opposite of a bool pref.
  // "get"/"set" replace plain pref access when one row writes several
  // prefs; "watch" lists the prefs that redraw it. "enabled" greys a row
  // out (with "watch" for the prefs it reads). "sub" indents a row under
  // the one above. "stack" puts a custom row's content under its text.
  const ICONS = {
    sliders:
      '<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>',
    palette:
      '<path d="M8 2a6 6 0 1 0 0 12c.9 0 1.3-.6 1.3-1.2 0-.8-.6-1-.6-1.8 0-.6.5-1 1.1-1H11a3 3 0 0 0 3-3C14 4.3 11.3 2 8 2z"/><path d="M5 7.5h.01M7 4.8h.01M10.2 5.2h.01"/>',
    layers: '<path d="M8 2.5l6 3-6 3-6-3z"/><path d="M2 8.5l6 3 6-3"/>',
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
    shield: '<path d="M8 2l5 2v3.6c0 3-2.1 5.3-5 6.4-2.9-1.1-5-3.4-5-6.4V4z"/>',
    key: '<circle cx="5.5" cy="10.5" r="3"/><path d="M7.6 8.4l5.9-5.9M11 5l2 2"/>',
    download: '<path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10"/>',
    keyboard:
      '<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 7h.01M6.5 7h.01M9 7h.01M11.5 7h.01M5 9.5h6"/>',
    code: '<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5"/>',
    info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.5v3.5M8 5h.01"/>',
    chevd: '<path d="M3.5 6L8 10.5 12.5 6"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  };

  const SPACES_STORE_PREF = "hune.workspaces.v4.store";
  const onTop = () =>
    prefs.getStringPref("hune.urlbar.position", "top") !== "side";
  const sideTop = () =>
    prefs.getStringPref("hune.urlbar.position", "top") === "side";
  const URLBAR_POSITION = "hune.urlbar.position";

  const SECTIONS = [
    {
      id: "general",
      title: "General",
      icon: "sliders",
      lead: "Startup, language and updates.",
      groups: [
        {
          title: "Startup",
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
              hint: "Hune is not your default browser yet. The button opens Windows' Default apps.",
              render: renderDefaultBrowser,
              keywords: "default browser windows",
            },
          ],
        },
        {
          title: "Language",
          rows: [
            {
              kind: "custom",
              label: "Language",
              hint: "Hune's pages and the browser's menus.",
              render: renderLanguage,
              keywords:
                "langue idioma sprache lingua língua язык 语言 言語 언어 भाषा لغة french français english",
            },
            {
              kind: "custom",
              label: "Preferred languages of websites",
              render: renderWebsiteLanguages,
              watch: ["intl.accept_languages"],
              keywords: "accept languages websites content translate",
            },
          ],
        },
        {
          title: "Your data",
          rows: [
            {
              kind: "custom",
              label: "Import from another browser",
              hint: "Bookmarks, history, cookies, tabs and passwords. Read on this computer, written into Hune. Nothing leaves your device.",
              render: renderImport,
              keywords:
                "import migrate firefox chrome edge brave opera vivaldi safari librewolf zen bookmarks history passwords cookies tabs csv",
            },
            {
              kind: "action",
              label: "Welcome tour",
              hint: "Theme, language, import, search engine and spaces, again.",
              button: "Open",
              run: () => openTab("about:welcome"),
              keywords: "onboarding first launch",
            },
            {
              kind: "action",
              label: "Profile folder",
              hint: "Where Hune keeps your bookmarks, history and settings on this computer.",
              button: "Open",
              run: openProfileFolder,
              keywords: "profile directory files data explorer",
            },
          ],
        },
        {
          title: "Updates",
          rows: [
            {
              kind: "custom",
              label: "Updates",
              render: renderUpdates,
              keywords: "update version upgrade release check",
            },
            {
              kind: "toggle",
              label: "Check for updates automatically",
              hint: "Updates are signed. Hune downloads one in the background and installs it when you restart.",
              pref: "hune.update.enabled",
              fallback: true,
            },
          ],
        },
      ],
    },
    {
      id: "appearance",
      title: "Appearance",
      icon: "palette",
      lead: "Theme, layout, animations and text.",
      groups: [
        {
          title: "Theme",
          rows: [
            {
              kind: "choice",
              label: "Light",
              pref: "hune.theme.mode",
              type: "string",
              fallback: "system",
              options: [["system", "Like Windows"], ["day", "Day"], ["night", "Night"]],
              keywords: "dark light night day theme",
            },
          ],
        },
        {
          title: "Layout",
          rows: [
            {
              kind: "choice",
              label: "Sidebar",
              type: "custom",
              options: [["left", "On the left"], ["right", "On the right"]],
              get: () =>
                prefs.getBoolPref("sidebar.position_start", true) ? "left" : "right",
              set: (v) => prefs.setBoolPref("sidebar.position_start", v === "left"),
              watch: ["sidebar.position_start"],
              keywords: "sidebar left right side tabs position",
            },
            {
              kind: "choice",
              label: "Address bar",
              hint: "In the top bar, or at the head of the sidebar.",
              pref: URLBAR_POSITION,
              type: "string",
              fallback: "top",
              options: [["top", "On top"], ["side", "On the side"]],
              keywords: "urlbar position sidebar top",
            },
            {
              kind: "choice",
              sub: true,
              label: "Alignment",
              hint: "Where the address bar starts when it is on top.",
              pref: "hune.urlbar.align",
              type: "string",
              fallback: "left",
              options: [["left", "Left"], ["center", "Centre"], ["right", "Right"]],
              enabled: onTop,
              watch: [URLBAR_POSITION, "hune.urlbar.align"],
              keywords: "urlbar align centre center",
            },
            {
              kind: "range",
              sub: true,
              label: "Width",
              hint: "Up to {n} px",
              pref: "hune.urlbar.maxWidth",
              type: "int",
              fallback: 1120,
              min: 480,
              max: 1120,
              step: 40,
              enabled: onTop,
              watch: [URLBAR_POSITION, "hune.urlbar.maxWidth"],
              keywords: "urlbar width size",
            },
            {
              kind: "choice",
              sub: true,
              label: "Top bar",
              hint: "When the address is on the side: reduced to 32 px, or hidden to leave the room to the page.",
              pref: "hune.topbar.mode",
              type: "string",
              fallback: "normal",
              options: [["normal", "Normal"], ["reduced", "Reduced"], ["hidden", "Hidden"]],
              enabled: sideTop,
              watch: [URLBAR_POSITION, "hune.topbar.mode"],
              keywords: "topbar toolbar hide reduce",
            },
            {
              kind: "select",
              label: "Compact mode",
              hint: "Also in the menu of a right click on the sidebar. Ctrl+Shift+B.",
              type: "custom",
              options: [
                ["off", "Off"],
                ["left", "Hide the sidebar"],
                ["top", "Hide the top bar"],
                ["full", "Hide both"],
              ],
              get: () => core.readCompact(prefs),
              set: (v) => core.setCompact(prefs, v),
              watch: ["hune.compact.enabled", "hune.compact.mode"],
              keywords: "compact zen focus full screen hide",
            },
          ],
        },
        {
          title: "Space themes",
          rows: [
            {
              kind: "action",
              label: "Colour, gradient, frost and glow",
              hint: "Set for each space, from the sidebar or here.",
              button: "Customise…",
              run: () => askSpaceTheme({ action: "open" }),
              keywords: "space theme colour color gradient frost glow icon",
            },
          ],
        },
        {
          title: "Animations",
          rows: [
            {
              kind: "choice",
              label: "Animation length",
              hint: "Sidebar, compact mode, change of space. One thing moves at a time.",
              pref: "hune.ui.animationMs",
              type: "int",
              fallback: 240,
              options: [[0, "None"], [160, "Fast"], [240, "Normal"], [320, "Soft"]],
              keywords: "animation motion duration speed reduce",
            },
          ],
        },
        {
          title: "New tab",
          rows: [
            {
              kind: "custom",
              stack: true,
              label: "Background",
              hint: "Shown on the new tab page only.",
              render: (box) => globalThis.HuneWallpaperSettings?.mount(box),
              keywords:
                "wallpaper background colour color gradient photo photos image desert dunes new tab",
            },
          ],
        },
        {
          title: "Text",
          rows: [
            {
              kind: "select",
              label: "Text size on pages",
              pref: "font.size.variable.x-western",
              type: "int",
              fallback: 16,
              options: [
                [13, "Small (13 px)"],
                [16, "Medium (16 px)"],
                [19, "Large (19 px)"],
                [22, "Very large (22 px)"],
              ],
              keywords: "font size text zoom",
            },
            {
              kind: "custom",
              label: "Default zoom",
              render: renderDefaultZoom,
              keywords: "zoom scale percent",
            },
          ],
        },
      ],
    },
    {
      id: "tabs",
      title: "Tabs & spaces",
      icon: "layers",
      lead: "Sleep, sound and spaces.",
      groups: [
        {
          title: "Sleep",
          rows: [
            {
              kind: "toggle",
              label: "Put inactive tabs to sleep",
              hint: "They keep their place, their scroll position and your forms, and give their memory back.",
              get: () => core.readSleepEnabled(prefs),
              set: (on) => core.setSleepEnabled(prefs, on),
              watch: [UNLOAD_PREF],
              keywords: "unload memory discard sleep",
            },
            {
              kind: "select",
              sub: true,
              label: "After",
              type: "custom",
              options: [["15", "15 minutes"], ["30", "30 minutes"], ["60", "1 hour"]],
              get: () => String(core.readSleepMinutes(prefs)),
              set: (v) => core.setSleepMinutes(prefs, Number(v)),
              enabled: () => core.readSleepEnabled(prefs),
              watch: [UNLOAD_PREF],
              keywords: "unload minutes inactive",
            },
            {
              kind: "custom",
              sub: true,
              stack: true,
              label: "Sites that never sleep",
              hint: "A site and its subdomains (example.com) or an address with * (https://mail.example.com/*). Also kept awake when memory runs low.",
              render: renderAwakeSites,
              keywords: "exclude exception never sleep awake keep unload whitelist",
            },
            {
              kind: "custom",
              sub: true,
              label: "Sleep when memory passes",
              hint: "Tabs also go to sleep, oldest first, once Hune uses more than this much memory in all.",
              render: renderMemoryThreshold,
              enabled: () => core.readSleepEnabled(prefs),
              watch: [UNLOAD_PREF],
              keywords: "unload memory threshold ram gb limit",
            },
            {
              kind: "toggle",
              label: "Free memory when idle",
              hint: "While you are away, Hune gives back memory it no longer needs.",
              get: () => core.readIdleReclaim(prefs),
              set: (on) => core.setIdleReclaim(prefs, on),
              watch: [core.IDLE_RECLAIM_PREF],
              keywords: "idle reclaim memory ram garbage collection",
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
          ],
        },
        {
          title: "Video and sound",
          rows: [
            {
              kind: "toggle",
              label: "Pause videos when you leave a space",
              hint: "Music keeps playing. Turn off to let everything play.",
              pref: "hune.media.pauseVideosOnSpaceSwitch",
              fallback: true,
              keywords: "media video music sound pause space switch background",
            },
            {
              kind: "toggle",
              label: "Floating player when you change tab",
              hint: "A playing video continues in a small window above the pages. Off: changing tab leaves the video alone.",
              pref: "media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled",
              fallback: false,
              keywords: "picture-in-picture pip floating player video tab switch",
            },
          ],
        },
        {
          title: "Tabs",
          rows: [
            {
              kind: "toggle",
              label: "Ctrl+Tab goes to the last used tab first",
              hint: "With previews, like Alt+Tab in Windows.",
              pref: "browser.ctrlTab.sortByRecentlyUsed",
              fallback: true,
              keywords: "ctrl tab recent order previews",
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
              kind: "select",
              label: "Links that ask for a new window",
              hint: "Open them in a new tab, in this tab, or in a window of their own.",
              pref: "browser.link.open_newwindow",
              type: "int",
              fallback: 3,
              options: [[3, "New tab"], [1, "This tab"], [2, "New window"]],
              keywords: "target blank popup window.open link",
            },
            {
              kind: "toggle",
              label: "Warn before closing several tabs",
              pref: "browser.tabs.warnOnClose",
              fallback: false,
              keywords: "close confirm",
            },
            ...(IS_WINDOWS
              ? [{
                kind: "toggle",
                label: "Tab previews in the taskbar",
                hint: "Hover Hune's icon in the Windows taskbar to see each tab.",
                pref: "browser.taskbar.previews.enable",
                fallback: false,
                keywords: "windows thumbnails",
              }]
              : []),
            {
              kind: "toggle",
              label: "Quit when the last tab of a space closes",
              hint: "Off: closing the last tab of a space opens a new one.",
              get: () => core.readExitOnLastTab(prefs),
              set: (on) => core.setExitOnLastTab(prefs, on),
              watch: [core.SPACES_CONFIG_PREF],
              keywords: "exit close window workspace",
            },
          ],
        },
        {
          title: "Spaces",
          rows: [
            {
              kind: "custom",
              stack: true,
              label: "Your spaces",
              hint: "An icon for each space, and its colour and look.",
              render: renderSpaces,
              watch: [SPACES_STORE_PREF],
              keywords: "spaces icon theme colour workspaces",
            },
            {
              kind: "toggle",
              label: "Show the spaces' icons at the bottom of the sidebar",
              hint: "Instead of the colour dots.",
              pref: "hune.spaces.showIcons",
              fallback: false,
              keywords: "space bar icons dots",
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
              kind: "custom",
              label: "Reset spaces",
              hint: "Puts the spaces back as on a first start. Your tabs stay open.",
              render: renderResetSpaces,
              keywords: "workspaces initialise initialize default repair",
            },
            {
              kind: "custom",
              stack: true,
              label: "Backup of tabs and spaces",
              hint: "A copy of your open tabs and spaces, kept on this computer, to come back to if something goes wrong.",
              render: renderBackup,
              keywords: "backup restore save session tabs spaces recover undo",
            },
          ],
        },
      ],
    },
    {
      id: "search",
      title: "Search",
      icon: "search",
      lead: "The engine, and what the address bar looks in.",
      groups: [
        { title: "Default search engine", build: renderEngines },
        {
          title: "Address bar",
          rows: [
            {
              kind: "toggle",
              label: "Search suggestions while you type",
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
              kind: "toggle",
              label: "Also look in open tabs, history and bookmarks",
              get: () => core.URLBAR_SOURCES.every((p) => prefs.getBoolPref(p, true)),
              set: (on) => {
                for (const p of core.URLBAR_SOURCES) prefs.setBoolPref(p, on);
              },
              watch: core.URLBAR_SOURCES,
              keywords: "urlbar suggestions history bookmarks tabs sources",
              reset: core.URLBAR_SOURCES,
            },
            {
              kind: "custom",
              stack: true,
              label: "Search shortcuts",
              hint: "Type a keyword before your search to use another engine.",
              render: renderAliases,
              keywords: "keyword alias @ddg shortcut engine",
            },
          ],
        },
        {
          title: "Command palette",
          rows: [
            {
              kind: "toggle",
              label: "Command palette",
              hint: "Jump to a tab, a page of your history, a bookmark or a command from the keyboard. Its key is in Shortcuts.",
              pref: "hune.commandPalette.enabled",
              fallback: true,
              keywords: "command palette quick switcher F2 jump",
            },
            {
              kind: "toggle",
              sub: true,
              label: "Palette finds open tabs",
              pref: "hune.commandPalette.showTabs",
              fallback: true,
              keywords: "command palette tabs",
            },
            {
              kind: "toggle",
              sub: true,
              label: "Palette finds history",
              pref: "hune.commandPalette.showHistory",
              fallback: true,
              keywords: "command palette history",
            },
            {
              kind: "toggle",
              sub: true,
              label: "Palette finds bookmarks",
              pref: "hune.commandPalette.showBookmarks",
              fallback: true,
              keywords: "command palette bookmarks favourites",
            },
          ],
        },
      ],
    },
    {
      id: "privacy",
      title: "Privacy & security",
      icon: "shield",
      lead: "What Hune blocks, and what it keeps on this computer.",
      groups: [
        {
          title: "Blocking",
          rows: [
            {
              kind: "choice",
              label: "Tracking protection",
              pref: "browser.contentblocking.category",
              type: "string",
              fallback: "strict",
              options: [["standard", "Standard"], ["strict", "Strict"]],
              hint: "Strict blocks trackers, fingerprinting and cross-site cookies. If a site breaks, turn it off for that site from the address bar.",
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
          ],
        },
        {
          title: "History and data",
          rows: [
            {
              kind: "select",
              label: "History",
              type: "custom",
              options: [["keep", "Keep history"], ["never", "Never keep history"]],
              get: () => prefs.getBoolPref("places.history.enabled", true) ? "keep" : "never",
              set: (v) => prefs.setBoolPref("places.history.enabled", v === "keep"),
              watch: ["places.history.enabled"],
              reset: ["places.history.enabled"],
              keywords: "history remember private",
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
              reset: SHUTDOWN_PREFS,
              keywords: "cookies exit shutdown",
            },
            {
              kind: "custom",
              label: "Cookies and site data",
              hint: "Signs you out of sites and empties what they stored on this computer.",
              render: renderClearSiteData,
              keywords: "cookies site data storage clear delete",
            },
          ],
        },
        {
          title: "Connection",
          rows: [
            {
              kind: "toggle",
              label: "HTTPS only",
              hint: "Hune asks before opening a page without encryption.",
              pref: "dom.security.https_only_mode",
              fallback: true,
            },
            {
              kind: "select",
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
              reset: ["network.trr.mode", "network.trr.uri"],
              keywords: "doh dns over https",
            },
          ],
        },
        {
          title: "Site permissions",
          rows: [
            ...[
              ["Location", "permissions.default.geo", "location geo gps"],
              ["Camera", "permissions.default.camera", "camera webcam"],
              ["Microphone", "permissions.default.microphone", "microphone mic audio"],
              [
                "Notifications",
                "permissions.default.desktop-notification",
                "notifications push alerts",
              ],
            ].map(([label, pref, keywords]) => ({
              kind: "select",
              label,
              hint: label === "Location" ? "What a site gets when it asks. Ask: you choose each time." : "",
              pref,
              type: "int",
              fallback: 0,
              options: [[0, "Ask each site"], [2, "Block"]],
              keywords,
            })),
            {
              kind: "select",
              label: "Autoplay",
              type: "int",
              pref: "media.autoplay.default",
              fallback: 1,
              options: [[0, "Allow"], [1, "Block sound"], [5, "Block sound and video"]],
              keywords: "autoplay video sound media",
            },
            {
              kind: "toggle",
              label: "Block pop-up windows",
              pref: "dom.disable_open_during_load",
              fallback: true,
              keywords: "popup pop-up windows",
            },
          ],
        },
        {
          title: "Other",
          rows: [
            {
              kind: "toggle",
              label: "Play DRM-protected content",
              hint: "For some video and music services. Off by default; the module is downloaded only if you turn it on.",
              pref: "media.eme.enabled",
              fallback: false,
              keywords: "drm widevine netflix streaming eme",
            },
            {
              kind: "action",
              label: "Certificates",
              button: "Show",
              run: () => openDialog("chrome://pippki/content/certManager.xhtml"),
              keywords: "certificates authorities ssl tls",
            },
            {
              kind: "custom",
              label: "Data collection",
              hint: "Hune sends no usage data. There is nothing to turn off.",
              render: (box) => {
                const tag = document.createElement("span");
                tag.className = "tag ok";
                tag.textContent = t("None");
                box.append(tag);
              },
              keywords: "telemetry data collection privacy",
            },
          ],
        },
      ],
    },
    {
      id: "passwords",
      title: "Passwords",
      icon: "key",
      lead: "Stored on this computer. Hune has no sync.",
      groups: [
        {
          title: "Passwords",
          rows: [
            {
              kind: "toggle",
              label: "Offer to save passwords",
              pref: "signon.rememberSignons",
              fallback: true,
            },
            {
              kind: "toggle",
              label: "Fill in automatically",
              pref: "signon.autofillForms",
              fallback: true,
              keywords: "autofill fill logins",
            },
            {
              kind: "custom",
              label: "Primary password",
              hint: "Asks for a password before showing or filling the others.",
              render: renderPrimaryPassword,
              keywords: "master primary password lock",
            },
            {
              kind: "custom",
              label: "Saved passwords",
              render: renderSavedPasswords,
              keywords: "csv logins list import export",
            },
          ],
        },
        {
          title: "Autofill",
          rows: [
            {
              kind: "toggle",
              label: "Addresses",
              pref: "extensions.formautofill.addresses.enabled",
              fallback: true,
              keywords: "autofill address",
            },
            {
              kind: "toggle",
              label: "Payment cards",
              pref: "extensions.formautofill.creditCards.enabled",
              fallback: false,
              keywords: "autofill card credit payment",
            },
          ],
        },
      ],
    },
    {
      id: "downloads",
      title: "Downloads & files",
      icon: "download",
      lead: "Where files go and how they open.",
      groups: [
        {
          title: "Downloads",
          rows: [
            {
              kind: "custom",
              label: "Folder",
              render: renderDownloadFolder,
              keywords: "folder directory downloads path",
            },
            {
              kind: "toggle",
              label: "Always ask where to save",
              pref: "browser.download.useDownloadDir",
              invert: true,
              fallback: true,
            },
          ],
        },
        {
          title: "File types",
          rows: [
            {
              kind: "select",
              label: "PDF documents",
              type: "custom",
              options: [["open", "Open in Hune"], ["other", "Open with another app"]],
              get: () => prefs.getBoolPref("pdfjs.disabled", false) ? "other" : "open",
              set: (v) => prefs.setBoolPref("pdfjs.disabled", v === "other"),
              watch: ["pdfjs.disabled"],
              reset: ["pdfjs.disabled"],
              keywords: "pdf viewer open",
            },
            {
              kind: "toggle",
              label: "Ask what to do with new file types",
              pref: "browser.download.always_ask_before_handling_new_types",
              fallback: false,
              keywords: "file types handler open save",
            },
          ],
        },
      ],
    },
    {
      id: "shortcuts",
      title: "Keyboard shortcuts",
      icon: "keyboard",
      lead: "Click a shortcut to change it.",
      groups: [
        {
          title: "Shortcuts you can change",
          rows: [
            {
              kind: "custom",
              stack: true,
              label: "Hune's shortcuts",
              hint: "Pages that use a key themselves keep it (a link in an editor, bold).",
              render: renderShortcuts,
              keywords: "Ctrl+K Ctrl+B Ctrl+H keyboard change turn off " +
                SHORTCUTS().map(([k, a]) => `${k} ${a}`).join(" "),
            },
          ],
        },
      ],
    },
    {
      id: "advanced",
      title: "Advanced",
      icon: "code",
      lead: "To go further.",
      groups: [
        {
          title: "Browsing",
          rows: [
            {
              kind: "toggle",
              label: "Smooth scrolling",
              pref: "general.smoothScroll",
              fallback: true,
            },
            {
              kind: "toggle",
              label: "Autoscroll (middle click)",
              pref: "general.autoScroll",
              fallback: true,
              keywords: "autoscroll wheel click",
            },
            {
              kind: "toggle",
              label: "Search as you type",
              hint: "Typing text on a page looks for it.",
              pref: "accessibility.typeaheadfind",
              fallback: false,
              keywords: "find typeahead",
            },
            {
              kind: "toggle",
              label: "Caret browsing",
              hint: "Moves a cursor through pages with the arrow keys. F7 does the same for the moment.",
              pref: "accessibility.browsewithcaret",
              fallback: false,
              keywords: "caret cursor keyboard",
            },
          ],
        },
        {
          title: "System",
          rows: [
            {
              kind: "toggle",
              label: "Hardware acceleration",
              hint: "Uses the graphics card to draw pages. Applies after a restart.",
              get: () => !prefs.getBoolPref("layers.acceleration.disabled", false),
              set: (on) => {
                prefs.setBoolPref("layers.acceleration.disabled", !on);
                prefs.setBoolPref("gfx.direct2d.disabled", !on);
              },
              watch: ["layers.acceleration.disabled"],
              reset: ["layers.acceleration.disabled", "gfx.direct2d.disabled"],
              keywords: "gpu graphics hardware acceleration",
            },
            {
              kind: "custom",
              stack: true,
              label: "Proxy",
              render: renderProxy,
              keywords: "proxy network connection",
            },
          ],
        },
        {
          title: "Menus",
          rows: [
            {
              kind: "custom",
              label: "Page menu",
              hint: "The menu of a right click on a page, a link or an image.",
              render: (box, el) =>
                collapsible(el, box, (panel) => renderMenu(panel, PAGE_MENU)),
              keywords: "context menu right click " + PAGE_MENU.map((i) => i[1]).join(" "),
              reset: [MENUS_PREF],
            },
            {
              kind: "custom",
              label: "Tab menu",
              hint: "The menu of a right click on a tab.",
              render: (box, el) =>
                collapsible(el, box, (panel) => renderMenu(panel, TAB_MENU)),
              keywords: "context menu right click tab " + TAB_MENU.map((i) => i[1]).join(" "),
            },
          ],
        },
        {
          title: "Expert",
          rows: [
            {
              kind: "action",
              label: "hune://config",
              mono: true,
              hint: "Every internal setting. Use with care.",
              button: "Open",
              run: () => openTab("about:config"),
              keywords: "about:config configuration advanced preferences",
            },
            {
              kind: "custom",
              label: "Reset Hune's settings",
              hint: "Puts the settings of this page back to their defaults. Bookmarks, history and passwords stay.",
              render: renderResetSettings,
              keywords: "reset default restore",
            },
          ],
        },
      ],
    },
    {
      id: "about",
      title: "About Hune",
      icon: "info",
      lead: "",
      groups: [
        {
          title: "",
          rows: [
            { kind: "custom", stack: true, label: "Hune", render: renderAbout, bare: true,
              keywords: "version licence license credits flukx studio about" },
            {
              kind: "action",
              label: "Free software",
              hint: "Mozilla Public License 2.0",
              button: "Source code",
              run: () => openTab("https://github.com/TomaTV/hune"),
              keywords: "open source license mpl github",
            },
            {
              kind: "action",
              label: "Credits",
              hint: "Hune is built on Floorp and on Gecko, Firefox's engine, by Mozilla. Not affiliated with them.",
              button: "Licences",
              run: () => openTab("about:license"),
              keywords: "credits floorp firefox mozilla gecko licences",
            },
          ],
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
      ["Ctrl+Alt+Right", "Next space"],
      ["Ctrl+Alt+Left", "Previous space"],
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
    sw.className = "toggle";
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
   * The sites whose tabs never go to sleep: hune.tabs.autoUnload's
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
    add.className = "btn sm";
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

  function openProfileFolder() {
    const dir = Services.dirsvc.get("ProfD", Ci.nsIFile);
    try {
      dir.launch();
    } catch (_) {
      dir.reveal();
    }
  }

  /** The memory that puts tabs to sleep, in GB (the pref is in MB). */
  function renderMemoryThreshold(box) {
    const input = document.createElement("input");
    input.type = "number";
    input.className = "field number";
    input.min = String(core.MEMORY_MB.min / 1024);
    input.max = String(core.MEMORY_MB.max / 1024);
    input.step = "0.5";
    input.setAttribute("aria-label", t("Sleep when memory passes"));
    const unit = document.createElement("span");
    unit.className = "state";
    unit.textContent = t("GB");
    const draw = () => {
      input.value = String(+(core.readMemoryThresholdMB(prefs) / 1024).toFixed(2));
    };
    input.addEventListener("change", () => {
      core.setMemoryThresholdMB(prefs, Number(input.value) * 1024);
      draw();
    });
    const observer = { observe: draw };
    prefs.addObserver(UNLOAD_PREF, observer);
    addEventListener("unload", () => prefs.removeObserver(UNLOAD_PREF, observer));
    draw();
    box.append(input, unit);
  }

  /** Resets the spaces (the workspaces feature listens for the topic). */
  function renderResetSpaces(box) {
    const state = document.createElement("span");
    state.className = "state";
    state.setAttribute("role", "status");
    const button = document.createElement("button");
    button.className = "btn sm";
    button.textContent = t("Reset");
    let armed = null;
    const disarm = () => {
      clearTimeout(armed);
      armed = null;
      button.textContent = t("Reset");
    };
    button.addEventListener("click", () => {
      if (!armed) {
        button.textContent = t("Click again to confirm");
        armed = setTimeout(disarm, 5000);
        return;
      }
      disarm();
      Services.obs.notifyObservers(null, "floorp.workspaces.initialize", "hune-settings");
      state.textContent = t("Spaces reset.");
    });
    box.append(state, button);
  }

  /**
   * Backup of tabs and spaces: automatic on or off, a copy now, the list
   * with restore and delete. The copies are made and read by the workspaces
   * feature of the window, reached through the NRWorkspaces actor
   * (NRWorkspacesChild.sys.mts exports its calls to this page).
   */
  function renderBackup(box) {
    const api = core.backupApi(globalThis);
    const auto = document.createElement("div");
    auto.className = "backup-auto";
    const autoLabel = document.createElement("span");
    autoLabel.textContent = t("Back up automatically");
    autoLabel.id = "backup-auto-label";
    const sw = document.createElement("button");
    sw.className = "toggle";
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-labelledby", autoLabel.id);
    const refreshAuto = () =>
      sw.setAttribute("aria-checked", String(core.readBackupConfig(prefs).enabled));
    sw.addEventListener("click", () => {
      core.setAutoBackup(prefs, !core.readBackupConfig(prefs).enabled);
      refreshAuto();
    });
    refreshAuto();
    const observer = { observe: refreshAuto };
    prefs.addObserver(core.BACKUP_CONFIG_PREF, observer);
    addEventListener("unload", () => prefs.removeObserver(core.BACKUP_CONFIG_PREF, observer));
    auto.append(autoLabel, sw);

    const bar = document.createElement("div");
    bar.className = "backup-bar";
    const now = document.createElement("button");
    now.className = "btn sm";
    now.textContent = t("Save now");
    const status = document.createElement("span");
    status.className = "state";
    status.setAttribute("role", "status");
    bar.append(now, status);

    const list = document.createElement("ul");
    list.className = "backups";
    list.setAttribute("aria-label", t("Backup of tabs and spaces"));
    box.append(auto, bar, list);

    const when = new Intl.DateTimeFormat(globalThis.HuneI18n?.lang ?? "en", {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const KIND = {
      auto: "Automatic",
      manual: "Saved by you",
      "pre-restore": "Before a restore",
    };
    const ERRORS = {
      "private-window-unsupported": "Not available in a private window.",
      "restore-in-progress": "Another backup is running. Try again in a moment.",
      unavailable: "Backup is not available in this window.",
    };
    const fail = (error) => {
      status.textContent = t(ERRORS[error] ?? "That did not work. Try again.");
    };
    const counts = (b) => {
      const tabs = b.tabCount === 1 ? t("1 tab") : t("{n} tabs").replace("{n}", b.tabCount);
      const spaces = b.workspaceCount === 1
        ? t("1 space")
        : t("{n} spaces").replace("{n}", b.workspaceCount);
      return `${tabs} · ${spaces}`;
    };

    async function draw() {
      const r = await api.list();
      list.replaceChildren();
      if (!r.ok) {
        fail(r.error);
        return;
      }
      if (!r.data.length) {
        const li = document.createElement("li");
        li.className = "hint empty";
        li.textContent = t("No backup yet.");
        list.append(li);
        return;
      }
      for (const b of r.data) {
        const li = document.createElement("li");
        const text = document.createElement("span");
        text.className = "backup-text";
        const date = document.createElement("strong");
        date.textContent = when.format(b.capturedAt);
        const meta = document.createElement("span");
        meta.className = "hint";
        meta.textContent = `${t(KIND[b.kind])} · ${counts(b)}`;
        text.append(date, meta);

        const restore = document.createElement("button");
        restore.className = "btn sm";
        restore.textContent = t("Restore");
        let armed = null;
        restore.addEventListener("click", async () => {
          if (!armed) {
            restore.textContent = t("Click again to confirm");
            status.textContent = t("Your open tabs are saved first, then replaced by this copy.");
            armed = setTimeout(() => {
              armed = null;
              restore.textContent = t("Restore");
            }, 5000);
            return;
          }
          clearTimeout(armed);
          armed = null;
          restore.disabled = true;
          const done = await api.restore(b.fileName);
          restore.disabled = false;
          restore.textContent = t("Restore");
          if (!done.ok) return fail(done.error);
          status.textContent = done.data.skipped
            ? t("Restored. {n} tabs could not be reopened.").replace("{n}", done.data.skipped)
            : t("Restored.");
          draw();
        });

        const del = document.createElement("button");
        del.className = "remove";
        del.type = "button";
        del.textContent = "×";
        del.title = t("Delete");
        del.setAttribute("aria-label", `${t("Delete")} ${date.textContent}`);
        del.addEventListener("click", async () => {
          const done = await api.remove(b.fileName);
          if (!done.ok) return fail(done.error);
          status.textContent = "";
          draw();
        });
        li.append(text, restore, del);
        list.append(li);
      }
    }

    now.addEventListener("click", async () => {
      now.disabled = true;
      status.textContent = "";
      const done = await api.now();
      now.disabled = false;
      if (!done.ok) return fail(done.error);
      status.textContent = t("Saved.");
      draw();
    });
    draw();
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
    open.className = "btn sm";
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
        sw.className = "toggle";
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
        add.className = "btn sm";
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
      item.className = "check-line";
      const box = document.createElement("input");
      box.className = "check";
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
      const cfg = JSON.parse(prefs.getStringPref("hune.keyboardshortcut.config", "{}"));
      if (prefs.getBoolPref("hune.keyboardshortcut.enabled", true)) {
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
        // Key names stay as printed on the keyboard; "click" and "wheel"
        // are words (locales/*.js).
        kbd.textContent = t(k);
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
      change.className = "btn sm";
      const off = document.createElement("button");
      off.type = "button";
      off.className = "btn sm";
      off.textContent = t("Turn off");
      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "btn sm";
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

  // --- helpers of the redesigned rows -------------------------------------------
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const button = (label, className = "btn sm") => {
    const b = make("button", className, label);
    b.type = "button";
    return b;
  };
  /** The grey line under a row's title, made when the row has none. */
  function hintOf(rowEl) {
    let d = rowEl.querySelector(".d");
    if (!d) {
      d = make("div", "d");
      rowEl.querySelector(".main").append(d);
    }
    return d;
  }
  /** A button that shows or hides a panel under its row, filled on first use. */
  function collapsible(rowEl, box, fill, open = "Customise", close = "Hide") {
    const b = button(t(open));
    b.setAttribute("aria-expanded", "false");
    const panel = make("div", "panel");
    panel.hidden = true;
    let filled = false;
    b.addEventListener("click", () => {
      if (!filled) {
        fill(panel);
        filled = true;
      }
      panel.hidden = !panel.hidden;
      b.setAttribute("aria-expanded", String(!panel.hidden));
      b.textContent = t(panel.hidden ? open : close);
    });
    box.append(b);
    rowEl.append(panel);
  }
  /** Asks the window of the space theme (T12) or of the spaces (T2) to act. */
  function askSpaceTheme(request) {
    chromeWindow()?.dispatchEvent(
      new CustomEvent("hune-space-theme", { detail: JSON.stringify(request) }),
    );
  }
  /** A chrome dialog of Firefox's own (certificates, primary password). */
  function openDialog(url) {
    try {
      globalThis.openDialog(url, "", "chrome,centerscreen,resizable,dialog=no");
    } catch (e) {
      console.error("[HuneSettings] dialog", url, e);
    }
  }
  /** An armed button: the first click asks, the second within 5 s does. */
  function confirmButton(label, ask, run) {
    const b = button(t(label));
    let armed = null;
    const disarm = () => {
      clearTimeout(armed);
      armed = null;
      b.textContent = t(label);
    };
    b.addEventListener("click", () => {
      if (!armed) {
        b.textContent = t(ask);
        armed = setTimeout(disarm, 5000);
        return;
      }
      disarm();
      run();
    });
    return b;
  }

  function renderImport(box, el) {
    collapsible(
      el,
      box,
      (panel) => globalThis.HuneImport?.mount(panel),
      "Import…",
      "Close",
    );
  }

  function renderUpdates(box, el) {
    let build = null;
    let update = null;
    try {
      build = ChromeUtils.importESModule("resource://hune-modules/HuneBuild.mjs");
      update = ChromeUtils.importESModule(
        "resource://hune-modules/HuneUpdate.sys.mjs",
      ).HuneUpdate;
    } catch (_) { /* a development build has no build file */ }
    const title = el.querySelector(".t");
    const hint = hintOf(el);
    const check = button(t("Check"));
    const draw = () => {
      const s = update?.state ?? { status: "idle" };
      title.textContent = build?.VERSION
        ? `Hune ${build.VERSION}`
        : t("Hune (development build)");
      hint.textContent = {
        checking: t("Checking…"),
        downloading: t("Downloading the update…"),
        available: t("Hune {v} is available.").replace("{v}", s.version ?? ""),
        ready: t("Hune {v} is ready. It installs when you restart.")
          .replace("{v}", s.version ?? ""),
        failed: t("The check did not work. Try again later."),
      }[s.status] ?? t("Up to date. Updates are signed.");
      check.disabled = !update || s.status === "checking" ||
        s.status === "downloading";
    };
    check.addEventListener("click", async () => {
      try {
        const done = update.check();
        draw();
        await done;
      } catch (e) {
        console.error("[HuneSettings] update check", e);
      }
      draw();
    });
    box.append(check);
    draw();
    const timer = setInterval(draw, 2000);
    addEventListener("unload", () => clearInterval(timer));
  }

  function renderWebsiteLanguages(box, el) {
    const NAME = "intl.accept_languages";
    const names = new Intl.DisplayNames([globalThis.HuneI18n?.lang ?? "en"], {
      type: "language",
    });
    const current = () => {
      let text = "";
      try {
        text = prefs.prefHasUserValue(NAME)
          ? prefs.getStringPref(NAME, "")
          : prefs.getComplexValue(NAME, Ci.nsIPrefLocalizedString).data;
      } catch (_) { /* no value */ }
      return text.split(",").map((s) => s.trim()).filter(Boolean);
    };
    const hint = hintOf(el);
    const draw = () => {
      hint.textContent = current().map((c) => {
        try {
          return names.of(c);
        } catch (_) {
          return c;
        }
      }).join(", ");
    };
    draw();
    collapsible(el, box, (panel) => {
      const form = make("form", "inline-form");
      const input = make("input", "field mono");
      input.type = "text";
      input.value = current().join(", ");
      input.spellcheck = false;
      input.setAttribute("aria-label", t("Preferred languages of websites"));
      const save = button(t("Save"));
      save.type = "submit";
      const state = make("span", "state");
      state.setAttribute("role", "status");
      form.append(input, save, state);
      panel.append(form, make("p", "d", t("Language codes in order, like fr, en-US, en.")));
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const list = core.parseLanguages(input.value);
        if (!list) {
          state.textContent = t("Not a language code.");
          return;
        }
        prefs.setStringPref(NAME, list.join(", "));
        state.textContent = t("Saved.");
        draw();
      });
    }, "Edit", "Hide");
  }

  function renderDefaultZoom(box) {
    const NAME = "browser.content.full-zoom";
    const select = make("select", "select");
    select.setAttribute("aria-label", t("Default zoom"));
    for (const p of [80, 90, 100, 110, 120, 133, 150, 170, 200, 240, 300]) {
      const o = make("option", "", `${p} %`);
      o.value = String(p);
      select.append(o);
    }
    select.value = "100";
    let cps = null;
    try {
      cps = Cc["@mozilla.org/content-pref/service;1"].getService(
        Ci.nsIContentPrefService2,
      );
      cps.getGlobal(NAME, null, {
        handleResult(pref) {
          const percent = String(Math.round(Number(pref.value) * 100));
          if (![...select.options].some((o) => o.value === percent)) {
            const o = make("option", "", `${percent} %`);
            o.value = percent;
            select.append(o);
          }
          select.value = percent;
        },
        handleCompletion() {},
        handleError() {},
      });
    } catch (e) {
      console.error("[HuneSettings] default zoom", e);
      select.disabled = true;
    }
    select.addEventListener("change", () => {
      cps?.setGlobal(NAME, Number(select.value) / 100, null, {
        handleError: (code) => console.error("[HuneSettings] zoom", code),
        handleCompletion() {},
      });
    });
    box.append(select);
  }

  /**
   * The spaces, read from the workspaces store (read only): name, icon and
   * shortcut. The icon and the theme are written by the spaces and the
   * space theme features, asked through the window (hune-space-theme).
   */
  function renderSpaces(box) {
    const list = make("div", "spaces");
    box.append(list);
    const SPACE_ICONS = [
      ["layers", "Layers"],
      ["home", "Home"],
      ["briefcase", "Briefcase"],
      ["book", "Book"],
      ["star", "Star"],
      ["heart", "Heart"],
      ["flask", "Flask"],
      ["code", "Code"],
    ];
    const draw = () => {
      list.replaceChildren();
      let store = {};
      try {
        store = JSON.parse(prefs.getStringPref(SPACES_STORE_PREF, "{}"));
      } catch (_) { /* no spaces yet */ }
      const ids = Array.isArray(store.order) ? store.order : [];
      ids.forEach((id, i) => {
        const space = store.data?.[id];
        if (!space) return;
        const line = make("div", "space-line");
        const name = make("span", "space-name", space.name);
        const key = make("kbd", "", i < 9 ? `Ctrl+${i + 1}` : "");
        const icon = make("select", "select compact");
        icon.setAttribute("aria-label", `${t("Icon of the space")} ${space.name}`);
        for (const [value, label] of SPACE_ICONS) {
          const o = make("option", "", t(label));
          o.value = value;
          icon.append(o);
        }
        icon.value = SPACE_ICONS.some(([v]) => v === space.icon) ? space.icon : "layers";
        icon.addEventListener("change", () =>
          askSpaceTheme({ action: "set-icon", id, icon: icon.value }));
        const theme = button(t("Theme…"));
        theme.addEventListener("click", () =>
          askSpaceTheme({ action: "open", id }));
        line.append(name, key, icon, theme);
        list.append(line);
      });
      if (!list.children.length) {
        list.append(make("p", "d", t("No space yet.")));
      }
    };
    prefs.addObserver(SPACES_STORE_PREF, { observe: draw });
    draw();
  }

  async function renderAliases(box) {
    const form = make("div", "aliases");
    box.append(form);
    try {
      const search = Services.search ?? ChromeUtils.importESModule(
        "moz-src:///toolkit/components/search/SearchService.sys.mjs",
      ).SearchService;
      await search.init?.();
      for (const engine of await search.getVisibleEngines()) {
        const line = make("label", "alias-line");
        line.append(make("span", "", engine.name));
        const input = make("input", "field mono");
        input.type = "text";
        input.spellcheck = false;
        input.placeholder = "@ddg";
        input.value = (engine.aliases ?? []).join(" ");
        input.addEventListener("change", () => {
          const first = input.value.trim().split(/\s+/)[0] ?? "";
          engine.alias = first;
          input.value = first;
        });
        line.append(input);
        form.append(line);
      }
    } catch (e) {
      console.error("[HuneSettings] aliases", e);
    }
  }

  function renderClearSiteData(box) {
    const state = make("span", "state");
    state.setAttribute("role", "status");
    const b = confirmButton("Clear…", "Click again to confirm", () => {
      try {
        const flags = Ci.nsIClearDataService.CLEAR_COOKIES |
          Ci.nsIClearDataService.CLEAR_DOM_STORAGES;
        Services.clearData.deleteData(flags, {
          onDataDeleted: () => {
            state.textContent = t("Cleared.");
          },
        });
      } catch (e) {
        console.error("[HuneSettings] clear site data", e);
        state.textContent = t("That did not work. Try again.");
      }
    });
    box.append(state, b);
  }

  function renderPrimaryPassword(box) {
    const b = button(t("Change…"));
    b.addEventListener("click", () =>
      openDialog("chrome://mozapps/content/preferences/changemp.xhtml"));
    box.append(b);
  }

  function renderSavedPasswords(box, el) {
    let n = 0;
    try {
      n = Services.logins.countLogins("", "", "");
    } catch (_) { /* no login manager */ }
    el.querySelector(".t").textContent = n === 1
      ? t("1 saved password")
      : t("{n} saved passwords").replace("{n}", n);
    const b = button(t("Show"));
    b.addEventListener("click", () => openTab("about:logins"));
    box.append(b);
  }

  async function renderDownloadFolder(box, el) {
    const hint = hintOf(el);
    const { Downloads } = ChromeUtils.importESModule(
      "resource://gre/modules/Downloads.sys.mjs",
    );
    const draw = async () => {
      try {
        hint.textContent = await Downloads.getPreferredDownloadsDirectory();
      } catch (_) {
        hint.textContent = "";
      }
    };
    const b = button(t("Change"));
    b.addEventListener("click", () => {
      const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
      fp.init(globalThis.browsingContext, t("Downloads folder"), Ci.nsIFilePicker.modeGetFolder);
      fp.open((result) => {
        if (result !== Ci.nsIFilePicker.returnOK) return;
        prefs.setComplexValue("browser.download.dir", Ci.nsIFile, fp.file);
        prefs.setIntPref("browser.download.folderList", 2);
        draw();
      });
    });
    box.append(b);
    hint.classList.add("mono");
    await draw();
  }

  function renderProxy(box) {
    const select = make("select", "select");
    select.setAttribute("aria-label", t("Proxy"));
    for (
      const [v, label] of [
        ["system", "Use Windows' settings"],
        ["none", "No proxy"],
        ["manual", "Manual"],
      ]
    ) {
      const o = make("option", "", t(label));
      o.value = v;
      select.append(o);
    }
    const form = make("form", "inline-form");
    const host = make("input", "field mono");
    host.placeholder = "proxy.example.com";
    host.setAttribute("aria-label", t("Proxy address"));
    host.spellcheck = false;
    const port = make("input", "field mono port");
    port.placeholder = "8080";
    port.inputMode = "numeric";
    port.setAttribute("aria-label", t("Port"));
    const save = button(t("Save"));
    save.type = "submit";
    const state = make("span", "state");
    state.setAttribute("role", "status");
    form.append(host, port, save, state);
    const draw = () => {
      select.value = core.readProxy(prefs);
      host.value = prefs.getStringPref("network.proxy.http", "");
      const p = prefs.getIntPref("network.proxy.http_port", 0);
      port.value = p ? String(p) : "";
      form.hidden = select.value !== "manual";
    };
    select.addEventListener("change", () => {
      prefs.setIntPref("network.proxy.type", core.PROXY[select.value]);
      draw();
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      state.textContent = core.setManualProxy(prefs, host.value, port.value)
        ? t("Saved.")
        : t("Enter an address and a port from 1 to 65535.");
    });
    box.append(select, form);
    draw();
  }

  /** Puts back the default of every pref this page writes. */
  function renderResetSettings(box) {
    const state = make("span", "state");
    state.setAttribute("role", "status");
    const b = confirmButton("Reset…", "Click again to confirm", () => {
      for (const name of core.prefsToReset(listedPrefs())) {
        try {
          prefs.clearUserPref(name);
        } catch (e) {
          console.error("[HuneSettings] reset", name, e);
        }
      }
      state.textContent = t("Settings reset.");
    });
    b.classList.add("danger");
    box.append(state, b);
  }

  /** Every pref the rows above read or write. */
  function listedPrefs() {
    const out = [];
    for (const s of SECTIONS) {
      for (const g of s.groups) {
        for (const row of g.rows ?? []) {
          if (row.pref) out.push(row.pref);
          out.push(...(row.reset ?? []));
          out.push(...(row.watch ?? []));
        }
      }
    }
    return out;
  }

  /**
   * The language of the menus and of Hune's pages, one setting with
   * about:preferences (intl.locale.requested, empty: the system's; see
   * HuneLanguages.sys.mjs). The page reloads in it; a restart button stays
   * while some menus still show the language Hune started in.
   */
  function renderLanguage(box, el) {
    const languages = ChromeUtils.importESModule(
      "resource://hune-modules/HuneLanguages.sys.mjs",
    );
    const select = make("select", "select");
    select.setAttribute("aria-label", t("Language"));
    const langs = [
      ["", t("Automatic")],
      ...globalThis.HuneI18n.LANGS.filter(([code]) => languages.localeOf(code)),
    ];
    for (const [code, name] of langs) {
      const option = make("option", "", name);
      option.value = code;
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
    hintOf(el).textContent = t("Some menus switch language after a restart.");
    const restart = button(t("Restart Hune"));
    restart.addEventListener("click", () => languages.restart());
    box.append(restart);
  }

  function renderDefaultBrowser(box, el) {
    const hint = hintOf(el);
    const b = button(t("Make default"), "btn sm primary");
    const refresh = () => {
      try {
        const shell = chromeWindow()?.getShellService?.();
        const isDefault = shell?.isDefaultBrowser(false, false);
        if (isDefault) hint.textContent = t("Hune is your default browser");
        b.hidden = Boolean(isDefault);
      } catch (_) { /* portable build without shell service */ }
    };
    b.addEventListener("click", () => {
      try {
        ChromeUtils.importESModule(
          "resource://hune-modules/HuneDefaultBrowser.sys.mjs",
        ).HuneDefaultBrowser.openSettings();
        hint.textContent = t("Pick Hune in Windows' default apps.");
      } catch (e) {
        console.error("[HuneSettings] default browser", e);
        hint.textContent = t("Use the installed version for this.");
      }
    });
    refresh();
    box.append(b);
  }

  /** The search engines as one radio row each, with the engine's own icon. */
  async function renderEngines(list) {
    try {
      // Firefox 161 dropped Services.search; the service is a module export.
      const search = Services.search ?? ChromeUtils.importESModule(
        "moz-src:///toolkit/components/search/SearchService.sys.mjs",
      ).SearchService;
      await search.init?.();
      const engines = await search.getVisibleEngines();
      const current = await search.getDefault();
      const rows = [];
      for (const engine of engines) {
        const row = make("button", "row srow engine");
        row.type = "button";
        row.setAttribute("role", "radio");
        row.dataset.search = `${engine.name} search engine default`.toLowerCase();
        // The engine's own icon, from its definition (the runtime's search
        // config), loaded at run time; nothing of it is stored in the repo.
        const icon = make("span", "engine-icon");
        try {
          const url = await engine.getIconURL?.(32);
          if (url) {
            const img = make("img");
            img.alt = "";
            img.width = img.height = 20;
            img.src = url;
            icon.append(img);
          }
        } catch (_) { /* no icon: the name alone */ }
        const main = make("div", "main");
        const name = make("div", "t", engine.name);
        // Hune's default (policies.json), shown as recommended.
        if (engine.name === "DuckDuckGo") {
          name.append(" ", make("span", "tag sand", t("Recommended")));
        }
        main.append(name);
        const radio = make("span", "radio");
        row.append(icon, main, radio);
        const mark = (on) => {
          row.setAttribute("aria-checked", String(on));
          radio.classList.toggle("on", on);
        };
        mark(engine.name === current.name);
        row.addEventListener("click", async () => {
          await search.setDefault(
            engine,
            search.CHANGE_REASON?.USER ?? Ci.nsISearchService?.CHANGE_REASON_USER ?? 1,
          );
          rows.forEach((r) => r.mark(r.row === row));
        });
        rows.push({ row, mark });
        list.append(row);
      }
    } catch (e) {
      console.error("[HuneSettings] engines", e);
    }
  }

  async function renderAbout(box) {
    const card = make("div", "about");
    const logo = make("img");
    logo.src = "chrome://hune-pages/content/favicon.svg";
    logo.alt = "";
    logo.width = logo.height = 40;
    const text = make("div");
    const title = make("b", "", "Hune");
    const line = make("span", "d");
    const engine = `Gecko ${Services.appinfo.platformVersion}`;
    line.textContent = engine;
    try {
      const dir = Services.dirsvc.get("GreD", Ci.nsIFile).path;
      const build = await IOUtils.readUTF8(PathUtils.join(dir, "HUNE-BUILD.txt"));
      // Hune's build line only: the runtime's line names the projects Hune
      // is built on, which only the Credits row shows.
      line.textContent = `${build.split("\n")[0]} · ${engine}`;
    } catch (_) { /* dev build: no build file */ }
    text.append(title, line);
    card.append(logo, text);
    box.append(card);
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

  const svg = (name, extra = "") => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 16 16");
    s.setAttribute("class", "i " + extra);
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name];
    return s;
  };

  function buildRow(row) {
    const el = make("div", "row srow" + (row.sub ? " sub" : "") +
      (row.stack ? " stack" : "") + (row.bare ? " bare" : ""));
    const main = make("div", "main");
    const label = make("div", "t" + (row.mono ? " mono" : ""), t(row.label));
    main.append(label);
    if (row.hint && row.kind !== "range") main.append(make("div", "d", t(row.hint)));
    el.append(main);
    const id = "s-" + Math.random().toString(36).slice(2, 8);
    label.id = id;

    const watch = () => [...new Set([...(row.watch ?? []), row.pref].filter(Boolean))];
    const enable = () => {
      if (!row.enabled) return;
      const on = row.enabled();
      el.inert = !on;
      el.classList.toggle("off", !on);
    };
    if (row.enabled) refreshers.push([watch(), enable]);

    if (row.kind === "toggle") {
      const sw = make("button", "toggle");
      sw.type = "button";
      sw.setAttribute("role", "switch");
      sw.setAttribute("aria-labelledby", id);
      const refresh = () => sw.setAttribute("aria-checked", String(valueOf(row)));
      sw.addEventListener("click", () => {
        setValue(row, !valueOf(row));
        refresh();
      });
      refresh();
      refreshers.push([watch(), refresh]);
      el.append(sw);
    } else if (row.kind === "choice") {
      const seg = make("div", "seg");
      seg.setAttribute("role", "radiogroup");
      seg.setAttribute("aria-labelledby", id);
      for (const [value, name] of row.options) {
        const b = make("button", "", t(name));
        b.type = "button";
        b.setAttribute("role", "radio");
        b.dataset.value = String(value);
        b.addEventListener("click", () => {
          setValue(row, value);
          refresh();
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
      refreshers.push([watch(), refresh]);
      el.append(seg);
    } else if (row.kind === "select") {
      const select = make("select", "select");
      select.setAttribute("aria-labelledby", id);
      for (const [value, name] of row.options) {
        const o = make("option", "", t(name));
        o.value = String(value);
        select.append(o);
      }
      select.addEventListener("change", () => {
        setValue(row, row.type === "int" ? Number(select.value) : select.value);
      });
      const refresh = () => {
        const current = String(valueOf(row));
        // A value set elsewhere (about:config) is kept, not hidden.
        if (![...select.options].some((o) => o.value === current)) {
          const o = make("option", "", current);
          o.value = current;
          select.append(o);
        }
        select.value = current;
      };
      refresh();
      refreshers.push([watch(), refresh]);
      el.append(select);
    } else if (row.kind === "range") {
      const hint = make("div", "d");
      main.append(hint);
      const input = make("input", "range");
      input.type = "range";
      input.min = String(row.min);
      input.max = String(row.max);
      input.step = String(row.step);
      input.setAttribute("aria-labelledby", id);
      const refresh = () => {
        input.value = String(valueOf(row));
        hint.textContent = t(row.hint).replace("{n}", input.value);
      };
      input.addEventListener("input", () => {
        hint.textContent = t(row.hint).replace("{n}", input.value);
      });
      input.addEventListener("change", () => {
        setValue(row, Number(input.value));
        refresh();
      });
      refresh();
      refreshers.push([watch(), refresh]);
      el.append(input);
    } else if (row.kind === "action") {
      const b = button(t(row.button));
      b.addEventListener("click", row.run);
      el.append(b);
    } else if (row.kind === "custom") {
      if (row.stack) {
        const panel = make("div", "panel");
        el.append(panel);
        row.render(panel, el);
      } else {
        row.render(el, el);
      }
    }
    enable();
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

  const titleOf = (id) => t(SECTIONS.find((s) => s.id === id).title);

  for (const s of SECTIONS) {
    const section = make("section");
    section.id = s.id;
    section.hidden = true;
    section.setAttribute("aria-labelledby", `h-${s.id}`);
    const h1 = make("h1", "", t(s.title));
    h1.id = `h-${s.id}`;
    section.append(h1);
    if (s.lead) section.append(make("p", "lead", t(s.lead)));
    for (const g of s.groups) {
      if (g.title) section.append(make("div", "group-title", t(g.title)));
      const list = make("div", "list");
      if (g.build) g.build(list);
      else for (const row of g.rows) list.append(buildRow(row));
      section.append(list);
    }
    sectionsBox.append(section);

    const li = make("li");
    if (s.id === "about") li.className = "after-sep";
    const a = make("a", "it");
    a.href = "#" + s.id;
    a.dataset.section = s.id;
    a.append(svg(s.icon), make("span", "", t(s.title)));
    li.append(a);
    toc.append(li);
  }

  // Keep the page in step with prefs changed elsewhere (toolbar switch,
  // shortcuts, about:config).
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

  // --- one section at a time -----------------------------------------------------
  let current = "";
  function show(id, rowEl) {
    const known = SECTIONS.some((s) => s.id === id) ? id : "general";
    const changed = known !== current;
    current = known;
    for (const section of sectionsBox.children) {
      section.hidden = section.id !== known;
    }
    for (const a of toc.querySelectorAll("a")) {
      if (a.dataset.section === known) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    if (changed) scrollTo(0, 0);
    if (rowEl) {
      rowEl.scrollIntoView({ block: "center" });
      rowEl.classList.add("flash");
      setTimeout(() => rowEl.classList.remove("flash"), 1600);
    }
  }
  const fromHash = () => {
    show(core.sectionFor(location.hash));
    clearSearch();
  };
  addEventListener("hashchange", fromHash);

  // --- search: a list of settings, a click opens its section ---------------------
  const filter = document.getElementById("filter");
  const results = document.getElementById("results");
  const nothing = document.getElementById("nothing");
  function clearSearch() {
    filter.value = "";
    results.hidden = true;
    nothing.hidden = true;
    sectionsBox.hidden = false;
  }
  filter.addEventListener("input", () => {
    const words = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    results.replaceChildren();
    if (!words.length) return clearSearch();
    sectionsBox.hidden = true;
    results.hidden = false;
    const list = make("div", "list");
    for (const section of sectionsBox.children) {
      const sectionText = `${section.id} ${titleOf(section.id)}`.toLowerCase();
      for (const row of section.querySelectorAll(".row[data-search]")) {
        const hay = `${row.dataset.search} ${sectionText}`;
        if (!words.every((w) => hay.includes(w))) continue;
        const hit = make("button", "row srow hit");
        hit.type = "button";
        const main = make("div", "main");
        main.append(
          make("div", "t", row.querySelector(".t")?.textContent ?? ""),
          make("div", "d", titleOf(section.id)),
        );
        hit.append(main, svg("chevd", "go"));
        hit.addEventListener("click", () => {
          const id = section.id;
          clearSearch();
          // The address bar follows the hash: hune://settings/<section>.
          if (location.hash !== "#" + id) location.hash = id;
          show(id, row);
        });
        list.append(hit);
      }
    }
    nothing.hidden = list.children.length > 0;
    results.append(list);
  });
  filter.addEventListener("keydown", (e) => {
    if (e.key === "Escape") clearSearch();
  });

  // Links to about: pages open in a tab of their own.
  for (const a of document.querySelectorAll('a[href^="about:"]')) {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      openTab(a.getAttribute("href"));
    });
  }

  show(core.sectionFor(location.hash));
})();
