/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Set on the window's root while the magnifier is on. */
export const MAGNIFIER_ATTR = "hune-magnifier";
/** The layer over the pages that holds the lens. */
export const LAYER_ID = "hune-magnifier-layer";
/** The page context menu entry. */
export const MENU_ITEM_ID = "hune-context-magnifier";
/** Last zoom chosen, kept for the next time. */
export const ZOOM_PREF = "hune.magnifier.zoom";

export const MIN_ZOOM = 1.5;
export const MAX_ZOOM = 8;
export const DEFAULT_ZOOM = 2.5;
/** Lens diameter in CSS pixels. */
export const LENS_SIZE = 280;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const ACTOR_NAME = "HuneMagnifier";
export const ACTOR_PARENT =
  "resource://hune-actors/HuneMagnifierParent.sys.mjs";
export const ACTOR_CHILD = "resource://hune-actors/HuneMagnifierChild.sys.mjs";
