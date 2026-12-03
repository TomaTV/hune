/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The site panel (the shield in the address field) is about safety only:
// the connection, tracking protection and, in Hune's section under the
// site's name, the permissions the site holds, each with a button to take
// it back. Zoom, reader view and translation are in the main menu
// (hune-theme/appmenu.ts). Reader view itself is drawn in Hune's colours
// (hune/chrome/theme/reader.css).

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { tr } from "../hune-theme/locale.ts";
import {
  type Permission,
  permissionRows,
  READER_SHEET,
  SECTION_ID,
  TRUST_PANEL_ID,
} from "./types.ts";

const XHTML = "http://www.w3.org/1999/xhtml";
const SHEET_SERVICE = "@mozilla.org/content/style-sheet-service;1";

interface SiteWindow {
  gBrowser: {
    selectedBrowser: XULElement;
    contentPrincipal: unknown;
  };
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

function applyReaderSheet(): void {
  try {
    const sss = Cc[SHEET_SERVICE].getService(Ci.nsIStyleSheetService);
    const uri = Services.io.newURI(READER_SHEET);
    if (!sss.sheetRegistered(uri, sss.USER_SHEET)) {
      sss.loadAndRegisterSheet(uri, sss.USER_SHEET);
    }
  } catch (e) {
    console.error("[HuneSite] reader sheet", e);
  }
}

@noraComponent(import.meta.hot)
export default class HuneSite extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as SiteWindow & Window;
    const doc = document;
    applyReaderSheet();

    const section = h(doc, "div");
    section.id = SECTION_ID;
    const permsTitle = h(doc, "p", "hune-site-title", tr("Permissions"));
    const perms = h(doc, "ul", "hune-site-perms");
    section.append(permsTitle, perms);

    const browser = () => win.gBrowser.selectedBrowser;
    const sp = () => win.SitePermissions;

    const draw = () => {
      perms.replaceChildren();
      let list: Permission[] = [];
      try {
        list = sp().getAllForBrowser(browser());
      } catch (e) {
        console.error("[HuneSite] permissions", e);
      }
      const byId = new Map(list.map((p) => [p.id, p]));
      const rows = permissionRows(
        list,
        (id) => sp().getPermissionLabel(id),
        sp().SCOPE_POLICY,
      );
      for (const row of rows) {
        const p = byId.get(row.id) as Permission;
        const li = h(doc, "li");
        const name = h(doc, "span", "hune-site-perm", row.label);
        const state = h(
          doc,
          "span",
          "hune-site-state",
          sp().getCurrentStateLabel(p.state, p.id, p.scope) ?? "",
        );
        const remove = h(doc, "button", "hune-site-remove");
        remove.hidden = !row.removable;
        remove.title = tr("Remove");
        remove.setAttribute("aria-label", `${tr("Remove")}: ${row.label}`);
        remove.addEventListener("click", () => {
          try {
            sp().removeFromPrincipal(
              win.gBrowser.contentPrincipal,
              row.id,
              browser(),
            );
          } catch (e) {
            console.error("[HuneSite] remove permission", e);
          }
          draw();
        });
        li.append(name, state, remove);
        perms.append(li);
      }
      section.hidden = rows.length === 0;
    };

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
