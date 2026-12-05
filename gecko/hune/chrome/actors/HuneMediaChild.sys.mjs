// SPDX-License-Identifier: MPL-2.0
//
// The page's side of "pause media when the user leaves the tab"
// (browser-features/chrome/common/hune-media): pauses the <video> and
// <audio> elements of this frame that are playing with sound. Muted ones
// (a site's decorative loop) keep playing.

import { pausesOnLeave } from "resource://hune-actors/HuneMediaCore.mjs";

export class HuneMediaChild extends JSWindowActorChild {
  receiveMessage(message) {
    if (message.name !== "HuneMedia:Pause") return 0;
    let paused = 0;
    for (const media of this.document?.querySelectorAll("video, audio") ?? []) {
      if (!pausesOnLeave(media)) continue;
      try {
        media.pause();
        paused++;
      } catch (_) { /* a page may forbid it; the others still pause */ }
    }
    return paused;
  }
}
