/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Everything the space theme reads or writes about spaces, through the API
// of hune-spaces (redesign T2, hune-spaces/api.ts): the current space, its
// name, its icon, and its theme, kept in the space's look.

import {
  addSpaceMenuItem,
  currentSpaceId,
  listSpaces,
  onSpacesChanged,
  readLooks,
  setSpaceLook,
} from "../hune-spaces/api.ts";
import { ICONS } from "../hune-spaces/looks.ts";
import { fromFlat, toFlat } from "./model.ts";
import type { SpaceTheme } from "./types.ts";

export { addSpaceMenuItem, currentSpaceId, ICONS, onSpacesChanged };

export function spaceName(id: string): string {
  return listSpaces().find((s) => s.id === id)?.name ?? "";
}

export function spaceExists(id: string): boolean {
  return listSpaces().some((s) => s.id === id);
}

/** The space's icon and look colour (the defaults when it has no look). */
export function spaceLook(id: string): { icon: string; color: string } {
  const look = listSpaces().find((s) => s.id === id)?.look;
  return { icon: look?.icon ?? "gust", color: look?.color ?? "dusk" };
}

/** Each space's theme, for the spaces that have one. */
export function readThemes(): Record<string, SpaceTheme> {
  const out: Record<string, SpaceTheme> = {};
  for (const [id, look] of Object.entries(readLooks())) {
    const theme = fromFlat(look.theme);
    if (theme) out[id] = theme;
  }
  return out;
}

/** Keeps a space's theme; null removes it. */
export function setSpaceTheme(id: string, theme: SpaceTheme | null): void {
  setSpaceLook(id, { theme: theme ? toFlat(theme) : null });
}

/** Sets the space's icon (and its look colour, if it had no look yet). */
export function setSpaceIcon(id: string, icon: string, color: string): void {
  const had = id in readLooks();
  setSpaceLook(id, had ? { icon } : { icon, color });
}
