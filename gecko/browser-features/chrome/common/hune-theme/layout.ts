/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's layout (G5) on top of Firefox's vertical tabs: a quiet top bar
// (applied once per profile, so later customisation is kept) and
// "Today" / "Earlier" headings in the tab list.

import { dayGroups } from "./controller.ts";
import { LAYOUT_PREF, LAYOUT_VERSION } from "./types.ts";

const { CustomizableUI } = ChromeUtils.importESModule(
  "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
);

/** Top bar items the Servo prototype does not have. */
const REMOVED_FROM_TOP_BAR = [
  "fxa-toolbar-menu-button", // Firefox accounts are off (G2)
  "alltabs-button", // the sidebar lists every tab
  "profile-manager-button", // in the main menu
  "undo-closed-tab", // Ctrl+Shift+T and the tab context menu
];

/**
 * Applies the default top bar once per profile (versioned). Floorp adds its
 * own buttons asynchronously after CustomizableUI is ready, so this waits
 * for that, then a little more, before moving anything.
 */
export async function applyDefaultToolbar(
  wait: (ms: number) => Promise<void>,
): Promise<void> {
  if (Services.prefs.getIntPref(LAYOUT_PREF, 0) >= LAYOUT_VERSION) return;
  await (CustomizableUI.readyPromise ?? Promise.resolve());
  await wait(3000);
  if (Services.prefs.getIntPref(LAYOUT_PREF, 0) >= LAYOUT_VERSION) return;
  for (const id of REMOVED_FROM_TOP_BAR) {
    try {
      if (CustomizableUI.getPlacementOfWidget(id)) {
        CustomizableUI.removeWidgetFromArea(id);
      }
    } catch (e) {
      console.error("[HuneTheme] could not move", id, e);
    }
  }
  Services.prefs.setIntPref(LAYOUT_PREF, LAYOUT_VERSION);
}

interface TabLike extends Element {
  lastAccessed: number;
  pinned: boolean;
  hidden: boolean;
  selected: boolean;
}

/** Marks the first tab of each day group with its heading. */
export function labelTabGroups(tabs: TabLike[], now = Date.now()): void {
  const visible = tabs.filter((t) => !t.pinned && !t.hidden);
  const groups = dayGroups(
    visible.map((t) => (t.selected ? now : t.lastAccessed || now)),
    now,
  );
  visible.forEach((tab, i) => {
    const label = groups[i];
    if (label) tab.setAttribute("hune-group", label);
    else tab.removeAttribute("hune-group");
  });
  for (const tab of tabs) {
    if (tab.pinned || tab.hidden) tab.removeAttribute("hune-group");
  }
}
