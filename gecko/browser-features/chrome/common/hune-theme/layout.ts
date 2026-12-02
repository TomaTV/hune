/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's layout (G5) on top of Firefox's vertical tabs: a quiet top bar
// (applied once per profile, so later customisation is kept) and
// "Today" / "Earlier" headings in the tab list.

import { dayGroups } from "./controller.ts";
import { huneLang, tr } from "./locale.ts";
import {
  LAYOUT_PREF,
  LAYOUT_VERSION,
  SPACES_BUTTON,
  SPACES_BUTTON_PREF,
} from "./types.ts";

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

/**
 * Floorp places its workspace button in the top bar on a later start than
 * the first, so the once-per-profile pass above misses it. Hune shows spaces
 * at the bottom of the sidebar instead: remove the button the first time it
 * shows up, once, so a user who puts it back keeps it.
 */
export async function removeSpacesTopBarButton(
  wait: (ms: number) => Promise<void>,
): Promise<void> {
  if (Services.prefs.getBoolPref(SPACES_BUTTON_PREF, false)) return;
  await (CustomizableUI.readyPromise ?? Promise.resolve());
  await wait(3000);
  try {
    if (CustomizableUI.getPlacementOfWidget(SPACES_BUTTON)) {
      CustomizableUI.removeWidgetFromArea(SPACES_BUTTON);
      Services.prefs.setBoolPref(SPACES_BUTTON_PREF, true);
    }
  } catch (e) {
    console.error("[HuneTheme] could not move", SPACES_BUTTON, e);
  }
}

interface TabLike extends Element {
  lastAccessed: number;
  pinned: boolean;
  hidden: boolean;
  selected: boolean;
}

/** Marks the first tab of each day group with its heading. */
export function labelTabGroups(tabs: TabLike[], now = Date.now()): void {
  const lang = huneLang();
  const visible = tabs.filter((t) => !t.pinned && !t.hidden);
  const groups = dayGroups(
    visible.map((t) => (t.selected ? now : t.lastAccessed || now)),
    now,
  );
  visible.forEach((tab, i) => {
    const label = groups[i] && tr(groups[i], lang);
    if (label) tab.setAttribute("hune-group", label);
    else tab.removeAttribute("hune-group");
  });
  for (const tab of tabs) {
    if (tab.pinned || tab.hidden) tab.removeAttribute("hune-group");
  }
}
