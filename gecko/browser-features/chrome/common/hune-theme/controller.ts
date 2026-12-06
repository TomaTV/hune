/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { HuneTheme, HuneThemeMode } from "./types.ts";

/** Reads a pref value as a theme mode; anything unknown means "system". */
export function parseMode(value: unknown): HuneThemeMode {
  return value === "day" || value === "night" ? value : "system";
}

/** The theme to draw for a mode and the system's colour scheme. */
export function resolveTheme(
  mode: HuneThemeMode,
  systemDark: boolean,
): HuneTheme {
  if (mode === "system") return systemDark ? "night" : "day";
  return mode;
}

/** Next mode for the manual switch: system → day → night → system. */
export function nextMode(mode: HuneThemeMode): HuneThemeMode {
  return mode === "system" ? "day" : mode === "day" ? "night" : "system";
}

/** Whether a key event is the compact mode shortcut (Ctrl+B). */
export function isCompactShortcut(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey &&
    e.key.toLowerCase() === "b";
}

/** Start of the local day containing `time`. */
function dayStart(time: number): number {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Group headings for a list of tab access times, in list order: "Today" on
 * the first tab used today, "Earlier" on the first older tab that follows a
 * today group (or starts the list), empty string elsewhere.
 */
export function dayGroups(times: number[], now: number): string[] {
  const today = dayStart(now);
  let previous = "";
  return times.map((time) => {
    const group = time >= today ? "Today" : "Earlier";
    const heading = group === previous ? "" : group;
    previous = group;
    return heading;
  });
}

/**
 * Which tabs fold under "Earlier": tabs last used before today that are
 * asleep, not in a folder and not the tab in use. A folder keeps its own
 * tabs; a tab that wakes up comes back to the list.
 */
export function earlierSleepers(
  tabs: {
    time: number;
    asleep: boolean;
    inFolder: boolean;
    selected: boolean;
  }[],
  now: number,
): boolean[] {
  const today = dayStart(now);
  return tabs.map((t) =>
    t.time < today && t.asleep && !t.inFolder && !t.selected
  );
}

/** Whether a key event is the command palette shortcut (Ctrl+K). */
export function isPaletteShortcut(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey &&
    e.key.toLowerCase() === "k";
}

/** The compact mode's kind; anything unknown is the full one. */
export function parseCompactMode(value: unknown): "full" | "top" | "left" {
  return value === "top" || value === "left" ? value : "full";
}

/** Default length, in ms, of the layout motion (hune.ui.animationMs). */
export const ANIMATION_DEFAULT_MS = 240;

/** The lengths offered: instant, fast, default, soft. */
export const ANIMATION_STEPS = [0, 160, 240, 320];

/**
 * The motion's length in ms, one of ANIMATION_STEPS (the nearest one, the
 * shorter on a tie); anything that is not a number is the default.
 */
export function parseAnimationMs(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return ANIMATION_DEFAULT_MS;
  }
  return ANIMATION_STEPS.reduce((best, step) =>
    Math.abs(step - value) < Math.abs(best - value) ? step : best
  );
}

/** The three compact choices of the layout menu. */
export type CompactChoice = "off" | "sidebar" | "all";

/** The layout menu's choice for the compact prefs. */
export function compactChoice(enabled: boolean, mode: unknown): CompactChoice {
  if (!enabled) return "off";
  return parseCompactMode(mode) === "left" ? "sidebar" : "all";
}

/**
 * The compact prefs for a layout menu choice. "off" keeps the mode, so
 * Ctrl+B brings back the last one.
 */
export function compactPrefs(
  choice: CompactChoice,
  mode: unknown,
): { enabled: boolean; mode: "full" | "top" | "left" } {
  if (choice === "off") return { enabled: false, mode: parseCompactMode(mode) };
  return { enabled: true, mode: choice === "sidebar" ? "left" : "full" };
}

/** Where the address field sits: on top (default) or at the sidebar's head. */
export function parseUrlbarPosition(value: unknown): "top" | "sidebar" {
  return value === "sidebar" ? "sidebar" : "top";
}

/** The top bar's mode, used only while the address is in the sidebar. */
export function parseTopbarMode(
  value: unknown,
): "normal" | "reduced" | "hidden" {
  return value === "reduced" || value === "hidden" ? value : "normal";
}

/** Top bar buttons that move to the sidebar's head when the top bar hides. */
export const TOP_BAR_BUTTONS = [
  "sidebar-button",
  "back-button",
  "forward-button",
  "stop-reload-button",
  "PanelUI-menu-button",
];

/**
 * What the sidebar's head holds, top to bottom: the top bar's buttons when
 * it is hidden, then the address field when it is in the sidebar.
 */
export function sidebarHead(
  position: unknown,
  topbar: unknown,
): { buttons: string[]; urlbar: boolean } {
  if (parseUrlbarPosition(position) !== "sidebar") {
    return { buttons: [], urlbar: false };
  }
  return {
    buttons: parseTopbarMode(topbar) === "hidden" ? [...TOP_BAR_BUTTONS] : [],
    urlbar: true,
  };
}

/**
 * Firefox's Ctrl+1 to Ctrl+8 and Ctrl+9 keys, which go to spaces in Hune:
 * the space number each one stands for.
 */
export const SPACE_NUMBER_KEYS: Record<string, number> = {
  key_selectTab1: 1,
  key_selectTab2: 2,
  key_selectTab3: 3,
  key_selectTab4: 4,
  key_selectTab5: 5,
  key_selectTab6: 6,
  key_selectTab7: 7,
  key_selectTab8: 8,
  key_selectLastTab: 9,
};

/**
 * The space a Ctrl+digit key goes to, as an index in the space list, or -1
 * when there is no such space or only one space: the key then keeps
 * Firefox's meaning (that tab).
 */
export function spaceIndexForKey(keyId: string, count: number): number {
  const n = SPACE_NUMBER_KEYS[keyId];
  return n && count > 1 && n <= count ? n - 1 : -1;
}

/** Length of the layout motion in ms: 0, 160, 240 (default) or 320. */
export const ANIMATION_MS_PREF = "hune.ui.animationMs";

/** The shortcut shown for the space at `index` (Ctrl+1 to Ctrl+9). */
export function spaceShortcut(index: number, mac = false): string {
  return index >= 0 && index < 9 ? `${mac ? "⌘" : "Ctrl+"}${index + 1}` : "";
}
