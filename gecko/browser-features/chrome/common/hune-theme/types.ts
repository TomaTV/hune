/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Value of the hune.theme.mode pref. */
export type HuneThemeMode = "system" | "day" | "night";

/** Theme actually applied to the window. */
export type HuneTheme = "day" | "night";

export const THEME_MODE_PREF = "hune.theme.mode";
export const COMPACT_PREF = "hune.compact.enabled";
export const THEME_SHEET = "chrome://hune/content/hune.css";
export const THEME_ATTR = "hune-theme";
export const COMPACT_ATTR = "hune-compact";
/** What compact mode hides: "full" (tabs and top bar), "top" or "left". */
export const COMPACT_MODE_PREF = "hune.compact.mode";
/** Length of the layout motion in ms (0 turns it off). */
export const ANIMATION_PREF = "hune.ui.animation.duration";
export const COMPACT_MODE_ATTR = "hune-compact-mode";
export const CONTENT_SCHEME_PREF =
  "layout.css.prefers-color-scheme.content-override";
export const PAGES_SHEET = "chrome://hune/content/pages.css";
export const LAYOUT_PREF = "hune.layout.version";
export const LAYOUT_VERSION = 3;
/** Event Floorp's command palette listens to (command-palette/service.ts). */
export const PALETTE_TOGGLE_EVENT = "floorp-command-palette-toggle";
export const ONBOARDING_DONE_PREF = "hune.onboarding.done";
export const ONBOARDING_SHOWN_PREF = "hune.onboarding.shown";

/** Floorp's workspace button, replaced by the sidebar switcher. */
export const SPACES_BUTTON = "workspaces-toolbar-button";
/** Set once that button has been taken out of the top bar. */
export const SPACES_BUTTON_PREF = "hune.layout.spacesButtonRemoved";

/** A horizontal span, in CSS pixels from the window's left edge. */
export type Span = { left: number; right: number };

/** Where the address field sits: its left edge and width. */
export type UrlbarPlace = { left: number; width: number };

/** The theme switch's label for each mode (translated with tr()). */
export const MODE_LABEL: Record<string, string> = {
  system: "Theme: follows the system",
  day: "Theme: day",
  night: "Theme: night",
};

/** Old sleeping tabs (not in a folder) fold under the "Earlier" heading. */
export const FOLD_EARLIER_PREF = "hune.tabs.foldEarlier";
/** Whether that fold is closed (true) or open. */
export const EARLIER_FOLDED_PREF = "hune.tabs.earlierFolded";
