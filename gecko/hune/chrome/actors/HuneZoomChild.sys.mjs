// SPDX-License-Identifier: MPL-2.0
//
// Zoom on a spot of the page, in the page: Ctrl+Alt+wheel (or a touchpad
// pinch, which Gecko does by itself) enlarges the page where the pointer
// is, like a phone: the page is not laid out again, the text stays sharp,
// the wheel then moves around the enlarged page. Escape or Ctrl+0 goes
// back to 100 %. The window shows the level (hune-zoom feature).

import {
  anchoredOffset,
  clampScale,
  MIN_SCALE,
  wheelScale,
} from "resource://hune-actors/HuneZoomMath.sys.mjs";

export class HuneZoomChild extends JSWindowActorChild {
  handleEvent(e) {
    switch (e.type) {
      case "wheel":
        return this.onWheel(e);
      case "keydown":
        return this.onKey(e);
      case "contextmenu":
        this.menuAt = { x: e.clientX, y: e.clientY };
        return undefined;
      case "pageshow":
        return this.watch();
      default:
        return undefined;
    }
  }

  receiveMessage(message) {
    if (message.name === "HuneZoom:Reset") this.zoomTo(MIN_SCALE);
    if (message.name === "HuneZoom:Here") {
      const win = this.contentWindow;
      const at = this.menuAt ?? {
        x: (win?.innerWidth ?? 0) / 2,
        y: (win?.innerHeight ?? 0) / 2,
      };
      this.zoomTo(clampScale((win?.visualViewport?.scale ?? 1) * 2), at);
    }
    return null;
  }

  /** A pinch changes the scale without us: the window is told. */
  watch() {
    const vv = this.contentWindow?.visualViewport;
    if (!vv || this.watched === vv) return;
    this.watched = vv;
    vv.addEventListener("resize", () => this.report());
    this.report();
  }

  report() {
    const scale = this.contentWindow?.visualViewport?.scale ?? 1;
    // A new page has a new actor: its first scale is always sent, or the
    // window would keep the old page's (a "200 %" pill over a page at 100 %).
    if (
      this.lastScale !== undefined && Math.abs(scale - this.lastScale) < 0.005
    ) return;
    this.lastScale = scale;
    try {
      this.sendAsyncMessage("HuneZoom:Scale", { scale });
    } catch (_) {
      // The page is going away.
    }
  }

  /** Zooms to `scale`, keeping the page point under `at` (client px). */
  zoomTo(scale, at) {
    const win = this.contentWindow;
    const vv = win?.visualViewport;
    const utils = win?.windowUtils;
    if (!vv || !utils) return;
    const before = vv.scale;
    const x = at?.x ?? vv.width / 2;
    const y = at?.y ?? vv.height / 2;
    // The point under the pointer, in page coordinates, and where it is
    // on screen within the page's box.
    const pageX = win.scrollX + x;
    const pageY = win.scrollY + y;
    const screenX = (pageX - vv.pageLeft) * before;
    const screenY = (pageY - vv.pageTop) * before;
    utils.setResolutionAndScaleTo(scale);
    const to = anchoredOffset(pageX, pageY, screenX, screenY, scale);
    utils.scrollToVisual(
      to.x,
      to.y,
      utils.UPDATE_MAIN_THREAD ?? utils.UPDATE_TYPE_MAIN_THREAD ?? 1,
      utils.SCROLL_MODE_INSTANT ?? 0,
    );
    this.report();
  }

  onWheel(e) {
    if (!e.ctrlKey || !e.altKey || e.shiftKey || e.metaKey) return;
    if (!e.deltaY) return;
    e.preventDefault();
    e.stopPropagation();
    const vv = this.contentWindow?.visualViewport;
    if (!vv) return;
    this.zoomTo(wheelScale(vv.scale, e.deltaY, e.deltaMode), {
      x: e.clientX,
      y: e.clientY,
    });
  }

  onKey(e) {
    const vv = this.contentWindow?.visualViewport;
    if (!vv || vv.scale <= 1.001) return;
    const reset = (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.metaKey) ||
      ((e.ctrlKey || e.metaKey) && e.key === "0");
    if (!reset) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
    }
    this.zoomTo(MIN_SCALE);
  }
}
