/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Glance: Alt+click a link (pref hune.glance.modifier) and the page opens
// in a card over the current one, which blurs. "Open in a tab" keeps it,
// Escape, the close button or a click outside drops it. Shift+click still
// opens a new window and Ctrl+click a new tab, as everywhere else.
// The click is caught in the page by the HuneGlance actor pair
// (hune/chrome/actors), registered here once for the whole browser.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import {
  ACTOR_CHILD,
  ACTOR_NAME,
  ACTOR_PARENT,
  GLANCE_ATTR,
  GLANCE_ID,
  type GlanceRequest,
} from "./types.ts";
import { tr } from "../hune-theme/locale.ts";

const HTML = "http://www.w3.org/1999/xhtml";

/** The container (userContextId) of the page a link was clicked in. */
function containerOf(principal: nsIPrincipal): number {
  try {
    return principal.originAttributes?.userContextId ?? 0;
  } catch {
    return 0;
  }
}

type SwapContent = XULElement & {
  swapDocShells(other: XULElement): void;
  webProgress: { removeProgressListener(l: unknown): void };
};

interface SwapBrowser {
  addTab(url: string, options: object): XULElement;
  removeTab(tab: XULElement): void;
  swapBrowsersAndCloseOther(ours: XULElement, other: XULElement): boolean;
}

type ContentBrowser = XULElement & {
  remoteType: string;
  currentURI: nsIURI;
  contentTitle: string;
  fixupAndLoadURIString(
    url: string,
    options: { triggeringPrincipal: nsIPrincipal },
  ): void;
  focus(): void;
};

interface BrowserWindow {
  gBrowser?: {
    addTab(
      url: string,
      options: { triggeringPrincipal: nsIPrincipal; relatedToCurrent: boolean },
    ): XULElement;
    selectedTab: XULElement;
  };
}

function registerActor(): void {
  try {
    ChromeUtils.registerWindowActor(ACTOR_NAME, {
      parent: { esModuleURI: ACTOR_PARENT },
      child: {
        esModuleURI: ACTOR_CHILD,
        events: { click: { capture: true } },
      },
      allFrames: true,
      // Web pages and local files only, not Hune's own privileged pages.
      matches: ["http://*/*", "https://*/*", "file:///*"],
      // Needed for an actor in web pages since Firefox 154. The child only
      // sends an address; the parent checks it and loads it with the
      // principal it holds for the page.
      safeForUntrustedWebProcess: true,
    });
  } catch (e) {
    // Already registered by another window.
    if ((e as { name?: string }).name !== "NotSupportedError") {
      console.error("[HuneGlance] actor", e);
    }
  }
}

