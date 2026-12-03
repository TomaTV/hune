// SPDX-License-Identifier: MPL-2.0
//
// The magnifier, in the page: tells the window how far the page is
// scrolled, so the lens shows the part of the page under the pointer
// (browser-features/chrome/common/hune-magnifier). Nothing else is read.

export class HuneMagnifierChild extends JSWindowActorChild {
  receiveMessage(message) {
    if (message.name !== "HuneMagnifier:Scroll") return null;
    const win = this.contentWindow;
    return { x: win?.scrollX ?? 0, y: win?.scrollY ?? 0 };
  }
}
