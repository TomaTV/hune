// SPDX-License-Identifier: MPL-2.0
//
// The page's side of "pause videos when the user leaves their space"
// (browser-features/chrome/common/hune-media): pauses the videos of this
// frame that are playing. Sound alone (music) keeps playing.

import { pausesOnSpaceLeave } from "resource://hune-actors/HuneMediaCore.mjs";

export class HuneMediaChild extends JSWindowActorChild {
  receiveMessage(message) {
    if (message.name !== "HuneMedia:PauseVideos") return 0;
    let paused = 0;
    for (const media of this.document?.querySelectorAll("video") ?? []) {
      if (!pausesOnSpaceLeave(media)) continue;
      try {
        media.pause();
        paused++;
      } catch (_) { /* a page may forbid it; the others still pause */ }
    }
    return paused;
  }
}