@noraComponent(import.meta.hot)
export default class HuneGlance extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow & Window;
    const doc = document;
    const root = doc.documentElement;
    registerActor();

    let layer: HTMLElement | null = null;
    let browser: ContentBrowser | null = null;
    let principal: nsIPrincipal | null = null;
    let titleTimer = 0;

    const close = () => {
      win.clearInterval(titleTimer);
      root.removeAttribute(GLANCE_ATTR);
      layer?.remove();
      layer = null;
      browser = null;
      principal = null;
    };

    const keep = () => {
      const url = browser?.currentURI?.spec;
      const by = principal;
      const glance = browser;
      if (!url || !by || !win.gBrowser) {
        close();
        return;
      }
      // The page moves into a tab as it is (scroll, forms, sign-in), with
      // no new load. On failure it is loaded again in a new tab.
      const moved = glance ? moveIntoTab(glance) : null;
      close();
      if (moved) {
        win.gBrowser.selectedTab = moved;
        return;
      }
      const tab = win.gBrowser.addTab(url, {
        triggeringPrincipal: by,
        relatedToCurrent: true,
        // The tab's container (a space's own cookies), as the link's page.
        userContextId: containerOf(by),
      });
      win.gBrowser.selectedTab = tab;
    };

    /**
     * Gives the Glance's page to a new tab without loading it again.
     * Firefox swaps pages only between tabs, with its progress listeners
     * attached, so the page goes through a short-lived tab first: its
     * listener no longer matches its page, so that one removal is made
     * quiet, then Firefox's own swap hands the page to the new tab and
     * closes the short-lived one.
     */
    const moveIntoTab = (glance: ContentBrowser): XULElement | null => {
      const gb = win.gBrowser as unknown as SwapBrowser;
      const system = Services.scriptSecurityManager.getSystemPrincipal();
      const opts = {
        triggeringPrincipal: system,
        remoteType: glance.remoteType,
        skipAnimation: true,
      };
      let carrier: XULElement | null = null;
      try {
        carrier = gb.addTab("about:blank", opts);
        const cb = (carrier as XULElement & { linkedBrowser: SwapContent })
          .linkedBrowser;
        cb.swapDocShells(glance);
        const real = cb.webProgress;
        const quiet = new Proxy({}, {
          get(_t, key) {
            if (key === "removeProgressListener") {
              return (l: unknown) => {
                try {
                  real.removeProgressListener(l);
                } catch {
                  // Not attached to this page any more.
                }
              };
            }
            const v = (real as unknown as Record<string | symbol, unknown>)[
              key
            ];
            return typeof v === "function" ? v.bind(real) : v;
          },
        });
        Object.defineProperty(cb, "webProgress", {
          configurable: true,
          get: () => quiet,
        });
        const tab = gb.addTab("about:blank", {
          ...opts,
          relatedToCurrent: true,
        });
        if (!gb.swapBrowsersAndCloseOther(tab, carrier)) {
          gb.removeTab(tab);
          throw new Error("swap refused");
        }
        return tab;
      } catch (e) {
        console.error("[HuneGlance] move into a tab", e);
        if (carrier?.isConnected) gb.removeTab(carrier);
        return null;
      }
    };

    const iconButton = (kind: string, text: string, onClick: () => void) => {
      const b = doc.createElementNS(HTML, "button") as HTMLButtonElement;
      b.className = `hune-glance-${kind}`;
      b.title = text;
      b.setAttribute("aria-label", text);
      b.addEventListener("click", onClick);
      return b;
    };

    const place = () => {
      if (!layer) return;
      const box = doc.getElementById("tabbrowser-tabbox");
      const r = box?.getBoundingClientRect();
      if (!r) return;
      layer.style.left = `${r.left}px`;
      layer.style.top = `${r.top}px`;
      layer.style.width = `${r.width}px`;
      layer.style.height = `${r.height}px`;
    };

    const open = ({ url, principal: by }: GlanceRequest) => {
      if (browser) {
        principal = by;
        browser.fixupAndLoadURIString(url, { triggeringPrincipal: by });
        return;
      }
      layer = doc.createElementNS(HTML, "div") as HTMLElement;
      layer.id = GLANCE_ID;
      layer.addEventListener("mousedown", (e) => {
        if (e.target === layer) close();
      });

      const card = doc.createElementNS(HTML, "div") as HTMLElement;
      card.className = "hune-glance-card";
      const bar = doc.createElementNS(HTML, "div") as HTMLElement;
      bar.className = "hune-glance-bar";
      const title = doc.createElementNS(HTML, "span") as HTMLElement;
      title.className = "hune-glance-title";
      const keepButton = iconButton("keep", tr("Open in a tab"), keep);
      keepButton.textContent = tr("Open in a tab");
      bar.append(title, keepButton, iconButton("close", tr("Close"), close));

      const b = doc.createXULElement("browser") as ContentBrowser;
      for (
        const [k, v] of Object.entries({
          type: "content",
          remote: "true",
          maychangeremoteness: "true",
          messagemanagergroup: "browsers",
          flex: "1",
          class: "hune-glance-browser",
        })
      ) b.setAttribute(k, v);
      // The link's container (a space's own cookies and sign-ins), or the
      // page would open with the default container's cookies.
      const container = containerOf(by);
      if (container) b.setAttribute("usercontextid", String(container));
      card.append(bar, b);
      layer.append(card);
      doc.body?.append(layer);
      place();
      root.setAttribute(GLANCE_ATTR, "true");

      browser = b;
      principal = by;
      b.fixupAndLoadURIString(url, { triggeringPrincipal: by });
      b.focus();

      const showTitle = () => {
        if (!browser) return;
        let host = "";
        try {
          host = browser.currentURI.host;
        } catch {
          // An address with no host: the title alone.
        }
        title.textContent = browser.contentTitle || host || url;
      };
      showTitle();
      titleTimer = win.setInterval(showTitle, 500);
    };

    const onGlance = (e: Event) => {
      const detail = (e as CustomEvent<GlanceRequest>).detail;
      if (detail?.url && detail.principal) open(detail);
    };
    win.addEventListener("HuneGlance", onGlance);

    const onKey = (e: KeyboardEvent) => {
      if (layer && e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    win.addEventListener("keydown", onKey, true);
    win.addEventListener("resize", place);
    // The page area also moves without a window resize (compact mode,
    // sidebar, bookmarks bar).
    const tabbox = doc.getElementById("tabbrowser-tabbox");
    const boxWatch = tabbox && globalThis.ResizeObserver
      ? new globalThis.ResizeObserver(() => place())
      : null;
    if (tabbox) boxWatch?.observe(tabbox);
    // A tab switch leaves the Glance behind.
    const onSelect = () => close();
    const tabs = (win.gBrowser as unknown as { tabContainer: EventTarget })
      ?.tabContainer;
    tabs?.addEventListener("TabSelect", onSelect);

    onCleanup(() => {
      close();
      win.removeEventListener("HuneGlance", onGlance);
      win.removeEventListener("keydown", onKey, true);
      win.removeEventListener("resize", place);
      boxWatch?.disconnect();
      tabs?.removeEventListener("TabSelect", onSelect);
    });
  }
}
