/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's own pages (G9): `hune://settings`, `hune://config` and the others
// typed in the address bar open their about: page, and the address bar
// shows their hune:// address while they are open (routes in url.ts).
// "Settings" in the menu opens Hune's settings (about:settings) instead of
// Firefox's. Firefox's full preferences stay at about:preferences ("All
// settings") until the redesign's T4 redirects them (url.ts). History and
// bookmarks (shortcuts, menus, Library) open Hune's pages, about:history
// and about:bookmarks, instead of Firefox's sidebar panels and Library.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import {
  HUNE_ROUTES,
  huneToAbout,
  pageFor,
  settingsSection,
  shownAddress,
} from "./url.ts";
import { takeKeyCommands } from "../hune-theme/keys.ts";

type OpenPreferences = (pane?: string, extra?: unknown) => void;

type ShowOrganizer = (item?: string | string[]) => void;

interface BrowserWindow {
  PlacesCommandHook?: { showPlacesOrganizer?: ShowOrganizer };
  gURLBar?: {
    inputField?: HTMLInputElement;
    value: string;
    valueIsTyped?: boolean;
    untrimmedValue?: string;
  };
  openPreferences?: OpenPreferences;
  switchToTabHavingURI?: (url: string, open: boolean) => void;
  openTrustedLinkIn?: (url: string, where: string) => void;
  gBrowser?: { selectedBrowser?: { focus(): void } };
}

@noraComponent(import.meta.hot)
export default class HunePages extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow;

    // hune:// in the address bar: swap the text before the bar reads it.
    // Captured on the window, so it runs before the bar's own Enter handler
    // and does not depend on the bar being ready when this feature starts.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !win.gURLBar) return;
      if (e.target !== win.gURLBar.inputField) return;
      const target = huneToAbout(win.gURLBar.value);
      if (!target) return;
      // The bar acts on the result it computed while typing, not on its
      // text: stop it and open the page here.
      e.preventDefault();
      e.stopImmediatePropagation();
      const where = e.altKey || e.metaKey ? "tab" : "current";
      win.openTrustedLinkIn?.(target, where);
      win.gURLBar.value = shownAddress(target) ?? target;
      win.gURLBar.inputField?.blur();
      win.gBrowser?.selectedBrowser?.focus();
    };
    globalThis.addEventListener("keydown", onKey, true);

    // The address bar shows hune://<name>/<section>, not the about: page
    // under it. Firefox sends SetURI each time it writes the page's address
    // in the bar (load, tab switch, Escape); a typed text is left alone.
    const showHune = () => {
      const bar = win.gURLBar;
      if (!bar || bar.valueIsTyped) return;
      const shown = shownAddress(bar.untrimmedValue || bar.value);
      if (shown && shown !== bar.value) bar.value = shown;
    };
    const onSetURI = (e: Event) => {
      if (e.target === win.gURLBar?.inputField) showHune();
    };
    globalThis.addEventListener("SetURI", onSetURI, true);
    showHune();

    // Ctrl+H, Ctrl+Shift+H, Ctrl+Shift+O: Hune's pages.
    // Ctrl+H: Hune's history page, in place of the history sidebar. The
    // page has the key first (find and replace in editors; keys.ts).
    // Ctrl+Shift+H and Ctrl+Shift+O go through showPlacesOrganizer below.
    const openHistory = () =>
      win.switchToTabHavingURI?.(pageFor("history"), true);
    const keysBack = takeKeyCommands(globalThis as unknown as Window, {
      key_gotoHistory: openHistory,
      "hune-key-history": openHistory, // changed in Settings (hune-theme/shortcuts.ts)
    });

    // Menus that open the Library window ("Manage history", "Manage
    // bookmarks", "Show all downloads").
    const hook = win.PlacesCommandHook;
    const organizer = hook?.showPlacesOrganizer;
    if (hook && organizer) {
      hook.showPlacesOrganizer = (item?: string | string[]) => {
        const name = Array.isArray(item) ? item[0] : item;
        win.switchToTabHavingURI?.(
          pageFor(
            name === "History"
              ? "history"
              : name === "Downloads"
              ? "downloads"
              : "bookmarks",
          ),
          true,
        );
      };
    }

    // Menu > Settings (openPreferences() without a pane) opens Hune's page;
    // calls that ask for a precise pane keep Firefox's until url.ts
    // redirects about:preferences, then open the matching section.
    const original = win.openPreferences;
    if (original && win.switchToTabHavingURI) {
      win.openPreferences = (pane?: string, extra?: unknown) => {
        const redirected = HUNE_ROUTES.settings.redirects?.includes(
          "about:preferences",
        );
        if (!pane || pane === "paneGeneral" || redirected) {
          const section = pane && redirected ? settingsSection(pane) : "";
          win.switchToTabHavingURI?.(
            pageFor("settings") + (section ? `#${section}` : ""),
            true,
          );
        } else {
          original(pane, extra);
        }
      };
    }

    onCleanup(() => {
      globalThis.removeEventListener("keydown", onKey, true);
      globalThis.removeEventListener("SetURI", onSetURI, true);
      keysBack();
      if (hook && organizer) hook.showPlacesOrganizer = organizer;
      if (original) win.openPreferences = original;
    });
  }
}
