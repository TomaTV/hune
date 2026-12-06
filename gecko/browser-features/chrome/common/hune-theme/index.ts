/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's look: loads hune/chrome/theme/hune.css into the browser window,
// sets hune-theme="day|night" from the hune.theme.mode pref and the system
// colour scheme, and toggles compact mode (hune-compact) with Ctrl+B:
// the sidebar, or the sidebar and the top bar (hune.compact.mode), hide;
// the sidebar slides back over the page card from the window edge (peek).
// Going in and out of compact mode is one motion, the sidebar's width, as
// long as hune.ui.animationMs says. Also the layout menu, the sidebar's
// head and Ctrl+1 to Ctrl+9 for spaces (redesign T2).

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import Workspaces from "../workspaces/index.ts";
import { workspacesDataStore } from "../workspaces/data/data.ts";
import { enabled as spacesEnabled } from "../workspaces/data/config.ts";
import {
  applyDefaultToolbar,
  earlierFoldToggle,
  extensionsEmptyState,
  extensionsInUrlbar,
  hideSidebarTools,
  labelTabGroups,
  layoutMenu,
  plainPlaceholder,
  removeSpacesTopBarButton,
  sidebarHeadLayout,
} from "./layout.ts";
import { tr } from "./locale.ts";
import { isUntouched } from "../hune-launcher/keys.ts";
import { sleepingTitles } from "./sleeping-titles.ts";
import { takeKeyCommands } from "./keys.ts";
import { applyShortcuts } from "./shortcuts.ts";
import { alignTopBar } from "./topbar.ts";
import { huneAppMenu } from "./appmenu.ts";
import {
  ANIMATION_DEFAULT_MS,
  ANIMATION_MS_PREF,
  parseAnimationMs,
  parseCompactMode,
  parseMode,
  resolveTheme,
  SPACE_NUMBER_KEYS,
  spaceIndexForKey,
} from "./controller.ts";
import {
  COMPACT_ATTR,
  COMPACT_MODE_ATTR,
  COMPACT_MODE_PREF,
  COMPACT_PREF,
  CONTENT_SCHEME_PREF,
  EARLIER_FOLDED_PREF,
  FOLD_EARLIER_PREF,
  ONBOARDING_DONE_PREF,
  ONBOARDING_SHOWN_PREF,
  PAGES_SHEET,
  PALETTE_TOGGLE_EVENT,
  THEME_ATTR,
  THEME_MODE_PREF,
  THEME_SHEET,
} from "./types.ts";

