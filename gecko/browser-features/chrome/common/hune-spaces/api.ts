/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What other features use of the spaces (redesign T2, design/refonte/PLAN.md
// "Rules that keep the tasks apart"): the space theme panel (T12) reads and
// writes each space's icon and look, adds its entry to the space's menu and
// learns when spaces change; the library and memory pages (T5, T7) read the
// spaces; T5 puts a running download at the bottom of the sidebar. Nothing
// here draws the space bar (index.ts does).

import { createEffect, createRoot } from "solid-js";
import {
  selectedWorkspaceID,
  workspacesDataStore,
} from "../workspaces/data/data.ts";
import { enabled } from "../workspaces/data/config.ts";
import {
  lookOf,
  type LookPatch,
  LOOKS_PREF,
  mergeLook,
  parseLooks,
  type SpaceLook,
} from "./looks.ts";

/** On: the space bar shows each space's icon instead of its dot. */
export const SPACE_ICONS_PREF = "hune.spaces.icons";

/** The element at the bottom of the sidebar, above the space bar. */
export const SIDEBAR_SLOT_ID = "hune-sidebar-slot";

export interface SpaceInfo {
  id: string;
  name: string;
  selected: boolean;
  look: SpaceLook;
}

/** Every space's look, as kept in hune.spaces.looks. */
export function readLooks(): Record<string, SpaceLook> {
  return parseLooks(Services.prefs.getStringPref(LOOKS_PREF, "{}"));
}

/** Keeps one space's look. */
export function saveLook(id: string, look: SpaceLook): void {
  const looks = readLooks();
  looks[id] = look;
  Services.prefs.setStringPref(LOOKS_PREF, JSON.stringify(looks));
}

/** The spaces of this window, in the space bar's order. */
export function listSpaces(): SpaceInfo[] {
  if (!enabled()) return [];
  const current = selectedWorkspaceID();
  const looks = readLooks();
  const data = workspacesDataStore.data as unknown as Map<
    string,
    { name: string }
  >;
  const out: SpaceInfo[] = [];
  for (const id of workspacesDataStore.order) {
    const ws = data.get(id);
    if (ws) {
      out.push({
        id,
        name: ws.name,
        selected: id === current,
        look: lookOf(looks, id),
      });
    }
  }
  return out;
}

/** The current space's id, or null when spaces are off. */
export function currentSpaceId(): string | null {
  return enabled() ? selectedWorkspaceID() ?? null : null;
}

export { type LookPatch, mergeLook } from "./looks.ts";
export type { SpaceLook, SpaceTheme } from "./looks.ts";

/** Changes a space's look; returns it, or null for an unknown space. */
export function setSpaceLook(id: string, patch: LookPatch): SpaceLook | null {
  if (!(workspacesDataStore.order as readonly string[]).includes(id)) {
    return null;
  }
  const next = mergeLook(lookOf(readLooks(), id), patch);
  saveLook(id, next);
  return next;
}

/**
 * Calls `fn` now and each time a space is added, removed, renamed, chosen
 * or given another look. Returns the function that stops it.
 */
export function onSpacesChanged(fn: () => void): () => void {
  const observer = { observe: () => fn() };
  Services.prefs.addObserver(LOOKS_PREF, observer);
  const dispose = createRoot((dispose) => {
    createEffect(() => {
      // Read what the list depends on, so the effect follows it.
      enabled();
      selectedWorkspaceID();
      void workspacesDataStore.order.length;
      void workspacesDataStore.data;
      fn();
    });
    return dispose;
  });
  return () => {
    Services.prefs.removeObserver(LOOKS_PREF, observer);
    dispose();
  };
}

/** An entry another feature adds to the space's right-click menu. */
export interface SpaceMenuItem {
  id: string;
  label: () => string;
  run: (spaceId: string) => void;
}

const menuItems: SpaceMenuItem[] = [];

/** Adds an entry to the space's menu; returns the function that removes it. */
export function addSpaceMenuItem(item: SpaceMenuItem): () => void {
  menuItems.push(item);
  return () => {
    const i = menuItems.indexOf(item);
    if (i >= 0) menuItems.splice(i, 1);
  };
}

/** The entries added by other features, in the order they were added. */
export function spaceMenuItems(): readonly SpaceMenuItem[] {
  return menuItems;
}

/**
 * The element at the bottom of the sidebar, above the space bar, where
 * another feature may put a row (T5: the running download). Empty, it
 * takes no room.
 */
export function sidebarSlot(doc: Document): Element | null {
  return doc.getElementById(SIDEBAR_SLOT_ID);
}
