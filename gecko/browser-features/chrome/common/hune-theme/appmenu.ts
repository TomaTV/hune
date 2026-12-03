/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The menu at the top right is Hune's settings menu: Settings and the
// theme first, then the places (history, bookmarks, downloads, passwords,
// extensions, memory, import), then what acts on the page (zoom, find,
// reader view, translate, print), then help and quit. Firefox's main menu is reused: its
// entries are put in that order and the others are hidden (hune.css, "main
// menu"), so Firefox's code keeps working. The menu is built from a
// template the first time it opens, so this is done then.

import { nextMode, parseMode } from "./controller.ts";
import { tr } from "./locale.ts";
import { MODE_LABEL, THEME_MODE_PREF } from "./types.ts";

const MAIN_VIEW = "appMenu-mainView";
const THEME_ITEM = "hune-appmenu-theme";
const MEMORY_ITEM = "hune-appmenu-memory";
const IMPORT_ITEM = "hune-appmenu-import";
const READER_ITEM = "hune-appmenu-reader";

/** The order of the menu; "-" is a separator. Ids not listed are hidden. */
export const MENU_ORDER = [
  "appMenu-settings-button",
  THEME_ITEM,
  "-",
  "appMenu-history-button",
  "appMenu-bookmarks-button",
  "appMenu-downloads-button",
  "appMenu-passwords-button",
  "appMenu-extensions-themes-button",
  MEMORY_ITEM,
  IMPORT_ITEM,
  "-",
  "appMenu-zoom-controls",
  "appMenu-find-button2",
  READER_ITEM,
  "appMenu-translate-button",
  "appMenu-print-button2",
  "-",
  "appMenu-help-button2",
  "appMenu-quit-button2",
];

type OpenTab = (url: string) => void;

function button(doc: Document, id: string, label: string): Element {
  const b = doc.createXULElement("toolbarbutton");
  b.id = id;
  b.className = "subviewbutton";
  b.setAttribute("label", label);
  return b;
}

/** Puts the main menu in Hune's order; returns the function that undoes it. */
export function huneAppMenu(doc: Document, openTab: OpenTab): () => void {
  const themeLabel = () => {
    const mode = parseMode(
      Services.prefs.getStringPref(THEME_MODE_PREF, "system"),
    );
    return tr(MODE_LABEL[mode]);
  };

  const make = (id: string): Element | null => {
    if (id === THEME_ITEM) {
      const theme = button(doc, THEME_ITEM, themeLabel());
      // Stays open: the change is seen at once and can be clicked again.
      theme.setAttribute("closemenu", "none");
      theme.addEventListener("command", () => {
        const mode = parseMode(
          Services.prefs.getStringPref(THEME_MODE_PREF, "system"),
        );
        Services.prefs.setStringPref(THEME_MODE_PREF, nextMode(mode));
        theme.setAttribute("label", themeLabel());
      });
      return theme;
    }
    if (id === MEMORY_ITEM) {
      const memory = button(doc, MEMORY_ITEM, tr("Memory"));
      memory.addEventListener("command", () => openTab("about:usage"));
      return memory;
    }
    if (id === IMPORT_ITEM) {
      const item = button(doc, IMPORT_ITEM, tr("Import from another browser…"));
      item.addEventListener("command", () => openTab("about:settings#import"));
      return item;
    }
    if (id === READER_ITEM) {
      const item = button(doc, READER_ITEM, tr("Reader view"));
      // Firefox's own command, as the hidden button in the field uses.
      item.addEventListener("command", () => {
        (doc.getElementById("View:ReaderView") as
          | XULElement & {
            doCommand(): void;
          }
          | null)?.doCommand();
      });
      return item;
    }
    return null;
  };

  /** Reader view shows only when the page can be read that way. */
  const updateReader = () => {
    const item = doc.getElementById(READER_ITEM);
    if (!item) return;
    const button = doc.getElementById("reader-mode-button");
    const inReader = button?.getAttribute("readeractive") === "true";
    item.toggleAttribute("hidden", !button || button.hidden !== false);
    item.setAttribute(
      "label",
      inReader ? tr("Leave reader view") : tr("Reader view"),
    );
  };

  const fill = () => {
    const view = doc.getElementById(MAIN_VIEW);
    const body = view?.querySelector(".panel-subview-body");
    if (!body) return;
    body.setAttribute("hune-ordered", "true");
    let sep = 0;
    for (const id of MENU_ORDER) {
      let node: Element | null;
      if (id === "-") {
        const sepId = `hune-appmenu-sep-${sep++}`;
        node = doc.getElementById(sepId);
        if (!node) {
          node = doc.createXULElement("toolbarseparator");
          node.id = sepId;
        }
      } else {
        node = doc.getElementById(id) ?? make(id);
      }
      if (node) body.append(node);
    }
    doc.getElementById(THEME_ITEM)?.setAttribute("label", themeLabel());
    updateReader();
  };

  const onShowing = (e: Event) => {
    if ((e.target as Element | null)?.id === MAIN_VIEW) fill();
  };
  doc.addEventListener("ViewShowing", onShowing, true);
  fill();

  return () => {
    doc.removeEventListener("ViewShowing", onShowing, true);
    for (const id of [THEME_ITEM, MEMORY_ITEM, IMPORT_ITEM, READER_ITEM]) {
      doc.getElementById(id)?.remove();
    }
  };
}
