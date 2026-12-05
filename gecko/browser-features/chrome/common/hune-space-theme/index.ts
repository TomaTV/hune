/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Each space's own look (design/refonte/PLAN.md, T12): a plain colour or a
// gradient, frost, a glow and controls in the space's colour. The theme of
// the current space drives CSS variables on the window (--g1, --g2,
// --angle, --sp-ink, --sp-on-ink, --glow, --frost-spread, --frost-opacity;
// theme/space-theme.css) and on Hune's pages open in it. Switching space
// crossfades them within the user's animation duration.
//
// Opening the panel (panel.ts):
//   window event "hune-space-theme-open" (detail: a space id, or nothing
//   for the current space): from the space bar and from Settings, which
//   dispatch it on the browser window as the welcome tour does;
//   "Theme and background…" at the top of the space's right-click menu.
//
// Themes live in hune.spaceTheme.looks (JSON by workspace id); the icon is
// the space's look, written through spaces.ts. Private windows keep their
// own night violet.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { createEffect, createRoot, createSignal, onCleanup } from "solid-js";
import Workspaces from "../workspaces/index.ts";
import { tr } from "../hune-theme/locale.ts";
import {
  CSS_VARS,
  cssVars,
  defaultTheme,
  lookColorOf,
  parseThemes,
  resolve,
  THEMES_PREF,
  withTheme,
} from "./model.ts";
import { openPanel, type Panel, PANEL_ID } from "./panel.ts";
import {
  currentSpace,
  setSpaceIcon,
  spaceExists,
  spaceLook,
  spaceName,
} from "./spaces.ts";
import type { Mode, SpaceTheme } from "./types.ts";

export const OPEN_EVENT = "hune-space-theme-open";
const UI_SHEET = "chrome://hune-pages/content/ui.css";
const SPACE_MENU_ID = "hune-spaces-menu";
const MENU_ITEM_ID = "hune-space-theme-menuitem";
const ATTR = "hune-space-theme";
const FOLLOW_ATTR = "hune-space-follow";
/** Set while the panel is open: changes show without the cross-fade. */
const EDITING_ATTR = "hune-space-theme-editing";

function readThemes(): Record<string, SpaceTheme> {
  return parseThemes(Services.prefs.getStringPref(THEMES_PREF, "{}"));
}

function isPrivate(): boolean {
  try {
    const { PrivateBrowsingUtils } = ChromeUtils.importESModule(
      "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
    ) as { PrivateBrowsingUtils: { isWindowPrivate(w: Window): boolean } };
    return PrivateBrowsingUtils.isWindowPrivate(window);
  } catch {
    return false;
  }
}

/** A page of Hune's (system principal, about: or chrome://hune-pages). */
function isHunePage(doc: Document | null | undefined): doc is Document {
  if (!doc?.documentElement) return false;
  try {
    const uri = doc.documentURI;
    return doc.nodePrincipal.isSystemPrincipal &&
      (uri.startsWith("about:") || uri.startsWith("chrome://hune-pages/"));
  } catch {
    return false;
  }
}

type Vars = Record<string, string> | null;

function paintRoot(el: HTMLElement, vars: Vars, follow: boolean): void {
  for (const name of [...CSS_VARS, "--accent", "--on-accent"]) {
    el.style.removeProperty(name);
  }
  if (!vars) {
    el.removeAttribute(FOLLOW_ATTR);
    return;
  }
  for (const [name, value] of Object.entries(vars)) {
    el.style.setProperty(name, value);
  }
  if (follow) el.setAttribute(FOLLOW_ATTR, "true");
  else el.removeAttribute(FOLLOW_ATTR);
}

