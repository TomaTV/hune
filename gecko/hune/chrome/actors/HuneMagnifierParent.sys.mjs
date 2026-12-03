// SPDX-License-Identifier: MPL-2.0
//
// The window's side of the magnifier's actor: asks the page for its scroll
// position (see HuneMagnifierChild.sys.mjs).

export class HuneMagnifierParent extends JSWindowActorParent {
  scroll() {
    return this.sendQuery("HuneMagnifier:Scroll");
  }
}
