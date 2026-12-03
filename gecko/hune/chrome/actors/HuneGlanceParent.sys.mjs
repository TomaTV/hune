// SPDX-License-Identifier: MPL-2.0
//
// Glance, in the window: passes the link's address, and the page's
// principal to load it with, to the window that holds the page.

export class HuneGlanceParent extends JSWindowActorParent {
  receiveMessage(message) {
    if (message.name !== "HuneGlance:Open") return;
    try {
      this.#open(message);
    } catch (e) {
      console.error("[HuneGlance]", e);
    }
  }

  // The page's process is not trusted: only an http(s) address is taken
  // from it, and it loads with the principal the parent knows for the page.
  #open(message) {
    const url = String(message.data?.url ?? "");
    if (!/^https?:/i.test(url)) return;
    const browser = this.browsingContext.top.embedderElement;
    const win = this.browsingContext.topChromeWindow;
    if (!win) return;
    win.dispatchEvent(
      new win.CustomEvent("HuneGlance", {
        detail: {
          url,
          principal: this.manager.documentPrincipal,
          from: browser,
        },
      }),
    );
  }
}
