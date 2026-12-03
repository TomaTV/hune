/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's look: loads hune/chrome/theme/hune.css into the browser window,
// sets hune-theme="day|night" from the hune.theme.mode pref and the system
// colour scheme, and toggles compact mode (hune-compact) with Ctrl+B:
// the tabs and the top bar, the top bar only or the tabs only hide
// (hune.compact.mode), and come back at the window edge.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { BrowserActionUtils } from "#features-chrome/utils/browser-action.tsx";
import { onCleanup } from "solid-js";
import {
  applyDefaultToolbar,
  earlierFoldToggle,
  extensionsEmptyState,
  extensionsInUrlbar,
  hideSidebarTools,
  labelTabGroups,
  plainPlaceholder,
  removeSpacesTopBarButton,
} from "./layout.ts";
import { tr } from "./locale.ts";
import { alignTopBar } from "./topbar.ts";
import { huneAppMenu } from "./appmenu.ts";
import {
  isCompactShortcut,
  isPaletteShortcut,
  nextMode,
  parseCompactMode,
  parseMode,
  resolveTheme,
} from "./controller.ts";
import {
  COMPACT_ATTR,
  COMPACT_MODE_ATTR,
  COMPACT_MODE_PREF,
  COMPACT_PREF,
  CONTENT_SCHEME_PREF,
  EARLIER_FOLDED_PREF,
  FOLD_EARLIER_PREF,
  MODE_LABEL,
  ONBOARDING_DONE_PREF,
  ONBOARDING_SHOWN_PREF,
  PAGES_SHEET,
  PALETTE_TOGGLE_EVENT,
  SWITCH_WIDGET,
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
    const applyCompact = () => {
      root.setAttribute(
        COMPACT_ATTR,
        String(Services.prefs.getBoolPref(COMPACT_PREF, false)),
      );
      root.setAttribute(
        COMPACT_MODE_ATTR,
        parseCompactMode(
          Services.prefs.getStringPref(COMPACT_MODE_PREF, "full"),
        ),
      );
    };
    applyTheme();
    applyCompact();

    const themeObserver = { observe: applyTheme };
    const compactObserver = { observe: applyCompact };
    Services.prefs.addObserver(THEME_MODE_PREF, themeObserver);
    Services.prefs.addObserver(COMPACT_PREF, compactObserver);
    Services.prefs.addObserver(COMPACT_MODE_PREF, compactObserver);
    dark?.addEventListener("change", applyTheme);

    const onKey = (e: KeyboardEvent) => {
      if (isPaletteShortcut(e) && e.eventPhase !== Event.BUBBLING_PHASE) {
        // Floorp's command palette (also on F2); Firefox's Ctrl+K "web
        // search" is the address bar, which the palette covers.
        e.preventDefault();
        e.stopPropagation();
        win.dispatchEvent(new Event(PALETTE_TOGGLE_EVENT));
        return;
      }
      if (!isCompactShortcut(e)) return;
      // A page in the browser's own process (Hune's and Floorp's pages)
      // sends no reply: it gets the key first, and Hune acts as the event
      // bubbles back, if the page did not use it. Everything else is
      // handled while capturing.
      const local = (e.target as Node | null)?.ownerDocument !== document &&
        e.target !== win;
      const bubbling = e.eventPhase === Event.BUBBLING_PHASE;
      if (local !== bubbling) return;
      // Pressed in a page: the page has it first (Ctrl+B is bold in
      // editors); Hune acts on the reply, if the page did not use it.
      const reply = (e as KeyboardEvent & {
        isReplyEventFromRemoteContent?: boolean;
      }).isReplyEventFromRemoteContent;
      const inPage = (e.target as Element | null)?.localName === "browser";
      if (inPage && !reply) return;
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      Services.prefs.setBoolPref(
        COMPACT_PREF,
        !Services.prefs.getBoolPref(COMPACT_PREF, false),
      );
    };
    win.addEventListener("keydown", onKey, true);
    win.addEventListener("keydown", onKey);

    // The manual switch: system → day → night. It lives in the main menu;
    // the toolbar button stays available in Customize toolbar.
    const labelSwitch = (node: Element | null) => {
      const mode = parseMode(
        Services.prefs.getStringPref(THEME_MODE_PREF, "system"),
      );
      node?.setAttribute("label", tr(MODE_LABEL[mode]));
      node?.setAttribute("tooltiptext", tr(MODE_LABEL[mode]));
      node?.setAttribute("hune-mode", mode);
    };
    BrowserActionUtils.createToolbarClickActionButton(
      SWITCH_WIDGET,
      null,
      () => {
        const mode = parseMode(
          Services.prefs.getStringPref(THEME_MODE_PREF, "system"),
        );
        Services.prefs.setStringPref(THEME_MODE_PREF, nextMode(mode));
      },
      null,
      null,
      null,
      (node) => labelSwitch(node),
    );
    const switchObserver = {
      observe: () => labelSwitch(document.getElementById(SWITCH_WIDGET)),
    };
    Services.prefs.addObserver(THEME_MODE_PREF, switchObserver);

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
    const menuBack = huneAppMenu(document, (url) => {
      (win as unknown as {
        switchToTabHavingURI?(u: string, open: boolean): void;
      }).switchToTabHavingURI?.(url, true);
    });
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
      win.setTimeout(() => {
        const g = (globalThis as unknown as {
          gBrowser?: {
            selectedTab: unknown;
            addTab: (url: string, opts: object) => unknown;
          };
        }).gBrowser;
        if (!g) return;
        g.selectedTab = g.addTab("about:welcome", {
          triggeringPrincipal: Services.scriptSecurityManager
            .getSystemPrincipal(),
        });
      }, 1500);
    }

    onCleanup(() => {
      extensionsBack();
      placeholderBack();
      menuBack();
      emptyExtensionsBack();
      topBarBack();
      for (const ev of tabEvents) {
        gb?.tabContainer.removeEventListener(ev, relabel);
      }
      foldBack();
      foldItem.remove();
      tabMenu?.removeEventListener("popupshowing", onTabMenu);
      for (const p of foldPrefs) Services.prefs.removeObserver(p, relabel);
      win.clearInterval(dayTimer);
      Services.prefs.removeObserver(THEME_MODE_PREF, themeObserver);
      Services.prefs.removeObserver(COMPACT_PREF, compactObserver);
      Services.prefs.removeObserver(COMPACT_MODE_PREF, compactObserver);
      Services.prefs.removeObserver(THEME_MODE_PREF, switchObserver);
      dark?.removeEventListener("change", applyTheme);
      win.removeEventListener("keydown", onKey, true);
      win.removeEventListener("keydown", onKey);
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
