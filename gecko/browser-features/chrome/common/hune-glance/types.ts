/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** On the window's root while a Glance is shown. */
export const GLANCE_ATTR = "hune-glance";
/** The layer that holds the Glance card. */
export const GLANCE_ID = "hune-glance-layer";
/** The actor pair (hune/chrome/actors). */
export const ACTOR_NAME = "HuneGlance";
export const ACTOR_PARENT = "resource://hune-actors/HuneGlanceParent.sys.mjs";
export const ACTOR_CHILD = "resource://hune-actors/HuneGlanceChild.sys.mjs";

/** What the page sends when a link is clicked with the Glance modifier. */
export interface GlanceRequest {
  url: string;
  principal: nsIPrincipal;
}
