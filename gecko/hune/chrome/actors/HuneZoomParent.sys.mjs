// SPDX-License-Identifier: MPL-2.0
//
// The window's side of the zoom on a spot: passes the page's zoom level to
// the window (which shows it) and the window's requests to the page.

export class HuneZoomParent extends JSWindowActorParent {
  receiveMessage(message) {
    if (message.name !== "HuneZoom:Scale") return;
    const win = this.browsingContext.topChromeWindow;
    const browser = this.browsingContext.top?.embedderElement;
    win?.dispatchEvent(
      new win.CustomEvent("HuneZoomScale", {
        detail: { scale: message.data?.scale ?? 1, browser },
      }),
    );
  }

  reset() {
    this.sendAsyncMessage("HuneZoom:Reset");
  }

  here() {
    this.sendAsyncMessage("HuneZoom:Here");
  }
}