@noraComponent(import.meta.hot)
export default class HuneSpaceTheme extends NoraComponentBase {
  init(): void {
    const root = document.documentElement as HTMLElement | null;
    if (!root || isPrivate()) return;

    // The panel is built from Hune's shared components (opt-in, class="ui").
    try {
      const utils = (window as unknown as { windowUtils: nsIDOMWindowUtils })
        .windowUtils;
      utils.loadSheetUsingURIString(UI_SHEET, utils.AUTHOR_SHEET ?? 2);
    } catch (e) {
      console.error("[HuneSpaceTheme] component sheet", e);
    }

    const modeOf = (): Mode =>
      root.getAttribute("hune-theme") === "night" ? "night" : "day";
    const [mode, setMode] = createSignal<Mode>(modeOf());
    const modeObserver = new MutationObserver(() => setMode(modeOf()));
    modeObserver.observe(root, { attributeFilter: ["hune-theme"] });

    const [themes, setThemes] = createSignal(readThemes());
    const themesObserver = { observe: () => setThemes(readThemes()) };
    Services.prefs.addObserver(THEMES_PREF, themesObserver);

    /** What the window and the pages show now. */
    let current: { vars: Vars; follow: boolean } = {
      vars: null,
      follow: false,
    };

    const gb = () =>
      (globalThis as unknown as {
        gBrowser?: {
          browsers: Array<
            XULElement & {
              isRemoteBrowser: boolean;
              contentDocument: Document | null;
            }
          >;
        };
      }).gBrowser;

    const paintPage = (doc: Document) => {
      const el = doc.documentElement as HTMLElement;
      const vars = current.vars && current.follow
        ? {
          ...current.vars,
          "--accent": current.vars["--sp-ink"],
          "--on-accent": current.vars["--sp-on-ink"],
        }
        : current.vars;
      paintRoot(el, vars, current.follow);
      el.setAttribute(ATTR, current.vars ? "on" : "none");
    };
    const paintPages = () => {
      for (const b of gb()?.browsers ?? []) {
        try {
          if (!b.isRemoteBrowser && isHunePage(b.contentDocument)) {
            paintPage(b.contentDocument);
          }
        } catch { /* a browser being torn down */ }
      }
    };
    const onPageLoad = (e: Event) => {
      const doc = e.target as Document;
      if (doc === document || !isHunePage(doc)) return;
      const top = (doc.defaultView?.browsingContext as
        | { topChromeWindow?: Window | null }
        | undefined)?.topChromeWindow;
      if (top !== window) return;
      paintPage(doc);
    };
    globalThis.addEventListener("DOMContentLoaded", onPageLoad, true);

    let panel: Panel | null = null;
    let panelSpace: string | null = null;

    const dispose = createRoot((dispose) => {
      createEffect(() => {
        const id = currentSpace();
        const theme = id ? themes()[id] : undefined;
        const m = mode();
        current = theme
          ? { vars: cssVars(resolve(theme, m)), follow: theme.follow }
          : { vars: null, follow: false };
        paintRoot(root, current.vars, current.follow);
        root.setAttribute(ATTR, current.vars ? "on" : "none");
        paintPages();
        // The panel edits one space: it closes when another one is shown.
        if (panel && panelSpace !== id) panel.close();
      });
      return dispose;
    });

    const anchor = (el: HTMLElement) => {
      const bar = document.getElementById("hune-spaces");
      const r = bar && !bar.hidden ? bar.getBoundingClientRect() : null;
      el.style.removeProperty("left");
      el.style.removeProperty("right");
      if (r && r.width) {
        if (r.left + r.width / 2 < window.innerWidth / 2) {
          el.style.left = `${Math.round(r.right + 4)}px`;
        } else {
          el.style.right = `${Math.round(window.innerWidth - r.left + 4)}px`;
        }
      }
    };

    const open = (wanted?: string | null) => {
      let id = currentSpace();
      if (wanted && wanted !== id && spaceExists(wanted)) {
        const service = Workspaces.getCtx(window);
        if (!service?.isWorkspaceID(wanted)) return;
        service.changeWorkspace(wanted);
        id = wanted;
      }
      if (!id) return;
      panel?.close();
      const look = spaceLook(id);
      const saved = readThemes()[id];
      const start = saved ?? defaultTheme(look?.color);
      panelSpace = id;
      const space = id;
      panel = openPanel(document, {
        name: spaceName(space),
        icon: look?.icon ?? "gust",
        theme: start,
        mode,
        onChange: (theme) => {
          Services.prefs.setStringPref(
            THEMES_PREF,
            withTheme(
              Services.prefs.getStringPref(THEMES_PREF, "{}"),
              space,
              theme,
            ),
          );
        },
        onIcon: (icon) => {
          const theme = readThemes()[space] ?? start;
          setSpaceIcon(space, icon, lookColorOf(theme));
        },
        onReset: () => {
          Services.prefs.setStringPref(
            THEMES_PREF,
            withTheme(
              Services.prefs.getStringPref(THEMES_PREF, "{}"),
              space,
              null,
            ),
          );
          return defaultTheme(spaceLook(space)?.color);
        },
        onClose: () => {
          panel = null;
          panelSpace = null;
          root.removeAttribute(EDITING_ATTR);
        },
      });
      root.setAttribute(EDITING_ATTR, "");
      panel.element.dataset.space = space;
      anchor(panel.element);
    };

    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      open(typeof detail === "string" && detail ? detail : null);
    };
    globalThis.addEventListener(OPEN_EVENT, onOpen);

    // "Theme and background…" on top of the space's right-click menu
    // (built by hune-spaces, refilled each time it opens).
    const onPopup = (e: Event) => {
      const popup = e.target as XULElement;
      if (popup.id !== SPACE_MENU_ID) return;
      document.getElementById(MENU_ITEM_ID)?.remove();
      const item = document.createXULElement("menuitem");
      item.id = MENU_ITEM_ID;
      item.setAttribute("label", tr("Theme and background…"));
      item.addEventListener("command", () => open(null));
      popup.prepend(item);
    };
    document.addEventListener("popupshowing", onPopup, true);

    onCleanup(() => {
      dispose();
      modeObserver.disconnect();
      Services.prefs.removeObserver(THEMES_PREF, themesObserver);
      globalThis.removeEventListener("DOMContentLoaded", onPageLoad, true);
      globalThis.removeEventListener(OPEN_EVENT, onOpen);
      document.removeEventListener("popupshowing", onPopup, true);
      document.getElementById(MENU_ITEM_ID)?.remove();
      document.getElementById(PANEL_ID)?.remove();
      paintRoot(root, null, false);
      root.removeAttribute(ATTR);
      root.removeAttribute(EDITING_ATTR);
    });
  }
}
