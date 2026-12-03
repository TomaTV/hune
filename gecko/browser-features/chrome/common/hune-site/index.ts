/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The site panel (the shield in the address field) gets a Hune section
// under the site's name: the page zoom (- 110 % +, click the value to go
// back to 100 %), reader view and translation when the page allows them,
// and the permissions the site holds, each with a button to take it back.
// Reader view itself is drawn in Hune's colours (hune/chrome/theme/reader.css).

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { tr } from "../hune-theme/locale.ts";
import {
  READER_SHEET,
  SECTION_ID,
  TRUST_PANEL_ID,
  zoomPercent,
} from "./types.ts";

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const SHEET_SERVICE = "@mozilla.org/content/style-sheet-service;1";

interface Permission {
  id: string;
  state: number;
  scope: number;
}

interface SiteWindow {
  gBrowser: {
    selectedBrowser: XULElement & {
      isArticle?: boolean;
      currentURI: { spec: string };
      contentPrincipal: unknown;
    };
    contentPrincipal: unknown;
  };
  FullZoom: { enlarge(): void; reduce(): void; reset(): void };
  ZoomManager: { getZoomForBrowser(browser: unknown): number };
  SitePermissions: {
    getAllForBrowser(browser: unknown): Permission[];
    getPermissionLabel(id: string): string | null;
    getCurrentStateLabel(
      state: number,
      id: string,
      scope: number,
    ): string | null;
    removeFromPrincipal(principal: unknown, id: string, browser: unknown): void;
    SCOPE_POLICY: number;
  };
  PanelMultiView?: { hidePopup(panel: Element): void };
}

// Small original icons, 20 px grid.
const ICON = {
  reader: "M4 5h12M4 8.5h12M4 12h12M4 15.5h7",
  translate:
    "M3 5h8M7 3.5V5M5 5c.6 3 2.6 5 5 6M9.5 5c-.6 3.4-2.8 6-5.5 7.5M11 17l3-7.5 3 7.5M12.2 14.5h3.6",
};

