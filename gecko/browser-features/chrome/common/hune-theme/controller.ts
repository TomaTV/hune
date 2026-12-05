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

/** Default length, in ms, of the layout motion (hune.ui.animation.duration). */
export const ANIMATION_DEFAULT_MS = 220;

/** The motion's length in ms: 0 (off) to 1000; anything else is the default. */
export function parseAnimationMs(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(1000, Math.max(0, Math.round(value)))
    : ANIMATION_DEFAULT_MS;
}
