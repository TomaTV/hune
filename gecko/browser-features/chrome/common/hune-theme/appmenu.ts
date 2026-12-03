/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The main menu is Hune's one menu at the top right: the theme, the memory
// page and the magnifier join Firefox's entries (the entries Hune has no
// use for are hidden in hune.css, "main menu"). The menu's content is
// built from a template the first time it opens, so the entries are added
// then.

import { nextMode, parseMode } from "./controller.ts";
import { tr } from "./locale.ts";
import { MODE_LABEL, THEME_MODE_PREF } from "./types.ts";

const MAIN_VIEW = "appMenu-mainView";
const THEME_ITEM = "hune-appmenu-theme";
const MEMORY_ITEM = "hune-appmenu-memory";
const MAGNIFIER_ITEM = "hune-appmenu-magnifier";
/** Asks hune-magnifier to start (see that feature). */
export const MAGNIFIER_EVENT = "HuneMagnifier";

type OpenTab = (url: string) => void;

function button(doc: Document, id: string, label: string): Element {
  const b = doc.createXULElement("toolbarbutton");
  b.id = id;
  b.className = "subviewbutton";
  b.setAttribute("label", label);
  return b;
}

/** Adds Hune's entries to the main menu; returns the function that undoes it. */
export function huneAppMenu(doc: Document, openTab: OpenTab): () => void {
  const win = doc.defaultView as Window;

  const themeLabel = () => {
    const mode = parseMode(
      Services.prefs.getStringPref(THEME_MODE_PREF, "system"),
    );
    return tr(MODE_LABEL[mode]);
  };

  const fill = () => {
    const view = doc.getElementById(MAIN_VIEW);
    if (!view) return;
    const existing = doc.getElementById(THEME_ITEM);
    if (existing) {
      existing.setAttribute("label", themeLabel());
    } else {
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
      doc.getElementById("appMenu-settings-button")?.before(theme);
    }
    if (!doc.getElementById(MEMORY_ITEM)) {
      const memory = button(doc, MEMORY_ITEM, tr("Memory"));
      memory.addEventListener("command", () => openTab("about:usage"));
      doc.getElementById("appMenu-passwords-button")?.after(memory);
    }
    if (!doc.getElementById(MAGNIFIER_ITEM)) {
      const lens = button(doc, MAGNIFIER_ITEM, tr("Magnifier"));
      lens.setAttribute(
        "shortcut",
        Services.appinfo.OS === "Darwin" ? "⌥⌘M" : "Ctrl+Alt+M",
      );
      lens.addEventListener("command", () => {
        // After the menu has closed, so the lens sees the page.
        win.setTimeout(
          () => win.dispatchEvent(new Event(MAGNIFIER_EVENT)),
          150,
        );
      });
      doc.getElementById("appMenu-find-button2")?.after(lens);
    }
  };

  const onShowing = (e: Event) => {
    if ((e.target as Element | null)?.id === MAIN_VIEW) fill();
  };
  doc.addEventListener("ViewShowing", onShowing, true);
  fill();

  return () => {
    doc.removeEventListener("ViewShowing", onShowing, true);
    for (const id of [THEME_ITEM, MEMORY_ITEM, MAGNIFIER_ITEM]) {
      doc.getElementById(id)?.remove();
    }
  };
}
