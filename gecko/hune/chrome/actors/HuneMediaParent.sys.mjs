// SPDX-License-Identifier: MPL-2.0
//
// The window's side of "pause videos when the user leaves their space": asks
// the frame to pause its playing videos; answers how many it paused.

export class HuneMediaParent extends JSWindowActorParent {
  pauseVideos() {
    return this.sendQuery("HuneMedia:PauseVideos");
  }
}
