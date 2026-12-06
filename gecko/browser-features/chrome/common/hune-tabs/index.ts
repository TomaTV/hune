/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Tabs in Hune:
// - Folders (Firefox's tab groups) put their tabs to sleep when folded:
//   folding a folder unloads its tabs, unfolding shows them asleep, and each
//   wakes when opened. Pref hune.tabs.folderSleep = false turns it off.
// - Pinned tabs are the Essentials: shown in every space, as tiles at the
//   top of the sidebar under "New tab", with no heading (redesign T2).
// - A new folder moves above the loose tabs: the sidebar lists folders,
//   then tabs (redesign T2).
// - Sleeping tabs are greyed (CSS in hune/chrome/theme/sidebar.css).

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { tabsToSleep } from "./sleep.ts";
import { folderTarget } from "./folders.ts";
import { FOLDER_SLEEP_PREF, type TabLike } from "./types.ts";

type Group = Element & { tabs?: TabLike[] };

type StripTab = TabLike & {
  pinned: boolean;
  hidden: boolean;
  group?: Element | null;
};

interface BrowserWindow {
  gBrowser?: {
    tabs: StripTab[];
    tabContainer: EventTarget;
    explicitUnloadTabs?(tabs: TabLike[]): void | Promise<void>;
    moveTabTo?(element: Element, options: { tabIndex: number }): void;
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

    // A folder the user makes moves above the loose tabs (not one restored
    // with the session: its place was chosen before).
    const onFolder = (e: Event) => {
      const group = e.target as Element;
      setTimeout(() => {
        try {
          const index = folderTarget(
            gb.tabs.map((t) => ({
              pinned: t.pinned,
              hidden: t.hidden,
              group: t.group?.id ?? null,
            })),
            group.id,
          );
          if (index >= 0 && group.isConnected) {
            gb.moveTabTo?.(group, { tabIndex: index });
          }
        } catch (err) {
          console.error("[HuneTabs] folder order", err);
        }
      }, 0);
    };
    gb.tabContainer.addEventListener("TabGroupCreateByUser", onFolder);

    onCleanup(() => {
      gb.tabContainer.removeEventListener("TabGroupCollapse", onCollapse);
      gb.tabContainer.removeEventListener("TabGroupCreateByUser", onFolder);
    });
  }
}
