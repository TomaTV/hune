/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const ACTOR_NAME = "HuneMedia";
export const ACTOR_PARENT = "resource://hune-actors/HuneMediaParent.sys.mjs";
export const ACTOR_CHILD = "resource://hune-actors/HuneMediaChild.sys.mjs";
/** True: media keeps playing in a tab the user left (Settings > Tabs). */
export const KEEP_PLAYING_PREF = "hune.media.keepPlayingInBackground";
/** How long after the switch the left tab is looked at (split view check). */
export const SETTLE_MS = 300;

export interface MediaActor {
  pause(): Promise<number>;
}

export type MediaTab = XULElement & {
  selected?: boolean;
  closing?: boolean;
  pictureinpicture?: boolean;
  linkedBrowser?: {
    browsingContext?: {
      getAllBrowsingContextsInSubtree(): Array<{
        currentWindowGlobal?: { getActor(name: string): MediaActor } | null;
      }>;
    } | null;
  };
};
