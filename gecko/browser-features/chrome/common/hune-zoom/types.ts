/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const ACTOR_NAME = "HuneZoom";
export const ACTOR_PARENT = "resource://hune-actors/HuneZoomParent.sys.mjs";
export const ACTOR_CHILD = "resource://hune-actors/HuneZoomChild.sys.mjs";
/** Sent by the actor parent to the window: { scale, browser }. */
export const SCALE_EVENT = "HuneZoomScale";
/** The level shown over the page while it is zoomed (click: back to 100 %). */
export const PILL_ID = "hune-zoom-pill";
/** The page context menu entry. */
export const MENU_ITEM_ID = "hune-context-zoom";
