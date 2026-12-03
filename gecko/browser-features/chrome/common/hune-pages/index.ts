/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's own pages (G9): `hune://settings`, `hune://config` and the others
// typed in the address bar open their about: page, and "Settings" in the
// menu opens Hune's settings (about:settings) instead of Firefox's. Firefox's
// full preferences stay at about:preferences ("All settings"). History and
// bookmarks (shortcuts, menus, Library) open Hune's pages, about:history
// and about:bookmarks, instead of Firefox's sidebar panels and Library.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { huneToAbout, libraryShortcut } from "./url.ts";

type OpenPreferences = (pane?: string, extra?: unknown) => void;

type ShowOrganizer = (item?: string | string[]) => void;

interface BrowserWindow {
  PlacesCommandHook?: { showPlacesOrganizer?: ShowOrganizer };
  gURLBar?: { inputField?: HTMLInputElement; value: string };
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
      win.gURLBar.value = target;
      win.gURLBar.inputField?.blur();
      win.gBrowser?.selectedBrowser?.focus();
    };
    globalThis.addEventListener("keydown", onKey, true);

    // Ctrl+H, Ctrl+Shift+H, Ctrl+B, Ctrl+Shift+O: Hune's pages.
    const onLibraryKey = (e: KeyboardEvent) => {
      const page = libraryShortcut(e);
      if (!page) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      win.switchToTabHavingURI?.(page, true);
    };
    globalThis.addEventListener("keydown", onLibraryKey, true);

    // Menus that open the Library window ("Manage history", "Manage
    // bookmarks", "Show all downloads").
    const hook = win.PlacesCommandHook;
    const organizer = hook?.showPlacesOrganizer;
    if (hook && organizer) {
      hook.showPlacesOrganizer = (item?: string | string[]) => {
        const name = Array.isArray(item) ? item[0] : item;
        win.switchToTabHavingURI?.(
          name === "History"
            ? "about:history"
            : name === "Downloads"
            ? "about:downloads"
            : "about:bookmarks",
          true,
        );
      };
    }

    // Menu > Settings (openPreferences() without a pane) opens Hune's page;
    // calls that ask for a precise pane keep Firefox's.
    const original = win.openPreferences;
    if (original && win.switchToTabHavingURI) {
      win.openPreferences = (pane?: string, extra?: unknown) => {
        if (!pane || pane === "paneGeneral") {
          win.switchToTabHavingURI?.("about:settings", true);
        } else {
          original(pane, extra);
        }
      };
    }

    onCleanup(() => {
      globalThis.removeEventListener("keydown", onKey, true);
      globalThis.removeEventListener("keydown", onLibraryKey, true);
      if (hook && organizer) hook.showPlacesOrganizer = organizer;
      if (original) win.openPreferences = original;
    });
  }
}
