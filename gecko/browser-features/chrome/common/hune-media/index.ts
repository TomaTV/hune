/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A video or a sound playing in a tab pauses when the user switches to
// another tab (bugs-coeur B7), unless it is in picture-in-picture, the tab
// is still on screen (split view) or Settings > Tabs "Keep videos playing
// in other tabs" is on. Every frame of the left tab is asked through the
// HuneMedia actor pair (hune/chrome/actors), which pauses the <video> and
// <audio> elements playing with sound. Gecko is not changed: a sound made
// without such an element (Web Audio alone) keeps playing.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { pausesTab } from "./policy.ts";
import {
  ACTOR_CHILD,
  ACTOR_NAME,
  ACTOR_PARENT,
  KEEP_PLAYING_PREF,
  type MediaActor,
  type MediaTab,
  SETTLE_MS,
} from "./types.ts";

function registerActor(): void {
  try {
    ChromeUtils.registerWindowActor(ACTOR_NAME, {
      parent: { esModuleURI: ACTOR_PARENT },
      child: { esModuleURI: ACTOR_CHILD },
      // Videos are often in frames (a player embedded in an article).
      allFrames: true,
      // Web pages need this since Firefox 154. The child only pauses media
      // when the parent asks; it reports a count.
      safeForUntrustedWebProcess: true,
    });
  } catch (e) {
    if ((e as { name?: string }).name !== "NotSupportedError") {
      console.error("[HuneMedia] actor", e);
    }
  }
}

/** Pauses what plays with sound in every frame of the tab. */
async function pauseTab(tab: MediaTab): Promise<number> {
  const contexts =
    tab.linkedBrowser?.browsingContext?.getAllBrowsingContextsInSubtree() ??
      [];
  let paused = 0;
  for (const context of contexts) {
    try {
      const actor = context.currentWindowGlobal?.getActor(ACTOR_NAME) as
        | MediaActor
        | undefined;
      if (actor) paused += await actor.pause();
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
      gBrowser?: {
        tabContainer: EventTarget;
        activeSplitView?: { tabs: MediaTab[] } | null;
      };
    };
    const timers = new Set<number>();
    const onSelect = (e: Event) => {
      const left = (e as CustomEvent).detail?.previousTab as
        | MediaTab
        | undefined;
      if (!left || Services.prefs.getBoolPref(KEEP_PLAYING_PREF, false)) {
        return;
      }
      // A moment later, once the split view (if any) follows the new tab:
      // a pane of the split on screen keeps playing.
      const timer = win.setTimeout(() => {
        timers.delete(timer);
        const go = pausesTab({
          keepPlaying: Services.prefs.getBoolPref(KEEP_PLAYING_PREF, false),
          pictureInPicture: !!left.pictureinpicture,
          stillShown: !!left.selected ||
            !!win.gBrowser?.activeSplitView?.tabs?.includes(left),
          gone: !left.isConnected || !!left.closing,
        });
        if (!go) return;
        pauseTab(left).catch((err) => console.error("[HuneMedia]", err));
      }, SETTLE_MS);
      timers.add(timer);
    };
    win.gBrowser?.tabContainer.addEventListener("TabSelect", onSelect);
    onCleanup(() => {
      win.gBrowser?.tabContainer.removeEventListener("TabSelect", onSelect);
      for (const t of timers) win.clearTimeout(t);
    });
  }
}
