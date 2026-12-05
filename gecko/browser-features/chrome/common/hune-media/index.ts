/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Videos and spaces (bugs-coeur B7, Thomas's decision of 2026-12-05):
// - switching tab leaves a video alone; Settings > Tabs can turn on
//   Firefox's picture-in-picture on tab switch (off by default, pref
//   media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled);
// - switching space pauses the videos playing in the tabs of the space
//   left, on by default (hune.media.pauseVideosOnSpaceSwitch). Sound alone
//   (music) keeps playing, and so does a video in picture-in-picture.
// Every frame of those tabs is asked through the HuneMedia actor pair
// (hune/chrome/actors), which pauses its playing <video> elements. Gecko is
// not changed.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { pausesSpaceTab } from "./policy.ts";
import {
  ACTOR_CHILD,
  ACTOR_NAME,
  ACTOR_PARENT,
  type MediaActor,
  type MediaTab,
  PAUSE_ON_SPACE_PREF,
  SPACE_ATTR,
  SPACE_CHANGED_TOPIC,
} from "./types.ts";

function registerActor(): void {
  try {
    ChromeUtils.registerWindowActor(ACTOR_NAME, {
      parent: { esModuleURI: ACTOR_PARENT },
      child: { esModuleURI: ACTOR_CHILD },
      // Videos are often in frames (a player embedded in an article).
      allFrames: true,
      // Web pages need this since Firefox 154. The child only pauses videos
      // when the parent asks; it reports a count.
      safeForUntrustedWebProcess: true,
    });
  } catch (e) {
    if ((e as { name?: string }).name !== "NotSupportedError") {
      console.error("[HuneMedia] actor", e);
    }
  }
}

/** Pauses the playing videos in every frame of the tab. */
async function pauseVideos(tab: MediaTab): Promise<number> {
  const contexts =
    tab.linkedBrowser?.browsingContext?.getAllBrowsingContextsInSubtree() ??
      [];
  let paused = 0;
  for (const context of contexts) {
    try {
      const actor = context.currentWindowGlobal?.getActor(ACTOR_NAME) as
        | MediaActor
        | undefined;
      if (actor) paused += await actor.pauseVideos();
    } catch (_) {
      // A frame that is navigating or closing has nothing to pause.
    }
  }
  return paused;
}

@noraComponent(import.meta.hot)
export default class HuneMedia extends NoraComponentBase {
  init(): void {
    registerActor();
    const win = globalThis as unknown as Window & {
      gBrowser?: { tabs: MediaTab[] };
      workspacesFuncs?: { getSelectedWorkspaceID(): string };
    };
    const selected = () => {
      try {
        return win.workspacesFuncs?.getSelectedWorkspaceID() ?? "";
      } catch (_) {
        return "";
      }
    };
    let current = "";
    // Every window hears every space change: only the window whose space
    // became the new one acts, on the space it showed before.
    const observer = {
      observe(_subject: unknown, _topic: string, newSpace: string) {
        if (selected() !== newSpace) return;
        const left = current;
        current = newSpace;
        if (!left || left === newSpace) return;
        const enabled = Services.prefs.getBoolPref(PAUSE_ON_SPACE_PREF, true);
        for (const tab of win.gBrowser?.tabs ?? []) {
          const go = pausesSpaceTab({
            enabled,
            inLeftSpace: tab.getAttribute(SPACE_ATTR) === left,
            pictureInPicture: !!tab.pictureinpicture,
          });
          if (go) {
            pauseVideos(tab).catch((e) => console.error("[HuneMedia]", e));
          }
        }
      },
    };
    // The space shown at start, once the spaces service is up.
    const remember = () => {
      if (!current) current = selected();
    };
    win.addEventListener("floorp-workspace-container-ready", remember);
    remember();
    Services.obs.addObserver(observer, SPACE_CHANGED_TOPIC);
    onCleanup(() => {
      Services.obs.removeObserver(observer, SPACE_CHANGED_TOPIC);
      win.removeEventListener("floorp-workspace-container-ready", remember);
    });
  }
}
