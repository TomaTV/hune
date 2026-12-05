// SPDX-License-Identifier: MPL-2.0
//
// The window's side of "pause media when the user leaves the tab": asks the
// frame to pause what plays with sound; answers how many it paused.

export class HuneMediaParent extends JSWindowActorParent {
  pause() {
    return this.sendQuery("HuneMedia:Pause");
  }
}