@noraComponent(import.meta.hot)
export default class HuneTheme extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as Window & {
      windowUtils?: nsIDOMWindowUtils;
    };
    const root = document.documentElement;
    if (!root) return;

    let sheetLoaded = false;
    try {
      const utils = win.windowUtils;
      if (utils) {
        utils.loadSheetUsingURIString(THEME_SHEET, utils.AUTHOR_SHEET ?? 2);
        sheetLoaded = true;
      }
    } catch (e) {
      console.error("[HuneTheme] could not load the theme sheet", e);
    }

    // Floorp's pages (settings hub, welcome) in Hune's colours: one user
    // sheet for the whole app, registered by the first window.
    try {
      const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(
        Ci.nsIStyleSheetService,
      );
      const uri = Services.io.newURI(PAGES_SHEET);
      if (!sss.sheetRegistered(uri, sss.USER_SHEET ?? 1)) {
        sss.loadAndRegisterSheet(uri, sss.USER_SHEET ?? 1);
      }
    } catch (e) {
      console.error("[HuneTheme] could not register the pages sheet", e);
    }

    const dark = win.matchMedia("(prefers-color-scheme: dark)");
    // Private windows are always night, with their own tint (hune.css,
    // "Private windows"), so they cannot be mistaken for normal ones.
    const isPrivate = root.getAttribute("privatebrowsingmode") === "temporary";
    const applyTheme = () => {
      const mode = parseMode(
        Services.prefs.getStringPref(THEME_MODE_PREF, "system"),
      );
      const next = isPrivate
        ? "night"
        : resolveTheme(mode, dark?.matches ?? false);
      const prev = root.getAttribute(THEME_ATTR);
      // Day and night cross-fade when one turns into the other; the first
      // paint is not animated.
      const doc = document as Document & {
        startViewTransition?: (update: () => void) => unknown;
      };
      const reduce = !!win.matchMedia("(prefers-reduced-motion: reduce)")
        ?.matches;
      if (prev && prev !== next && doc.startViewTransition && !reduce) {
        try {
          doc.startViewTransition(() => root.setAttribute(THEME_ATTR, next));
        } catch {
          root.setAttribute(THEME_ATTR, next);
        }
      } else {
        root.setAttribute(THEME_ATTR, next);
      }
      if (isPrivate) return; // the content colour scheme pref is global
      // Web pages follow the manual choice too (0 dark, 1 light, 2 system).
      const content = mode === "night" ? 0 : mode === "day" ? 1 : 2;
      if (Services.prefs.getIntPref(CONTENT_SCHEME_PREF, 2) !== content) {
        Services.prefs.setIntPref(CONTENT_SCHEME_PREF, content);
      }
    };
    let animMs = ANIMATION_DEFAULT_MS;
    const applyAnimation = () => {
      let raw: number | undefined;
      try {
        raw = Services.prefs.getIntPref(
          ANIMATION_MS_PREF,
          ANIMATION_DEFAULT_MS,
        );
      } catch { /* not a number: the default */ }
      animMs = parseAnimationMs(raw);
      root.style.setProperty("--hune-anim", `${animMs}ms`);
    };

    // Compact mode, in and out: one motion only, the sidebar's width (its
    // margin slides it off the edge while the page card grows, compact.css
    // "layout motion"). The top bar, when it hides too, does not move with
    // it. Instant with a 0 ms setting or reduced motion.
    const MOTION = "hune-layout-motion";
    const SETTLING = "hune-layout-settling";
    let compactNow: string | null = null;
    let motionTimer = 0;
    let motionFrame = 0;
    const afterPaint = (run: () => void) => {
      motionFrame = win.requestAnimationFrame(() => {
        motionFrame = win.requestAnimationFrame(run);
      });
    };
    // Changes the layout with no transition, then lets transitions run again.
    const settle = (change: () => void) => {
      root.setAttribute(SETTLING, "");
      change();
      afterPaint(() => root.removeAttribute(SETTLING));
    };
    const hidesSidebar = (enabled: string | null, mode: string | null) =>
      enabled === "true" && mode !== "top";
    const applyCompact = () => {
      const enabled = String(Services.prefs.getBoolPref(COMPACT_PREF, false));
      const mode = parseCompactMode(
        Services.prefs.getStringPref(COMPACT_MODE_PREF, "left"),
      );
      const key = `${enabled}/${mode}`;
      if (key === compactNow) return;
      const change = () => {
        root.setAttribute(COMPACT_ATTR, enabled);
        root.setAttribute(COMPACT_MODE_ATTR, mode);
      };
      win.clearTimeout(motionTimer);
      win.cancelAnimationFrame(motionFrame);
      root.removeAttribute(MOTION);
      const before = hidesSidebar(
        root.getAttribute(COMPACT_ATTR),
        root.getAttribute(COMPACT_MODE_ATTR),
      );
      const after = hidesSidebar(enabled, mode);
      const reduce = !!win.matchMedia("(prefers-reduced-motion: reduce)")
        ?.matches;
      const first = compactNow === null;
      compactNow = key;
      if (!after) root.removeAttribute("hune-sidebar-peek");
      if (first || before === after || animMs === 0 || reduce) {
        settle(change);
        return;
      }
      const sidebar = document.getElementById("sidebar-container");
      const width = sidebar?.getBoundingClientRect().width ?? 0;
      if (width > 0) {
        root.style.setProperty("--hune-sb-w", `${Math.round(width)}px`);
      }
      if (after) {
        // Out: the sidebar slides away, then compact mode takes over.
        root.setAttribute(MOTION, "out");
        motionTimer = win.setTimeout(() =>
          settle(() => {
            change();
            root.removeAttribute(MOTION);
          }), animMs);
      } else {
        // In: back in the layout, off the edge, then it slides in.
        settle(() => {
          change();
          root.setAttribute(MOTION, "in-start");
        });
        afterPaint(() => {
          root.setAttribute(MOTION, "in");
          motionTimer = win.setTimeout(
            () => root.removeAttribute(MOTION),
            animMs,
          );
        });
      }
    };
    applyAnimation();
    applyTheme();
    applyCompact();

    const themeObserver = { observe: applyTheme };
    const compactObserver = { observe: applyCompact };
    Services.prefs.addObserver(THEME_MODE_PREF, themeObserver);
    Services.prefs.addObserver(COMPACT_PREF, compactObserver);
    Services.prefs.addObserver(COMPACT_MODE_PREF, compactObserver);
    const animationObserver = { observe: applyAnimation };
    Services.prefs.addObserver(ANIMATION_MS_PREF, animationObserver);
    dark?.addEventListener("change", applyTheme);

    // Peek: in compact mode, the pointer at the window's edge (the hidden
    // sidebar's last few pixels) slides the sidebar over the page card; it
    // goes away a moment after the pointer leaves it.
    const PEEK = "hune-sidebar-peek";
    const sidebarBox = document.getElementById("sidebar-container");
    let peekTimer = 0;
    const onPeekEnter = () => {
      win.clearTimeout(peekTimer);
      if (
        hidesSidebar(
          root.getAttribute(COMPACT_ATTR),
          root.getAttribute(COMPACT_MODE_ATTR),
        )
      ) {
        root.setAttribute(PEEK, "");
      }
    };
    // A menu opened from the sidebar keeps it out until it closes.
    const menuOpen = () =>
      [...document.querySelectorAll("menupopup, panel")].some((p) =>
        (p as Element & { state?: string }).state === "open"
      );
    const onPeekLeave = () => {
      win.clearTimeout(peekTimer);
      const hide = () => {
        if (menuOpen()) peekTimer = win.setTimeout(hide, 300);
        else root.removeAttribute(PEEK);
      };
      peekTimer = win.setTimeout(hide, 300);
    };
    sidebarBox?.addEventListener("mouseenter", onPeekEnter);
    sidebarBox?.addEventListener("mouseleave", onPeekLeave);

    // Ctrl+K: Floorp's command palette (also on F2), in place of
    // Firefox's "web search" (the address bar, which the palette covers).
    // Ctrl+B: compact mode, in place of the bookmarks sidebar. Pages have
    // the key first (keys.ts).
    // Both can be changed or turned off in Settings (shortcuts.ts).
    const togglePalette = () =>
      win.dispatchEvent(new Event(PALETTE_TOGGLE_EVENT));
    const toggleCompact = () =>
      Services.prefs.setBoolPref(
        COMPACT_PREF,
        !Services.prefs.getBoolPref(COMPACT_PREF, false),
      );
    // Ctrl+1 to Ctrl+9: the space of that number (hover a dot of the space
    // bar to see it). With one space, or no space of that number, the key
    // keeps Firefox's meaning (that tab).
    const toSpace = (keyId: string) => () => {
      const order = spacesEnabled() ? workspacesDataStore.order : [];
      const i = spaceIndexForKey(keyId, order.length);
      const ctx = Workspaces.getCtx(win);
      if (i < 0 || !ctx?.isWorkspaceID(order[i])) return false;
      ctx.changeWorkspace(order[i]);
      return true;
    };
    const keysBack = takeKeyCommands(win, {
      key_search: togglePalette,
      "hune-key-palette": togglePalette,
      viewBookmarksSidebarKb: toggleCompact,
      "hune-key-compact": toggleCompact,
      "hune-key-space-next": () =>
        Workspaces.getCtx(win)?.changeWorkspaceToNext(),
      "hune-key-space-prev": () =>
        Workspaces.getCtx(win)?.changeWorkspaceToPrevious(),
      ...Object.fromEntries(
        Object.keys(SPACE_NUMBER_KEYS).map((id) => [id, toSpace(id)]),
      ),
    });
    const shortcutsBack = applyShortcuts(document);

    // Layout (G5): quiet top bar once per profile, day headings in the
    // tab list.
    const wait = (ms: number) =>
      new Promise<void>((resolve) => win.setTimeout(resolve, ms));
    applyDefaultToolbar(wait)
      .then(() => removeSpacesTopBarButton(wait))
      .catch((e) => console.error("[HuneTheme] layout", e));
    hideSidebarTools(document, wait).catch((e) =>
      console.error("[HuneTheme] sidebar tools", e)
    );
    const extensionsBack = extensionsInUrlbar(document);
    const emptyExtensionsBack = extensionsEmptyState(document);
    const placeholderBack = plainPlaceholder(document);
    const openPage = (url: string) => {
      (win as unknown as {
        switchToTabHavingURI?(u: string, open: boolean): void;
      }).switchToTabHavingURI?.(url, true);
    };
    const menuBack = huneAppMenu(document, openPage);
    const layoutMenuBack = layoutMenu(document, openPage);
    const headBack = sidebarHeadLayout(document);
    const topBarBack = alignTopBar(document);
    const gb = (globalThis as unknown as {
      gBrowser?: { tabs: Element[]; tabContainer: EventTarget };
    }).gBrowser;
    const relabel = () => {
      if (gb) {
        labelTabGroups(gb.tabs as Parameters<typeof labelTabGroups>[0]);
      }
    };
    const tabEvents = [
      "TabOpen",
      "TabClose",
      "TabSelect",
      "TabMove",
      "TabPinned",
      "TabUnpinned",
      "TabShow",
      "TabHide",
      "TabGrouped",
      "TabUngrouped",
      "TabBrowserDiscarded",
      "TabBrowserInserted",
    ];
    for (const ev of tabEvents) gb?.tabContainer.addEventListener(ev, relabel);
    relabel();
    const foldBack = gb
      ? earlierFoldToggle(gb.tabContainer as Element, relabel)
      : () => {};
    const foldPrefs = [FOLD_EARLIER_PREF, EARLIER_FOLDED_PREF];
    for (const p of foldPrefs) Services.prefs.addObserver(p, relabel);
    // A language change relabels the headings ("Today", "Earlier") now,
    // and sleeping tabs on Hune's pages take the new language's title.
    const localeObserver = { observe: relabel };
    Services.obs.addObserver(localeObserver, "intl:app-locales-changed");
    const titlesBack = gb
      ? sleepingTitles(gb as Parameters<typeof sleepingTitles>[0])
      : () => {};
    // The same fold from the tab menu, for the keyboard (menu key).
    const tabMenu = document.getElementById("tabContextMenu");
    const foldItem = document.createXULElement("menuitem");
    foldItem.id = "hune-earlier-fold-item";
    foldItem.addEventListener("command", () => {
      Services.prefs.setBoolPref(
        EARLIER_FOLDED_PREF,
        !Services.prefs.getBoolPref(EARLIER_FOLDED_PREF, true),
      );
    });
    tabMenu?.append(foldItem);
    const onTabMenu = (e: Event) => {
      if (e.target !== tabMenu) return;
      const has = !!document.querySelector(".tabbrowser-tab[hune-group-fold]");
      foldItem.toggleAttribute("hidden", !has);
      const folded = Services.prefs.getBoolPref(EARLIER_FOLDED_PREF, true);
      foldItem.setAttribute(
        "label",
        folded
          ? tr("Show sleeping tabs from earlier")
          : tr("Fold sleeping tabs from earlier"),
      );
    };
    tabMenu?.addEventListener("popupshowing", onTabMenu);
    // A day can end while the window stays open.
    const dayTimer = win.setInterval(relabel, 10 * 60 * 1000);

    // First run: the onboarding, once per profile, in the first window.
    if (
      !Services.prefs.getBoolPref(ONBOARDING_DONE_PREF, false) &&
      !Services.prefs.getBoolPref(ONBOARDING_SHOWN_PREF, false)
    ) {
      Services.prefs.setBoolPref(ONBOARDING_SHOWN_PREF, true);
      const openWelcome = (tries: number): void => {
        type FirstTab = {
          linkedBrowser?: {
            currentURI?: { spec: string };
            webProgress?: { isLoadingDocument: boolean };
            fixupAndLoadURIString: (url: string, opts: object) => void;
          };
        };
        const g = (globalThis as unknown as {
          gBrowser?: {
            tabs: FirstTab[];
            selectedTab: unknown;
            addTab: (url: string, opts: object) => unknown;
          };
        }).gBrowser;
        if (!g) return;
        const principal = Services.scriptSecurityManager.getSystemPrincipal();
        // The welcome tour opens in the empty first tab: one tab on first
        // run, not "New tab" and "Welcome" (bugs-coeur B3). The tab itself
        // stays (same tab, same handle for whatever holds it). A first tab
        // with a page, or one already loading somewhere (Hune opened from a
        // link), stays as it is and the tour gets its own tab.
        const first = g.tabs.length === 1 ? g.tabs[0] : null;
        const browser = first?.linkedBrowser;
        // Still loading its start page: look again a moment later.
        if (
          browser?.webProgress?.isLoadingDocument &&
          isUntouched(browser.currentURI?.spec) && tries < 10
        ) {
          win.setTimeout(() => openWelcome(tries + 1), 500);
          return;
        }
        if (
          browser && isUntouched(browser.currentURI?.spec) &&
          !browser.webProgress?.isLoadingDocument
        ) {
          g.selectedTab = first;
          browser.fixupAndLoadURIString("about:welcome", {
            triggeringPrincipal: principal,
          });
          return;
        }
        g.selectedTab = g.addTab("about:welcome", {
          triggeringPrincipal: principal,
        });
      };
      win.setTimeout(() => openWelcome(0), 1500);
    }

    onCleanup(() => {
      extensionsBack();
      placeholderBack();
      menuBack();
      layoutMenuBack();
      headBack();
      sidebarBox?.removeEventListener("mouseenter", onPeekEnter);
      sidebarBox?.removeEventListener("mouseleave", onPeekLeave);
      win.clearTimeout(peekTimer);
      win.clearTimeout(motionTimer);
      win.cancelAnimationFrame(motionFrame);
      root.removeAttribute("hune-sidebar-peek");
      root.removeAttribute(MOTION);
      root.removeAttribute(SETTLING);
      root.style.removeProperty("--hune-sb-w");
      emptyExtensionsBack();
      topBarBack();
      for (const ev of tabEvents) {
        gb?.tabContainer.removeEventListener(ev, relabel);
      }
      foldBack();
      foldItem.remove();
      tabMenu?.removeEventListener("popupshowing", onTabMenu);
      for (const p of foldPrefs) Services.prefs.removeObserver(p, relabel);
      Services.obs.removeObserver(localeObserver, "intl:app-locales-changed");
      titlesBack();
      win.clearInterval(dayTimer);
      Services.prefs.removeObserver(THEME_MODE_PREF, themeObserver);
      Services.prefs.removeObserver(COMPACT_PREF, compactObserver);
      Services.prefs.removeObserver(COMPACT_MODE_PREF, compactObserver);
      Services.prefs.removeObserver(ANIMATION_MS_PREF, animationObserver);
      root.style.removeProperty("--hune-anim");
      dark?.removeEventListener("change", applyTheme);
      keysBack();
      shortcutsBack();
      root.removeAttribute(THEME_ATTR);
      root.removeAttribute(COMPACT_ATTR);
      if (sheetLoaded) {
        try {
          win.windowUtils?.removeSheetUsingURIString(
            THEME_SHEET,
            win.windowUtils.AUTHOR_SHEET ?? 2,
          );
        } catch { /* already gone */ }
      }
    });
  }
}
