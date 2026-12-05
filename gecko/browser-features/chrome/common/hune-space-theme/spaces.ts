/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Everything the space theme reads or writes about spaces, in one place:
// the current space, its name, its icon and look colour. Spaces belong to
// hune-spaces (redesign T2); this file only uses what it exports
// (looks.ts) and Floorp's workspace store, so when T2's API changes, only
// this file follows.

import {
  selectedWorkspaceID,
  workspacesDataStore,
} from "../workspaces/data/data.ts";
import {
  ICONS,
  LOOKS_PREF,
  parseLooks,
  type SpaceLook,
} from "../hune-spaces/looks.ts";

export { ICONS };

export function currentSpace(): string | null {
  return selectedWorkspaceID() ?? null;
}

export function spaceName(id: string): string {
  const data = workspacesDataStore.data as unknown as Map<
    string,
    { name: string }
  >;
  return data.get(id)?.name ?? "";
}

export function spaceExists(id: string): boolean {
  return (workspacesDataStore.order as string[]).includes(id);
}

function readLooks(): Record<string, SpaceLook> {
  return parseLooks(Services.prefs.getStringPref(LOOKS_PREF, "{}"));
}

/** The space's look (icon, colour), if it was given one. */
export function spaceLook(id: string): SpaceLook | undefined {
  return readLooks()[id];
}

/** Sets the space's icon; a space without a look gets one in `color`. */
export function setSpaceIcon(id: string, icon: string, color: string): void {
  if (!(icon in ICONS)) return;
  const looks = readLooks();
  const old = looks[id];
  looks[id] = {
    icon,
    color: old?.color ?? color,
    purpose: old?.purpose ?? "other",
  };
  Services.prefs.setStringPref(LOOKS_PREF, JSON.stringify(looks));
}
