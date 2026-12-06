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
// Opening the panel (panel.ts), never from a left click on the space's
// name (that goes to the next space):
//   "Theme and background…" in the space's right-click menu
//   (addSpaceMenuItem of hune-spaces/api.ts);
//   window event "hune-space-theme-open" (detail: a space id, or nothing
//   for the current space), for Settings, which dispatches it on the
//   browser window as the welcome tour does.
//
// Each theme and icon is kept in the space's look, through the API of
// hune-spaces (spaces.ts). Private windows keep their own night violet.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { createEffect, createRoot, createSignal, onCleanup } from "solid-js";
import Workspaces from "../workspaces/index.ts";
import { tr } from "../hune-theme/locale.ts";
import {
  CSS_VARS,
  cssVars,
  defaultTheme,
  lookColorOf,
  resolve,
} from "./model.ts";
import { openPanel, type Panel, PANEL_ID } from "./panel.ts";
import {
  addSpaceMenuItem,
  currentSpaceId,
  onSpacesChanged,
  readThemes,
  setSpaceIcon,
  setSpaceTheme,
  spaceExists,
  spaceLook,
  spaceName,
} from "./spaces.ts";
import type { Mode } from "./types.ts";

export const OPEN_EVENT = "hune-space-theme-open";
const UI_SHEET = "chrome://hune-pages/content/ui.css";
const MENU_ITEM_ID = "hune-space-theme-menuitem";
const ATTR = "hune-space-theme";
const FOLLOW_ATTR = "hune-space-follow";
/** Set while the panel is open: changes show without the cross-fade. */
const EDITING_ATTR = "hune-space-theme-editing";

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
    const stopWatching = onSpacesChanged(() => setThemes(readThemes()));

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
        const id = currentSpaceId();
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
      let id = currentSpaceId();
      if (wanted && wanted !== id && spaceExists(wanted)) {
        const service = Workspaces.getCtx(window);
        if (!service?.isWorkspaceID(wanted)) return;
        service.changeWorkspace(wanted);
        id = wanted;
      }
      if (!id) return;
      panel?.close();
      const look = spaceLook(id);
      const start = readThemes()[id] ?? defaultTheme(look.color);
      panelSpace = id;
      const space = id;
      panel = openPanel(document, {
        name: spaceName(space),
        icon: look.icon,
        theme: start,
        mode,
        onChange: (theme) => setSpaceTheme(space, theme),
        onIcon: (icon) => {
          const theme = readThemes()[space] ?? start;
          setSpaceIcon(space, icon, lookColorOf(theme));
        },
        onReset: () => {
          setSpaceTheme(space, null);
          return defaultTheme(spaceLook(space).color);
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

    // "Theme and background…" in the space's right-click menu.
    const removeMenuItem = addSpaceMenuItem({
      id: MENU_ITEM_ID,
      label: () => tr("Theme and background…"),
      run: (space) => open(space),
    });

    onCleanup(() => {
      dispose();
      stopWatching();
      removeMenuItem();
      modeObserver.disconnect();
      globalThis.removeEventListener("DOMContentLoaded", onPageLoad, true);
      globalThis.removeEventListener(OPEN_EVENT, onOpen);
      document.getElementById(PANEL_ID)?.remove();
      paintRoot(root, null, false);
      root.removeAttribute(ATTR);
      root.removeAttribute(EDITING_ATTR);
    });
  }
}