function icon(doc: Document, d: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(SVG, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

function h<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = doc.createElementNS(XHTML, tag) as HTMLElementTagNameMap[K];
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function applyReaderSheet(on: boolean): void {
  try {
    const sss = Cc[SHEET_SERVICE].getService(Ci.nsIStyleSheetService);
    const uri = Services.io.newURI(READER_SHEET);
    const has = sss.sheetRegistered(uri, sss.USER_SHEET);
    if (on && !has) sss.loadAndRegisterSheet(uri, sss.USER_SHEET);
    if (!on && has) sss.unregisterSheet(uri, sss.USER_SHEET);
  } catch (e) {
    console.error("[HuneSite] reader sheet", e);
  }
}

@noraComponent(import.meta.hot)
export default class HuneSite extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as SiteWindow & Window;
    const doc = document;
    applyReaderSheet(true);

    const section = h(doc, "div");
    section.id = SECTION_ID;

    // Zoom
    const tools = h(doc, "div", "hune-site-tools");
    const zoom = h(doc, "div", "hune-site-zoom");
    zoom.setAttribute("role", "group");
    zoom.setAttribute("aria-label", tr("Zoom"));
    const minus = h(doc, "button", "hune-site-step", "−");
    minus.title = tr("Zoom out");
    minus.setAttribute("aria-label", tr("Zoom out"));
    const value = h(doc, "button", "hune-site-value");
    value.title = tr("Back to 100 %");
    const plus = h(doc, "button", "hune-site-step", "+");
    plus.title = tr("Zoom in");
    plus.setAttribute("aria-label", tr("Zoom in"));
    zoom.append(minus, value, plus);

    const reader = h(doc, "button", "hune-site-tool");
    const readerLabel = h(doc, "span");
    reader.append(icon(doc, ICON.reader), readerLabel);
    const translate = h(doc, "button", "hune-site-tool");
    translate.append(
      icon(doc, ICON.translate),
      h(doc, "span", "", tr("Translate")),
    );
    tools.append(zoom, reader, translate);

    // Permissions
    const permsTitle = h(doc, "p", "hune-site-title", tr("Permissions"));
    const perms = h(doc, "ul", "hune-site-perms");
    section.append(tools, permsTitle, perms);

    const browser = () => win.gBrowser.selectedBrowser;
    const isWeb = () => /^https?:/i.test(browser().currentURI.spec);
    const isReader = () => browser().currentURI.spec.startsWith("about:reader");

    const drawZoom = () => {
      const p = zoomPercent(win.ZoomManager.getZoomForBrowser(browser()));
      value.textContent = `${p} %`;
      value.dataset.default = String(p === 100);
    };

    const drawPerms = () => {
      perms.replaceChildren();
      let list: Permission[] = [];
      try {
        list = win.SitePermissions.getAllForBrowser(browser());
      } catch (e) {
        console.error("[HuneSite] permissions", e);
      }
      for (const p of list) {
        const label = win.SitePermissions.getPermissionLabel(p.id);
        if (!label) continue;
        const li = h(doc, "li");
        const name = h(doc, "span", "hune-site-perm", label);
        const state = h(
          doc,
          "span",
          "hune-site-state",
          win.SitePermissions.getCurrentStateLabel(p.state, p.id, p.scope) ??
            "",
        );
        const fixed = p.scope === win.SitePermissions.SCOPE_POLICY;
        const remove = h(doc, "button", "hune-site-remove");
        remove.hidden = fixed;
        remove.title = tr("Remove");
        remove.setAttribute("aria-label", `${tr("Remove")}: ${label}`);
        remove.addEventListener("click", () => {
          try {
            win.SitePermissions.removeFromPrincipal(
              win.gBrowser.contentPrincipal,
              p.id,
              browser(),
            );
          } catch (e) {
            console.error("[HuneSite] remove permission", e);
          }
          drawPerms();
        });
        li.append(name, state, remove);
        perms.append(li);
      }
      permsTitle.hidden = perms.children.length === 0;
      perms.hidden = perms.children.length === 0;
    };

    const draw = () => {
      drawZoom();
      const readerButton = doc.getElementById("reader-mode-button");
      const canRead = isReader() ||
        (!!browser().isArticle && !readerButton?.hidden);
      reader.hidden = !canRead;
      readerLabel.textContent = isReader()
        ? tr("Leave reader view")
        : tr("Reader view");
      const translations = doc.getElementById("translations-button");
      translate.hidden = !translations || translations.hidden;
      tools.hidden = !isWeb() && !isReader();
      drawPerms();
    };

    const closePanel = () => {
      const panel = doc.getElementById(TRUST_PANEL_ID);
      if (panel) win.PanelMultiView?.hidePopup(panel);
    };
    minus.addEventListener("click", () => {
      win.FullZoom.reduce();
      win.setTimeout(drawZoom, 50);
    });
    plus.addEventListener("click", () => {
      win.FullZoom.enlarge();
      win.setTimeout(drawZoom, 50);
    });
    value.addEventListener("click", () => {
      win.FullZoom.reset();
      win.setTimeout(drawZoom, 50);
    });
    reader.addEventListener("click", () => {
      closePanel();
      (doc.getElementById("reader-mode-button") as HTMLElement | null)?.click();
    });
    translate.addEventListener("click", () => {
      closePanel();
      (doc.getElementById("translations-button") as HTMLElement | null)
        ?.click();
    });

    // The panel's body is built the first time it opens: place the section
    // under the row with the site's name then, and redraw it each time.
    const onShowing = (e: Event) => {
      if ((e.target as Element | null)?.id !== TRUST_PANEL_ID) return;
      const row = doc.getElementById("trustpanel-header-row");
      if (row && section.previousElementSibling !== row) row.after(section);
      try {
        draw();
      } catch (err) {
        console.error("[HuneSite] draw", err);
      }
    };
    doc.addEventListener("popupshowing", onShowing, true);

    onCleanup(() => {
      doc.removeEventListener("popupshowing", onShowing, true);
      section.remove();
      // The reader sheet is shared by every window: it stays registered.
    });
  }
}
