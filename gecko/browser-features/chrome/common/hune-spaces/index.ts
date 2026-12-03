/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The spaces switcher at the bottom left of the tab sidebar (G6), as in the
// Servo prototype: the current space's name and one dot per space. Spaces
// are Floorp's workspaces; this only draws a Hune control on top of them.
//   click a dot: switch to that space
//   click the name: next space
//   right click the name: edit the space (name, icon, container), save a
//   snapshot of its tabs, open a saved snapshot again (tabs come back asleep)
//   "+": new space
//   mouse wheel over the switcher: previous / next space

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { createEffect, createRoot, onCleanup } from "solid-js";
import Workspaces from "../workspaces/index.ts";
import {
  selectedWorkspaceID,
  setWorkspacesDataStore,
  workspacesDataStore,
} from "../workspaces/data/data.ts";
import { enabled } from "../workspaces/data/config.ts";
import { tr } from "../hune-theme/locale.ts";
import {
  addSnapshot,
  isRestorable,
  parseStore,
  type Snapshot,
  SNAPSHOTS_PREF,
} from "./snapshots.ts";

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

/** Creates a container for a new space and makes it the space's default. */
function ownContainer(id: string): void {
  if (!Services.prefs.getBoolPref(OWN_CONTAINER_PREF, true)) return;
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
  const existing = new Set(spaces().map((s) => s.name));
  for (const name of rest) {
    if (!existing.has(name)) service.createWorkspace(name);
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
    },
  ): Tab;
}

/**
 * The menu of the space's name: edit, save a snapshot, open one again.
 * Snapshots keep addresses and titles only, in the profile.
 */
function spaceMenu(ctx: () => ReturnType<typeof Workspaces.getCtx>) {
  const popup = document.createXULElement("menupopup") as XULElement & {
    openPopupAtScreen(x: number, y: number, isContext: boolean): void;
  };
  popup.id = "hune-spaces-menu";
  document.getElementById("mainPopupSet")?.append(popup);
  const gb = () => (globalThis as unknown as { gBrowser: TabBrowser }).gBrowser;

  const item = (label: string, run: () => void, disabled = false) => {
    const mi = document.createXULElement("menuitem");
    mi.setAttribute("label", label);
    if (disabled) mi.setAttribute("disabled", "true");
    mi.addEventListener("command", run);
    return mi;
  };

  const save = () => {
    const id = selectedWorkspaceID();
    if (!id) return;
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
    for (const t of snap.tabs) {
      gb().addTrustedTab(t.url, {
        createLazyBrowser: true,
        lazyTabTitle: t.title,
        inBackground: true,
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
    const savable = gb().visibleTabs.some((t) =>
      !t.pinned && isRestorable(t.linkedBrowser.currentURI.spec)
    );
    popup.replaceChildren(
      item(tr("Edit space…"), () => void ctx()?.manageWorkspaceFromDialog()),
      document.createXULElement("menuseparator"),
      item(tr("Save a snapshot of this space"), save, !savable),
    );
    if (snaps.length) {
      const header = item(tr("Open a snapshot again"), () => {}, true);
      popup.append(header);
      for (const snap of snaps) {
        popup.append(item(
          `${when.format(snap.at)} · ${snap.tabs.length} ${tr("tabs")}`,
          () => restore(snap),
        ));
      }
    }
  };

  return { popup, fill };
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
    add.textContent = "+";
    add.addEventListener("click", () => {
      const service = ctx();
      if (!service) return;
      const id = service.createNoNameWorkspace();
      // Each new space gets its own container: its own cookies, sign-ins
      // and site data. The space's dialog can still pick another one, or
      // none. Saved passwords stay shared (Firefox keeps one store).
      ownContainer(id);
      service.changeWorkspace(id);
      void service.manageWorkspaceFromDialog(id);
    });
    root.append(name, dots, add);
    container.append(root);

    const ctx = () => Workspaces.getCtx(window);
    name.addEventListener("click", () => ctx()?.changeWorkspaceToNext());
    const menu = spaceMenu(() => ctx());
    name.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      menu.fill();
      menu.popup.openPopupAtScreen(e.screenX, e.screenY, true);
    });
    root.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.deltaY > 0) ctx()?.changeWorkspaceToNext();
      else if (e.deltaY < 0) ctx()?.changeWorkspaceToPrevious();
    }, { passive: false });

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
        root.hidden = list.length === 0;
        const current = list.find((s) => s.selected);
        name.textContent = current?.name ?? "";
        name.title = list.length > 1
          ? `${current?.name ?? ""}: ${tr("click for the next space")}`
          : current?.name ?? "";
        dots.replaceChildren(
          ...list.map((s) => {
            const dot = document.createElement("button");
            dot.className = "hune-spaces-dot";
            dot.title = s.name;
            dot.setAttribute("aria-label", s.name);
            if (s.selected) dot.setAttribute("aria-current", "true");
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
      dispose();
      root.remove();
      menu.popup.remove();
    });
  }
}
