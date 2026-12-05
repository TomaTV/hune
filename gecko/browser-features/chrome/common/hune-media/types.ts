/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const ACTOR_NAME = "HuneMedia";
export const ACTOR_PARENT = "resource://hune-actors/HuneMediaParent.sys.mjs";
export const ACTOR_CHILD = "resource://hune-actors/HuneMediaChild.sys.mjs";
/** True (default): videos pause in the space the user leaves (Settings > Tabs). */
export const PAUSE_ON_SPACE_PREF = "hune.media.pauseVideosOnSpaceSwitch";
/** Notified by the spaces service with the new space's id. */
export const SPACE_CHANGED_TOPIC = "floorp.workspaces.changed";
/** The tab attribute holding its space's id. */
export const SPACE_ATTR = "floorpWorkspaceId";

export interface MediaActor {
  pauseVideos(): Promise<number>;
}

export type MediaTab = XULElement & {
  pictureinpicture?: boolean;
  linkedBrowser?: {
    browsingContext?: {
      getAllBrowsingContextsInSubtree(): Array<{
        currentWindowGlobal?: { getActor(name: string): MediaActor } | null;
      }>;
    } | null;
  };
};
