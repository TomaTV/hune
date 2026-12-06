/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The space bar at the bottom of the tab sidebar (G6, redesign T2): the
// current space's name and one dot per space in its colour, the current one
// long. Spaces are Floorp's workspaces; this only draws a Hune control on
// top of them.
//   click a dot: switch to that space (hover: its name and Ctrl+1...9)
//   click the name: the next space, at once
//   right click the name: edit the space (rename, icon, container), save a
//   snapshot of its tabs, open a saved snapshot again (tabs come back
//   asleep), and the entries other features add (api.ts)
//   "+": new space, from the space card (dialog.ts): what it is for, a
//   name, an icon, a colour, its own cookies or not
//   mouse wheel over the switcher: previous / next space
// hune.spaces.icons shows each space's icon in place of its dot. The window
// takes the colour of the current space (looks.ts): a tint of the frame,
// the glow of the sidebar, the mark of the selected tab.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { createEffect, createRoot, createSignal, onCleanup } from "solid-js";
import Workspaces from "../workspaces/index.ts";
import {
  selectedWorkspaceID,
  setWorkspacesDataStore,
  workspacesDataStore,
} from "../workspaces/data/data.ts";
import { enabled } from "../workspaces/data/config.ts";
import { tr, trCount } from "../hune-theme/locale.ts";
import { spaceShortcut } from "../hune-theme/controller.ts";
import {
  readLooks,
  saveLook,
  SIDEBAR_SLOT_ID,
  SPACE_ICONS_PREF,
  spaceMenuItems,
} from "./api.ts";
import {
  addSnapshot,
  isRestorable,
  parseStore,
  type Snapshot,
  SNAPSHOTS_PREF,
} from "./snapshots.ts";
import {
  COLORS,
  lookForPurpose,
  lookOf,
  LOOKS_PREF,
  PURPOSES,
} from "./looks.ts";
import { iconSvg, openSpaceCard } from "./dialog.ts";

function renameSpace(id: string, name: string): void {
  setWorkspacesDataStore("data", (prev) => {
    const map = new Map(prev as unknown as Map<string, { name: string }>);
    const ws = map.get(id);
    if (!ws) return prev;
    map.set(id, { ...ws, name });
    return map as unknown as typeof prev;
  });
}

const SWITCHER_ID = "hune-spaces";

interface SpaceView {
  id: string;
  name: string;
  selected: boolean;
}

function spaces(): SpaceView[] {
  const current = selectedWorkspaceID();
  const result: SpaceView[] = [];
  const data = workspacesDataStore.data as unknown as Map<
    string,
    { name: string }
  >;
  for (const id of workspacesDataStore.order) {
    const ws = data.get(id);
    if (ws) result.push({ id, name: ws.name, selected: id === current });
  }
  return result;
}

const SPACES_VERSION_PREF = "hune.spaces.version";

/**
 * First run: Floorp names the first workspace "New Space (0)" (Hune strings); Hune
 * calls it "Personal", as in the prototype. Once per profile.
 */
function nameFirstSpace(): void {
  if (Services.prefs.getIntPref(SPACES_VERSION_PREF, 0) >= 1) return;
  const order = workspacesDataStore.order;
  if (order.length === 0) return; // not loaded yet
  Services.prefs.setIntPref(SPACES_VERSION_PREF, 1);
  if (order.length !== 1) return;
  const id = order[0];
  setWorkspacesDataStore("data", (prev) => {
    const map = new Map(prev as unknown as Map<string, { name: string }>);
    const ws = map.get(id);
    if (!ws || !/\(\d+\)$/.test(ws.name)) return prev;
    map.set(id, { ...ws, name: tr("Personal") });
    return map as unknown as typeof prev;
  });
}

/** Off: new spaces share the default cookies, as in Floorp. */
const OWN_CONTAINER_PREF = "hune.spaces.ownContainer";
const CONTAINER_COLORS = ["orange", "pink", "green", "purple", "turquoise"];
/** The container colour closest to each space colour (looks.ts). */
const CONTAINER_COLOR_OF: Record<string, string> = {
  dusk: "orange",
  rose: "pink",
  ochre: "yellow",
  sage: "green",
  teal: "turquoise",
  sky: "blue",
  violet: "purple",
  ink: "toolbar",
};

