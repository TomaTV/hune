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

type ContentBrowser = XULElement & {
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
      close();
      if (!url || !by || !win.gBrowser) return;
      const tab = win.gBrowser.addTab(url, {
        triggeringPrincipal: by,
        relatedToCurrent: true,
      });
      win.gBrowser.selectedTab = tab;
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
      tabs?.removeEventListener("TabSelect", onSelect);
    });
  }
}
