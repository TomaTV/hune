/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Zoom on a spot of any page, like a phone or a touchpad: Ctrl+Alt+wheel
// where the pointer is (a touchpad pinch does the same, Gecko handles it),
// or "Zoom here" in the page's context menu. The page is enlarged in
// place, not laid out again; the wheel then moves around it. Escape or
// Ctrl+0 goes back to 100 %, as does a click on the level shown at the
// bottom of the page. The work is done in the page by HuneZoomChild.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import {
  ACTOR_CHILD,
  ACTOR_NAME,
  ACTOR_PARENT,
  MENU_ITEM_ID,
  PILL_ID,
  SCALE_EVENT,
} from "./types.ts";
import { tr } from "../hune-theme/locale.ts";

const XHTML = "http://www.w3.org/1999/xhtml";

interface ZoomActor {
  reset(): void;
  here(): void;
}
type ContentBrowser = XULElement & {
  browsingContext?: {
    currentWindowGlobal?: { getActor(name: string): ZoomActor } | null;
  } | null;
};

interface BrowserWindow {
  gBrowser?: { selectedBrowser: ContentBrowser; tabContainer: EventTarget };
}

function registerActor(): void {
  try {
    ChromeUtils.registerWindowActor(ACTOR_NAME, {
      parent: { esModuleURI: ACTOR_PARENT },
      child: {
        esModuleURI: ACTOR_CHILD,
        events: {
          wheel: { capture: true },
          keydown: { capture: true },
          contextmenu: { capture: true },
          pageshow: {},
        },
      },
      // Web pages need this since Firefox 154. The child only reports the
      // zoom level; the parent only asks it to zoom or reset.
      safeForUntrustedWebProcess: true,
    });
  } catch (e) {
    if ((e as { name?: string }).name !== "NotSupportedError") {
      console.error("[HuneZoom] actor", e);
    }
  }
}

function actorOf(browser: ContentBrowser | undefined): ZoomActor | null {
  try {
    return browser?.browsingContext?.currentWindowGlobal?.getActor(
      ACTOR_NAME,
    ) ?? null;
  } catch (_) {
    return null;
  }
}

@noraComponent(import.meta.hot)
export default class HuneZoom extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow & Window;
    const doc = document;
    registerActor();

    const scales = new WeakMap<Element, number>();
    const pill = doc.createElementNS(XHTML, "button") as HTMLButtonElement;
    pill.id = PILL_ID;
    pill.hidden = true;
    doc.body?.append(pill);

    const show = () => {
      const browser = win.gBrowser?.selectedBrowser;
      const scale = browser ? scales.get(browser) ?? 1 : 1;
      if (!browser || scale <= 1.005) {
        pill.hidden = true;
        return;
      }
      const r = browser.getBoundingClientRect();
      pill.textContent = `${Math.round(scale * 100)} %`;
      pill.title = tr("Back to 100 % (Escape)");
      pill.style.left = `${r.left + r.width / 2}px`;
      pill.style.top = `${r.bottom - 52}px`;
      pill.hidden = false;
    };

    const onScale = (e: Event) => {
      const { scale, browser } = (e as CustomEvent).detail ?? {};
      if (!browser) return;
      scales.set(browser, scale);
      show();
    };
    win.addEventListener(SCALE_EVENT, onScale);
    win.gBrowser?.tabContainer.addEventListener("TabSelect", show);
    win.addEventListener("resize", show);
    pill.addEventListener("click", () => {
      actorOf(win.gBrowser?.selectedBrowser)?.reset();
    });

    // "Zoom here" in the page's context menu: twice the level, centred on
    // where the menu was opened.
    const menu = doc.getElementById("contentAreaContextMenu");
    const item = doc.createXULElement("menuitem");
    item.id = MENU_ITEM_ID;
    item.setAttribute("label", tr("Zoom here"));
    item.addEventListener("command", () => {
      actorOf(win.gBrowser?.selectedBrowser)?.here();
    });
    const anchor = doc.getElementById("context-sep-selectall") ??
      doc.getElementById("inspect-separator");
    if (anchor) anchor.before(item);
    else menu?.append(item);
    // Only on the page itself: not on a link, an image, a field or a
    // selection, whose menus are long enough.
    const onShowing = (e: Event) => {
      if (e.target !== menu) return;
      const ctx = (win as unknown as {
        gContextMenu?: {
          onLink?: boolean;
          onImage?: boolean;
          onVideo?: boolean;
          onTextInput?: boolean;
          isContentSelected?: boolean;
        };
      }).gContextMenu;
      item.hidden = !!(ctx?.onLink || ctx?.onImage || ctx?.onVideo ||
        ctx?.onTextInput || ctx?.isContentSelected);
    };
    menu?.addEventListener("popupshowing", onShowing);

    onCleanup(() => {
      win.removeEventListener(SCALE_EVENT, onScale);
      win.gBrowser?.tabContainer.removeEventListener("TabSelect", show);
      win.removeEventListener("resize", show);
      menu?.removeEventListener("popupshowing", onShowing);
      item.remove();
      pill.remove();
    });
  }
}