/** The container (own cookies) of a space, 0 for none. */
function containerOfSpace(id: string): number {
  try {
    const data = workspacesDataStore.data as unknown as Map<
      string,
      { userContextId?: number }
    >;
    return data.get(id)?.userContextId ?? 0;
  } catch {
    return 0;
  }
}

/** Puts the new space's first, empty tab inside the space's container. */
function reopenInContainer(id: string): void {
  try {
    const data = workspacesDataStore.data as unknown as Map<
      string,
      { userContextId?: number }
    >;
    const uc = data.get(id)?.userContextId ?? 0;
    const gb = (globalThis as unknown as {
      gBrowser: {
        selectedTab: XULElement & {
          userContextId: number;
          linkedBrowser: { currentURI: { spec: string } };
        };
        addTab(url: string, opts: object): XULElement;
        removeTab(tab: XULElement): void;
      };
    }).gBrowser;
    const old = gb.selectedTab;
    const spec = old.linkedBrowser.currentURI.spec;
    if (!uc || old.userContextId === uc) return;
    if (!["about:newtab", "about:home", "about:blank"].includes(spec)) return;
    const tab = gb.addTab("about:newtab", {
      userContextId: uc,
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    gb.selectedTab = tab as typeof old;
    gb.removeTab(old);
  } catch (e) {
    console.error("[HuneSpaces] first tab", e);
  }
}

function ownContainer(id: string, wanted?: boolean, color?: string): void {
  if (!(wanted ?? Services.prefs.getBoolPref(OWN_CONTAINER_PREF, true))) return;
  try {
    Services.prefs.setBoolPref("privacy.userContext.enabled", true);
    const { ContextualIdentityService } = ChromeUtils.importESModule(
      "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
    );
    const count = workspacesDataStore.order.length;
    const data = workspacesDataStore.data as unknown as Map<
      string,
      { name: string; userContextId: number }
    >;
    const name = data.get(id)?.name ?? tr("New space");
    const identity = ContextualIdentityService.create(
      name,
      "fingerprint",
      (color && CONTAINER_COLOR_OF[color]) ||
        CONTAINER_COLORS[count % CONTAINER_COLORS.length],
    ) as { userContextId: number };
    setWorkspacesDataStore("data", (prev) => {
      const map = new Map(prev as unknown as typeof data);
      const ws = map.get(id);
      if (!ws) return prev;
      map.set(id, { ...ws, userContextId: identity.userContextId });
      return map as unknown as typeof prev;
    });
  } catch (e) {
    console.error("[HuneSpaces] container", e);
  }
}

const SPACES_SETUP_EVENT = "hune-spaces-setup";

type SpacesService = NonNullable<ReturnType<typeof Workspaces.getCtx>>;

/** Renames the first space and creates the others, skipping existing names. */
function setupSpaces(names: string[], service: SpacesService | null): void {
  if (!service || names.length === 0) return;
  const [first, ...rest] = names;
  const firstId = workspacesDataStore.order[0];
  if (firstId) {
    setWorkspacesDataStore("data", (prev) => {
      const map = new Map(prev as unknown as Map<string, { name: string }>);
      const ws = map.get(firstId);
      if (!ws) return prev;
      map.set(firstId, { ...ws, name: first });
      return map as unknown as typeof prev;
    });
  }
  // Names that match a purpose (Work, Studies...) get its look.
  const lookByName = (name: string) => {
    const n = name.trim().toLowerCase();
    const p = PURPOSES.find(([, label]) =>
      label.toLowerCase() === n || tr(label).toLowerCase() === n
    );
    return p ? lookForPurpose(p[0]) : null;
  };
  if (firstId) {
    const look = lookByName(first);
    if (look) saveLook(firstId, look);
  }
  const existing = new Set(spaces().map((s) => s.name));
  for (const name of rest) {
    if (existing.has(name)) continue;
    const id = service.createWorkspace(name);
    const look = lookByName(name);
    if (look) saveLook(id, look);
  }
  // Floorp switches to each new space; start in the first one.
  if (firstId && rest.length) service.changeWorkspace(firstId);
}

type Tab = XULElement & {
  pinned: boolean;
  label: string;
  linkedBrowser: { currentURI: { spec: string } };
};

interface TabBrowser {
  visibleTabs: Tab[];
  addTrustedTab(
    url: string,
    options: {
      createLazyBrowser: boolean;
      lazyTabTitle: string;
      inBackground: boolean;
      userContextId?: number;
    },
  ): Tab;
}

/**
 * The menu of the space's name: edit, save a snapshot, open one again.
 * Snapshots keep addresses and titles only, in the profile.
 */
function spaceMenu(edit: () => void) {
  const popup = document.createXULElement("menupopup") as XULElement & {
    openPopupAtScreen(x: number, y: number, isContext: boolean): void;
  };
  popup.id = "hune-spaces-menu";
  document.getElementById("mainPopupSet")?.append(popup);
  const gb = () => (globalThis as unknown as { gBrowser: TabBrowser }).gBrowser;

  const item = (
    label: string,
    run: () => void,
    disabled = false,
    id = "",
  ) => {
    const mi = document.createXULElement("menuitem");
    mi.setAttribute("label", label);
    if (id) mi.id = id;
    if (disabled) mi.setAttribute("disabled", "true");
    mi.addEventListener("command", run);
    return mi;
  };

  // A private window keeps nothing after it closes: no snapshot there.
  const isPrivate = () => {
    try {
      const { PrivateBrowsingUtils } = ChromeUtils.importESModule(
        "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
      ) as { PrivateBrowsingUtils: { isWindowPrivate(w: Window): boolean } };
      return PrivateBrowsingUtils.isWindowPrivate(window);
    } catch {
      return false;
    }
  };

  const save = () => {
    const id = selectedWorkspaceID();
    if (!id || isPrivate()) return;
    const tabs = gb().visibleTabs
      .filter((t) => !t.pinned)
      .map((t) => ({ url: t.linkedBrowser.currentURI.spec, title: t.label }))
      .filter((t) => isRestorable(t.url));
    const store = parseStore(Services.prefs.getStringPref(SNAPSHOTS_PREF, ""));
    Services.prefs.setStringPref(
      SNAPSHOTS_PREF,
      JSON.stringify(addSnapshot(store, id, { at: Date.now(), tabs })),
    );
  };

  const restore = (snap: Snapshot) => {
    // In the space's container, as the tabs were saved.
    const id = selectedWorkspaceID();
    const userContextId = id ? containerOfSpace(id) : 0;
    for (const t of snap.tabs) {
      gb().addTrustedTab(t.url, {
        createLazyBrowser: true,
        lazyTabTitle: t.title,
        inBackground: true,
        userContextId,
      });
    }
  };

  const fill = () => {
    const id = selectedWorkspaceID();
    const snaps = id
      ? parseStore(Services.prefs.getStringPref(SNAPSHOTS_PREF, ""))[id] ?? []
      : [];
    const when = new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const savable = !isPrivate() &&
      gb().visibleTabs.some((t) =>
        !t.pinned && isRestorable(t.linkedBrowser.currentURI.spec)
      );
    // Renaming lives here (no double click on the name any more): the
    // space card edits the name with the icon and the colour.
    popup.replaceChildren(
      item(tr("Rename and edit…"), edit, false, "hune-spaces-edit"),
    );
    for (const extra of spaceMenuItems()) {
      popup.append(item(
        extra.label(),
        () => {
          const space = selectedWorkspaceID();
          if (space) extra.run(space);
        },
        !id,
        extra.id,
      ));
    }
    popup.append(
      document.createXULElement("menuseparator"),
      item(tr("Save a snapshot of this space"), save, !savable),
    );
    if (snaps.length) {
      const header = item(tr("Open a snapshot again"), () => {}, true);
      popup.append(header);
      for (const snap of snaps) {
        popup.append(item(
          `${when.format(snap.at)} · ${
            trCount(snap.tabs.length, "{n} tab", "{n} tabs")
          }`,
          () => restore(snap),
        ));
      }
    }
  };

  // Filled each time it opens, whoever opens it.
  popup.addEventListener("popupshowing", (e) => {
    if (e.target === popup) fill();
  });
  return { popup };
}

@noraComponent(import.meta.hot)
export default class HuneSpaces extends NoraComponentBase {
  init(): void {
    const container = document.getElementById("sidebar-container");
    if (!container) return;

    const root = document.createElement("div");
    root.id = SWITCHER_ID;
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", tr("Spaces"));
    const name = document.createElement("button");
    name.className = "hune-spaces-name";
    const dots = document.createElement("div");
    dots.className = "hune-spaces-dots";
    const add = document.createElement("button");
    add.className = "hune-spaces-add";
    add.title = tr("New space");
    add.setAttribute("aria-label", tr("New space"));
    add.append(iconSvg(document, "plus"));
    add.addEventListener("click", async () => {
      if (!ctx()) return;
      const result = await openSpaceCard(document, {
        mode: "create",
        name: "",
        look: { icon: "gust", color: "dusk", purpose: "other" },
      });
      const service = ctx();
      if (!result || !service) return;
      const id = service.createWorkspace(result.name);
      // A new space can have its own container: its own cookies, sign-ins
      // and site data. Saved passwords stay shared (one store).
      ownContainer(id, result.ownCookies, result.look.color);
      saveLook(id, result.look);
      service.changeWorkspace(id);
      // The space's first tab opened before its container existed: open
      // it again inside the container, so it does not share cookies.
      reopenInContainer(id);
    });
    root.append(name, dots, add);
    // Where another feature may add a row above the space bar (api.ts).
    const slot = document.createElement("div");
    slot.id = SIDEBAR_SLOT_ID;
    container.append(slot, root);

    const ctx = () => Workspaces.getCtx(window);
    // A click on the name: the next space, at once (no wait for a double
    // click: renaming is in the menu).
    name.addEventListener("click", () => ctx()?.changeWorkspaceToNext());
    const editCurrent = async () => {
      const id = selectedWorkspaceID();
      const current = spaces().find((s) => s.id === id);
      if (!id || !current) return;
      const result = await openSpaceCard(document, {
        mode: "edit",
        name: current.name,
        look: lookOf(readLooks(), id),
        onMore: () => void ctx()?.manageWorkspaceFromDialog(id),
      });
      if (!result) return;
      renameSpace(id, result.name);
      saveLook(id, result.look);
    };
    const menu = spaceMenu(() => void editCurrent());

    // Looks and the icons switch live in prefs; signals redraw the bar.
    const [looks, setLooks] = createSignal(readLooks());
    const looksObserver = { observe: () => setLooks(readLooks()) };
    Services.prefs.addObserver(LOOKS_PREF, looksObserver);
    const readIcons = () => Services.prefs.getBoolPref(SPACE_ICONS_PREF, false);
    const [icons, setIcons] = createSignal(readIcons());
    const iconsObserver = { observe: () => setIcons(readIcons()) };
    Services.prefs.addObserver(SPACE_ICONS_PREF, iconsObserver);
    // Anywhere on the space bar: the current space's menu.
    root.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      menu.popup.openPopupAtScreen(e.screenX, e.screenY, true);
    });
    // One space per notch: a touchpad sends many small events per swipe,
    // so they add up to a notch's worth, then wait a moment.
    let wheelSum = 0;
    let wheelQuietUntil = 0;
    root.addEventListener("wheel", (e) => {
      e.preventDefault();
      const now = Date.now();
      if (now < wheelQuietUntil) return;
      const lines = e.deltaMode === 1
        ? e.deltaY * 16
        : e.deltaMode === 2
        ? e.deltaY * 400
        : e.deltaY;
      wheelSum += lines;
      if (Math.abs(wheelSum) < 40) return;
      if (wheelSum > 0) ctx()?.changeWorkspaceToNext();
      else ctx()?.changeWorkspaceToPrevious();
      wheelSum = 0;
      wheelQuietUntil = now + 250;
    }, { passive: false });

    let lastSpace: string | null = null;
    let switchTimer = 0;
    const dispose = createRoot((dispose) => {
      createEffect(() => {
        if (enabled() && workspacesDataStore.order.length) {
          try {
            nameFirstSpace();
          } catch (e) {
            console.error("[HuneSpaces] naming the first space", e);
          }
        }
      });
      createEffect(() => {
        const list = enabled() ? spaces() : [];
        const all = looks();
        root.hidden = list.length === 0;
        const html = document.documentElement;
        const current = list.find((s) => s.selected);
        // A change of space: the tab list comes in with the wind (hune.css).
        if (current && lastSpace && current.id !== lastSpace) {
          html.setAttribute("hune-space-switching", "");
          clearTimeout(switchTimer);
          switchTimer = setTimeout(
            () => html.removeAttribute("hune-space-switching"),
            400,
          );
        }
        lastSpace = current?.id ?? null;
        // The window's colour: only spaces that were given a look.
        const chosen = current ? all[current.id] : undefined;
        if (chosen) {
          html.style.setProperty("--hune-space", COLORS[chosen.color]);
          html.setAttribute("hune-space-tinted", chosen.color);
        } else {
          html.style.removeProperty("--hune-space");
          html.removeAttribute("hune-space-tinted");
        }
        // The name: the spaces mark (or, with icons on, the space's icon).
        const showIcons = icons();
        root.toggleAttribute("hune-icons", showIcons);
        const label = document.createElement("span");
        label.className = "hune-spaces-label";
        label.textContent = current?.name ?? "";
        const mark = iconSvg(
          document,
          showIcons && current ? lookOf(all, current.id).icon : "layers",
        );
        mark.classList.add("hune-spaces-mark");
        name.replaceChildren(mark, label);
        name.title = list.length > 1
          ? `${current?.name ?? ""}: ${tr("click for the next space")}`
          : current?.name ?? "";
        const mac = Services.appinfo.OS === "Darwin";
        dots.replaceChildren(
          ...list.map((s, i) => {
            const dot = document.createElement("button");
            dot.className = "hune-spaces-dot";
            const look = all[s.id];
            if (look) dot.style.setProperty("--dot", COLORS[look.color]);
            dot.setAttribute("aria-label", s.name);
            if (s.selected) dot.setAttribute("aria-current", "true");
            if (showIcons) {
              dot.classList.add("hune-spaces-icon");
              dot.append(iconSvg(document, lookOf(all, s.id).icon));
            }
            // On hover: the space's name and its shortcut.
            const tip = document.createElement("span");
            tip.className = "hune-spaces-tip";
            tip.append(s.name);
            const keys = spaceShortcut(i, mac);
            if (keys) {
              const kbd = document.createElement("kbd");
              kbd.textContent = keys;
              tip.append(kbd);
              dot.setAttribute("aria-keyshortcuts", `Control+${i + 1}`);
            }
            dot.append(tip);
            dot.addEventListener("click", () => {
              const service = ctx();
              if (service?.isWorkspaceID(s.id)) service.changeWorkspace(s.id);
            });
            return dot;
          }),
        );
      });
      return dispose;
    });

    // Onboarding (hune/chrome/pages/welcome.js) sends the names of the
    // first spaces: rename the current one, create the others.
    const onSetup = (e: Event) => {
      try {
        const names = JSON.parse(String((e as CustomEvent).detail ?? "[]"));
        if (!Array.isArray(names)) return;
        setupSpaces(names.map(String).filter(Boolean).slice(0, 5), ctx());
      } catch (err) {
        console.error("[HuneSpaces] setup", err);
      }
    };
    globalThis.addEventListener(SPACES_SETUP_EVENT, onSetup);

    onCleanup(() => {
      globalThis.removeEventListener(SPACES_SETUP_EVENT, onSetup);
      Services.prefs.removeObserver(LOOKS_PREF, looksObserver);
      Services.prefs.removeObserver(SPACE_ICONS_PREF, iconsObserver);
      document.documentElement.removeAttribute("hune-space-tinted");
      dispose();
      root.remove();
      slot.remove();
      menu.popup.remove();
    });
  }
}
