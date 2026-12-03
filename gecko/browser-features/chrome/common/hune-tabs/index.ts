/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Tabs in Hune:
// - Folders (Firefox's tab groups) put their tabs to sleep when folded:
//   folding a folder unloads its tabs, unfolding shows them asleep, and each
//   wakes when opened. Pref hune.tabs.folderSleep = false turns it off.
// - Pinned tabs are the Essentials: shown in every space, under a heading.
// - Sleeping tabs show a small timer (CSS in hune/chrome/theme/hune.css).

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { tabsToSleep } from "./sleep.ts";
import { FOLDER_SLEEP_PREF, type TabLike } from "./types.ts";
import { tr } from "../hune-theme/locale.ts";

type Group = Element & { tabs?: TabLike[] };

interface BrowserWindow {
  gBrowser?: {
    tabContainer: EventTarget;
    explicitUnloadTabs?(tabs: TabLike[]): void | Promise<void>;
  };
}

@noraComponent(import.meta.hot)
export default class HuneTabs extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow;
    const gb = win.gBrowser;
    if (!gb) return;

    const onCollapse = (e: Event) => {
      if (!Services.prefs.getBoolPref(FOLDER_SLEEP_PREF, true)) return;
      const group = e.target as Group;
      const tabs = tabsToSleep(group.tabs ?? []);
      if (!tabs.length) return;
      Promise.resolve(gb.explicitUnloadTabs?.(tabs)).catch((err) =>
        console.error("[HuneTabs] folder sleep", err)
      );
    };
    gb.tabContainer.addEventListener("TabGroupCollapse", onCollapse);

    const essentials = document.getElementById("pinned-tabs-container");
    essentials?.setAttribute("hune-label", tr("Essentials"));

    onCleanup(() => {
      gb.tabContainer.removeEventListener("TabGroupCollapse", onCollapse);
      essentials?.removeAttribute("hune-label");
    });
  }
}
