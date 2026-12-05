/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Ctrl+T as a launcher: a new tab opens behind a blurred window and the
// address field floats in the middle, so what you type is all there is.
// Enter or a picked result loads in that tab; Escape, a click outside or
// leaving the field without going anywhere closes the tab and returns to
// the one you were on. The "+" button and the menus still open a plain new
// tab page, so an extension that replaces the new tab page keeps working.
// Pref hune.launcher.enabled = false brings back Firefox's Ctrl+T.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { isNewTabKey, isUntouched } from "./keys.ts";
import { BACKDROP_ID, LAUNCHER_ATTR, LAUNCHER_PREF } from "./types.ts";

type Tab = XULElement & {
  linkedBrowser?: {
    currentURI?: { spec: string };
    webProgress?: { isLoadingDocument: boolean };
  };
};

interface BrowserWindow {
  gBrowser?: {
    selectedTab: Tab;
    tabContainer: EventTarget;
    removeTab(tab: Tab): void;
  };
  gURLBar?: {
    focus(): void;
    select(): void;
    value: string;
    inputField?: HTMLInputElement;
    view?: { isOpen: boolean };
  };
  BrowserCommands?: { openTab(): void };
}

@noraComponent(import.meta.hot)
export default class HuneLauncher extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow & Window;
    const doc = document;
    const root = doc.documentElement;
    const mac = Services.appinfo.OS === "Darwin";

    let opened: Tab | null = null;
    let previous: Tab | null = null;
    let refocus = 0;

    const backdrop = doc.createElementNS(
      "http://www.w3.org/1999/xhtml",
      "div",
    ) as HTMLDivElement;
    backdrop.id = BACKDROP_ID;
    doc.body?.append(backdrop);

    const isOpen = () => root.hasAttribute(LAUNCHER_ATTR);

    /** Ends the launcher; the tab it opened stays (it is going somewhere). */
    const finish = () => {
      root.removeAttribute(LAUNCHER_ATTR);
      win.clearInterval(refocus);
      opened = null;
      previous = null;
    };

    /** Ends the launcher and closes its tab if nothing was opened in it. */
    const cancel = () => {
      const tab = opened;
      const back = previous;
      finish();
      if (!tab || !win.gBrowser) return;
      const browser = tab.linkedBrowser;
      if (
        isUntouched(browser?.currentURI?.spec) &&
        !browser?.webProgress?.isLoadingDocument
      ) {
        if (back?.isConnected) win.gBrowser.selectedTab = back;
        win.gBrowser.removeTab(tab);
      }
    };

    const open = () => {
      if (!win.gBrowser || !win.gURLBar || !win.BrowserCommands) return;
      previous = win.gBrowser.selectedTab;
      win.BrowserCommands.openTab();
      // No new tab (the command failed): no launcher over the old tab,
      // which cancel() could otherwise close.
      if (win.gBrowser.selectedTab === previous) {
        previous = null;
        return;
      }
      opened = win.gBrowser.selectedTab;
      root.setAttribute(LAUNCHER_ATTR, "true");
      win.gURLBar.value = "";
      win.gURLBar.focus();
      // The new tab page may take the focus once loaded: take it back for
      // the first second.
      let tries = 0;
      win.clearInterval(refocus);
      refocus = win.setInterval(() => {
        if (!isOpen() || ++tries > 10) return win.clearInterval(refocus);
        if (doc.activeElement !== win.gURLBar?.inputField) win.gURLBar?.focus();
      }, 100);
    };

    const onKey = (e: KeyboardEvent) => {
      if (isOpen() && e.key === "Escape") {
        // Escape first closes the results list, then the launcher.
        if (win.gURLBar?.view?.isOpen && win.gURLBar.value) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        cancel();
        return;
      }
      // Enter that confirms a word being composed (Japanese, Chinese,
      // Korean input) is not a go.
      if (isOpen() && e.key === "Enter" && !e.isComposing) {
        // Going somewhere: the tab stays, the window comes back.
        win.setTimeout(finish, 0);
        return;
      }
      if (!isNewTabKey(e, mac)) return;
      if (!Services.prefs.getBoolPref(LAUNCHER_PREF, true)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (isOpen()) cancel();
      open();
    };
    win.addEventListener("keydown", onKey, true);

    backdrop.addEventListener("mousedown", (e) => {
      e.preventDefault();
      cancel();
    });

    // A result picked with the mouse, or a link opened in the tab: done.
    const onLocation = () => {
      if (!isOpen() || !opened) return;
      if (!isUntouched(opened.linkedBrowser?.currentURI?.spec)) finish();
    };
    // The field lost the focus to something else (another window, a menu):
    // decide a moment later, once a pick has had time to start loading.
    const onBlur = () => {
      if (!isOpen()) return;
      win.setTimeout(() => {
        if (!isOpen()) return;
        if (doc.activeElement === win.gURLBar?.inputField) return;
        const browser = opened?.linkedBrowser;
        // The new tab page took the focus as it loaded: give it back.
        if (
          doc.activeElement === (browser as unknown as Element) &&
          isUntouched(browser?.currentURI?.spec)
        ) {
          win.gURLBar?.focus();
          return;
        }
        if (browser?.webProgress?.isLoadingDocument) return finish();
        cancel();
      }, 250);
    };
    const field = win.gURLBar?.inputField;
    field?.addEventListener("blur", onBlur);
    // The page of the empty tab asking for the focus while the launcher is
    // up (the new tab page does as it loads): the field keeps it.
    const onFocus = (e: FocusEvent) => {
      if (!isOpen() || !opened) return;
      const browser = opened.linkedBrowser as unknown as Element | undefined;
      if (e.target !== browser) return;
      if (!isUntouched(opened.linkedBrowser?.currentURI?.spec)) return;
      win.setTimeout(() => {
        if (isOpen()) win.gURLBar?.focus();
      }, 0);
    };
    win.addEventListener("focus", onFocus, true);
    // Another tab chosen (Ctrl+Tab, a click): the launcher steps aside.
    const onSelect = () => {
      if (isOpen() && win.gBrowser?.selectedTab !== opened) cancel();
    };
    win.gBrowser?.tabContainer.addEventListener("TabSelect", onSelect);
    const progress = {
      onLocationChange: onLocation,
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener"]),
    };
    (win.gBrowser as unknown as {
      addProgressListener(l: unknown): void;
      removeProgressListener(l: unknown): void;
    })?.addProgressListener(progress);

    onCleanup(() => {
      finish();
      win.removeEventListener("keydown", onKey, true);
      field?.removeEventListener("blur", onBlur);
      win.removeEventListener("focus", onFocus, true);
      win.gBrowser?.tabContainer.removeEventListener("TabSelect", onSelect);
      (win.gBrowser as unknown as {
        removeProgressListener(l: unknown): void;
      })?.removeProgressListener(progress);
      backdrop.remove();
    });
  }
}
