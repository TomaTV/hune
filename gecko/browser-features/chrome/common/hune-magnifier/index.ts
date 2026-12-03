/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The magnifier: a round lens that follows the pointer over any page and
// shows the part under it enlarged, drawn again by Gecko at the larger size
// (sharp text, not stretched pixels). Ctrl+Alt+M, "Magnifier" in the main
// menu or "Magnify here" in the page's context menu start it; the wheel or
// + and - change the zoom (kept for next time); Escape or a click ends it.
// The page is not changed and nothing leaves the window: Gecko draws the
// region the lens needs, the page only says how far it is scrolled.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { clampZoom, sourceRect, wheelZoom } from "./lens.ts";
import {
  ACTOR_CHILD,
  ACTOR_NAME,
  ACTOR_PARENT,
  DEFAULT_ZOOM,
  LAYER_ID,
  LENS_SIZE,
  MAGNIFIER_ATTR,
  MENU_ITEM_ID,
  ZOOM_PREF,
} from "./types.ts";
import { MAGNIFIER_EVENT } from "../hune-theme/appmenu.ts";
import { tr } from "../hune-theme/locale.ts";

const XHTML = "http://www.w3.org/1999/xhtml";

type ContentBrowser = XULElement & {
  fullZoom?: number;
  browsingContext?: {
    currentWindowGlobal?: {
      drawSnapshot(
        rect: DOMRect | null,
        scale: number,
        background: string,
      ): Promise<ImageBitmap>;
      getActor(name: string): { scroll(): Promise<{ x: number; y: number }> };
    } | null;
  } | null;
};

interface BrowserWindow {
  gBrowser?: {
    selectedBrowser: ContentBrowser;
    tabContainer: EventTarget;
    activeSplitView?: { tabs: { linkedBrowser: ContentBrowser }[] } | null;
  };
}

function registerActor(): void {
  try {
    ChromeUtils.registerWindowActor(ACTOR_NAME, {
      parent: { esModuleURI: ACTOR_PARENT },
      child: { esModuleURI: ACTOR_CHILD },
      // Web pages need this since Firefox 154; the child only reports the
      // page's scroll position.
      safeForUntrustedWebProcess: true,
    });
  } catch (e) {
    // Already registered by another window.
    if ((e as { name?: string }).name !== "NotSupportedError") {
      console.error("[HuneMagnifier] actor", e);
    }
  }
}

@noraComponent(import.meta.hot)
export default class HuneMagnifier extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow & Window;
    const doc = document;
    const root = doc.documentElement;
    registerActor();

    const layer = doc.createElementNS(XHTML, "div") as HTMLDivElement;
    layer.id = LAYER_ID;
    const lens = doc.createElementNS(XHTML, "div") as HTMLDivElement;
    lens.className = "hune-lens";
    const canvas = doc.createElementNS(XHTML, "canvas") as HTMLCanvasElement;
    const badge = doc.createElementNS(XHTML, "span") as HTMLSpanElement;
    badge.className = "hune-lens-zoom";
    lens.append(canvas, badge);
    layer.append(lens);
    doc.body?.append(layer);

    let on = false;
    let zoom = clampZoom(
      Number.parseFloat(
        Services.prefs.getStringPref(ZOOM_PREF, String(DEFAULT_ZOOM)),
      ),
    );
    const pointer = { x: 0, y: 0 };
    let busy = false;
    let again = false;
    let refresh = 0;
    let badgeTimer = 0;

    const panels = () => doc.getElementById("tabbrowser-tabpanels");

    /** The page under the pointer (one of several in a split view). The
     *  hidden tabs' pages keep the same box, so only shown ones count. */
    const browserAt = (x: number, y: number): ContentBrowser | null => {
      const gb = win.gBrowser;
      if (!gb) return null;
      const shown = gb.activeSplitView?.tabs.map((t) => t.linkedBrowser) ??
        [gb.selectedBrowser];
      for (const b of shown) {
        const r = b.getBoundingClientRect();
        if (
          r.width && r.height && x >= r.left && x < r.right && y >= r.top &&
          y < r.bottom
        ) return b as ContentBrowser;
      }
      return null;
    };

    const showZoom = () => {
      badge.textContent = `${zoom.toFixed(zoom % 1 ? 1 : 0)}×`;
      lens.setAttribute("show-zoom", "true");
      win.clearTimeout(badgeTimer);
      badgeTimer = win.setTimeout(() => lens.removeAttribute("show-zoom"), 900);
    };

    const draw = async () => {
      if (!on) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        const box = layer.getBoundingClientRect();
        lens.style.left = `${pointer.x - box.left - LENS_SIZE / 2}px`;
        lens.style.top = `${pointer.y - box.top - LENS_SIZE / 2}px`;
        const browser = browserAt(pointer.x, pointer.y);
        const global = browser?.browsingContext?.currentWindowGlobal;
        lens.hidden = !browser || !global;
        if (!browser || !global) return;
        const r = browser.getBoundingClientRect();
        const full = browser.fullZoom || 1;
        let scroll = { x: 0, y: 0 };
        try {
          scroll = await global.getActor(ACTOR_NAME).scroll();
        } catch (_) {
          // A page without the actor (Hune's own pages): drawn unscrolled.
        }
        const src = sourceRect(
          (pointer.x - r.left) / full,
          (pointer.y - r.top) / full,
          LENS_SIZE / full,
          zoom,
          { width: r.width / full, height: r.height / full },
        );
        const ratio = win.devicePixelRatio || 1;
        const bitmap = await global.drawSnapshot(
          new DOMRect(
            src.x + scroll.x,
            src.y + scroll.y,
            src.width,
            src.height,
          ),
          zoom * full * ratio,
          "rgb(255,255,255)",
        );
        const px = Math.round(LENS_SIZE * ratio);
        if (canvas.width !== px) {
          canvas.width = px;
          canvas.height = px;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, px, px);
          ctx.drawImage(bitmap, 0, 0, px, px);
        }
        bitmap.close?.();
      } catch (e) {
        console.error("[HuneMagnifier] draw", e);
      } finally {
        busy = false;
        if (again && on) {
          again = false;
          win.requestAnimationFrame(() => void draw());
        }
      }
    };

    const place = () => {
      const r = panels()?.getBoundingClientRect();
      if (!r) return;
      Object.assign(layer.style, {
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });
    };

    const start = (x?: number, y?: number) => {
      if (on) return;
      const selected = win.gBrowser?.selectedBrowser;
      const r = selected?.getBoundingClientRect();
      if (!r || !r.width) return;
      on = true;
      root.setAttribute(MAGNIFIER_ATTR, "true");
      place();
      pointer.x = x ?? r.left + r.width / 2;
      pointer.y = y ?? r.top + r.height / 2;
      showZoom();
      void draw();
      // Pages move (video, animations, loading): redrawn a few times a second.
      refresh = win.setInterval(() => void draw(), 250);
    };

    const stop = () => {
      if (!on) return;
      on = false;
      root.removeAttribute(MAGNIFIER_ATTR);
      win.clearInterval(refresh);
    };

    const setZoom = (next: number) => {
      zoom = clampZoom(next);
      Services.prefs.setStringPref(ZOOM_PREF, String(zoom));
      showZoom();
      void draw();
    };

    layer.addEventListener("mousemove", (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      void draw();
    });
    layer.addEventListener("wheel", (e) => {
      e.preventDefault();
      setZoom(wheelZoom(zoom, e.deltaY));
    }, { passive: false });
    layer.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      stop();
    });

    const onKey = (e: KeyboardEvent) => {
      // Ctrl+Alt+M (Ctrl+Alt+Z is Floorp's zen mode). AltGr, which some
      // keyboards report as Ctrl+Alt, types characters and is left alone.
      const combo = (e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey &&
        e.code === "KeyM" && !e.getModifierState("AltGraph");
      if (combo) {
        e.preventDefault();
        e.stopPropagation();
        if (on) stop();
        else start();
        return;
      }
      if (!on) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        stop();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom(wheelZoom(zoom, -1));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom(wheelZoom(zoom, 1));
      }
    };
    win.addEventListener("keydown", onKey, true);

    const onAsk = () => start();
    win.addEventListener(MAGNIFIER_EVENT, onAsk);
    const onResize = () => on && place();
    win.addEventListener("resize", onResize);
    const onSelect = () => stop();
    win.gBrowser?.tabContainer.addEventListener("TabSelect", onSelect);

    // "Magnify here" in the page's context menu, starting where it opened.
    const menu = doc.getElementById("contentAreaContextMenu");
    const item = doc.createXULElement("menuitem");
    item.id = MENU_ITEM_ID;
    item.setAttribute("label", tr("Magnify here"));
    let menuAt: { x: number; y: number } | null = null;
    item.addEventListener("command", () => {
      const at = menuAt;
      win.setTimeout(() => start(at?.x, at?.y), 120);
    });
    const anchor = doc.getElementById("context-sep-selectall") ??
      doc.getElementById("inspect-separator");
    if (anchor) anchor.before(item);
    else menu?.append(item);
    const onMenu = (e: Event) => {
      if (e.target !== menu) return;
      const shown = menu as unknown as {
        getOuterScreenRect?(): DOMRect;
      };
      const rect = shown.getOuterScreenRect?.();
      const screen = win as unknown as {
        mozInnerScreenX: number;
        mozInnerScreenY: number;
      };
      menuAt = rect
        ? {
          x: rect.left - screen.mozInnerScreenX,
          y: rect.top - screen.mozInnerScreenY,
        }
        : null;
    };
    menu?.addEventListener("popupshown", onMenu);

    onCleanup(() => {
      stop();
      win.removeEventListener("keydown", onKey, true);
      win.removeEventListener(MAGNIFIER_EVENT, onAsk);
      win.removeEventListener("resize", onResize);
      win.gBrowser?.tabContainer.removeEventListener("TabSelect", onSelect);
      menu?.removeEventListener("popupshown", onMenu);
      item.remove();
      layer.remove();
    });
  }
}
