/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's layout (G5) on top of Firefox's vertical tabs: a quiet top bar
// (applied once per profile, so later customisation is kept), the fold of
// old sleeping tabs, the layout menu (right click on the sidebar or the top
// bar) and the sidebar's head when the address field moves into it
// (redesign T2).

import {
  type CompactChoice,
  compactChoice,
  compactPrefs,
  dayGroups,
  earlierSleepers,
  parseTopbarMode,
  parseUrlbarPosition,
  sidebarHead,
} from "./controller.ts";
import { huneLang, tr, trCount } from "./locale.ts";
import {
  EARLIER_FOLDED_PREF,
  FOLD_EARLIER_PREF,
  LAYOUT_PREF,
  LAYOUT_VERSION,
  SPACES_BUTTON,
  SPACES_BUTTON_PREF,
} from "./types.ts";

const { CustomizableUI } = ChromeUtils.importESModule(
  "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
);

/** Top bar items the Servo prototype does not have. */
const REMOVED_FROM_TOP_BAR = [
  "fxa-toolbar-menu-button", // Firefox accounts are off (G2)
  "alltabs-button", // the sidebar lists every tab
  "profile-manager-button", // in the main menu
  "undo-closed-tab", // Ctrl+Shift+T and the tab context menu
];

/** Version 2: one settings button at the top right, no AI buttons. */
const ADDED_TO_TOP_BAR = "preferences-button";
const REMOVED_IN_V2 = [
  "ai-window-toggle", // Firefox's AI window: not in Hune
  "smartwindow-group-tabs-button", // its "group tabs with AI" button
];

/** Version 3: one menu at the top right; theme and settings move into it. */
const REMOVED_IN_V3 = ["hune-theme-button", "preferences-button"];

function removeFromTopBar(ids: string[]): void {
  for (const id of ids) {
    try {
      if (CustomizableUI.getPlacementOfWidget(id)) {
        CustomizableUI.removeWidgetFromArea(id);
      }
    } catch (e) {
      console.error("[HuneTheme] could not move", id, e);
    }
  }
}

/**
 * Applies the default top bar once per profile, one versioned step at a
 * time, so later customisation is kept. Floorp adds its own buttons
 * asynchronously after CustomizableUI is ready, so this waits for that,
 * then a little more, before moving anything.
 */
export async function applyDefaultToolbar(
  wait: (ms: number) => Promise<void>,
): Promise<void> {
  if (Services.prefs.getIntPref(LAYOUT_PREF, 0) >= LAYOUT_VERSION) return;
  await (CustomizableUI.readyPromise ?? Promise.resolve());
  await wait(3000);
  const version = Services.prefs.getIntPref(LAYOUT_PREF, 0);
  if (version >= LAYOUT_VERSION) return;
  if (version < 1) removeFromTopBar(REMOVED_FROM_TOP_BAR);
  if (version < 2) {
    removeFromTopBar(REMOVED_IN_V2);
    try {
      if (!CustomizableUI.getPlacementOfWidget(ADDED_TO_TOP_BAR)) {
        // Last in the top bar, just before the main menu.
        CustomizableUI.addWidgetToArea(ADDED_TO_TOP_BAR, "nav-bar");
      }
    } catch (e) {
      console.error("[HuneTheme] could not add", ADDED_TO_TOP_BAR, e);
    }
  }
  if (version < 3) removeFromTopBar(REMOVED_IN_V3);
  Services.prefs.setIntPref(LAYOUT_PREF, LAYOUT_VERSION);
}

/**
 * The sidebar's tool buttons (bookmarks, history, passwords, customise) sit
 * in the shadow root of <sidebar-main>, out of reach of the window's style
 * sheets: hide them with a style element of their own. Settings live in the
 * top bar; history and bookmarks are Hune pages (about:history,
 * about:bookmarks). Their row and the draggable line above it go too: an
 * empty band above the spaces, and a line in the focus colour under the
 * pointer (Thomas's notes 11 and V2).
 */
export async function hideSidebarTools(
  doc: Document,
  wait: (ms: number) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const shadow = doc.querySelector("sidebar-main")?.shadowRoot;
    if (shadow?.querySelector(".tools-and-extensions")) {
      if (!shadow.getElementById("hune-sidebar-tools")) {
        const style = doc.createElementNS(
          "http://www.w3.org/1999/xhtml",
          "style",
        );
        style.id = "hune-sidebar-tools";
        style.textContent = ".tools-and-extensions, .buttons-wrapper, " +
          "#sidebar-tools-and-extensions-splitter " +
          "{ display: none !important; }";
        shadow.append(style);
      }
      return;
    }
    await wait(250);
  }
}

const EXTENSIONS_BUTTON = "unified-extensions-button";

/**
 * The extensions button sits at the right end of the address field. It is
 * moved in the DOM only: CustomizableUI still places it in the top bar, so
 * it goes back there while the toolbar is being customised.
 */
export function extensionsInUrlbar(doc: Document): () => void {
  let home: { parent: Node; next: Node | null } | null = null;
  const into = () => {
    const button = doc.getElementById(EXTENSIONS_BUTTON);
    const field = doc.querySelector("#urlbar .urlbar-input-container");
    if (!button || !field || button.parentNode === field) return;
    home = { parent: button.parentNode!, next: button.nextSibling };
    field.append(button);
  };
  const back = () => {
    const button = doc.getElementById(EXTENSIONS_BUTTON);
    if (!button || !home) return;
    home.parent.insertBefore(button, home.next);
    home = null;
  };
  const win = doc.defaultView!;
  into();
  win.addEventListener("beforecustomization", back);
  win.addEventListener("aftercustomization", into);
  return () => {
    win.removeEventListener("beforecustomization", back);
    win.removeEventListener("aftercustomization", into);
    back();
  };
}

/**
 * The extensions panel with no extension: Firefox's illustration and its
 * invitation to recommendations give way to Hune's words (the gust line is
 * drawn by hune.css). Returns the function that stops it.
 */
export function extensionsEmptyState(doc: Document): () => void {
  const fill = () => {
    const box = doc.getElementById("unified-extensions-empty-state");
    if (!box) return;
    const title = box.querySelector("h2");
    const text = box.querySelector("description");
    for (
      const [el, words] of [
        [title, "No extensions yet"],
        [
          text,
          "Hune already blocks ads and trackers. Add more from Manage extensions.",
        ],
      ] as const
    ) {
      if (!el) continue;
      el.removeAttribute("data-l10n-id");
      el.textContent = tr(words);
    }
  };
  const onShowing = (e: Event) => {
    if ((e.target as Element | null)?.id === "unified-extensions-view") fill();
  };
  doc.addEventListener("ViewShowing", onShowing, true);
  return () => doc.removeEventListener("ViewShowing", onShowing, true);
}

/**
 * Floorp places its workspace button in the top bar on a later start than
 * the first, so the once-per-profile pass above misses it. Hune shows spaces
 * at the bottom of the sidebar instead: remove the button the first time it
 * shows up, once, so a user who puts it back keeps it.
 */
export async function removeSpacesTopBarButton(
  wait: (ms: number) => Promise<void>,
): Promise<void> {
  if (Services.prefs.getBoolPref(SPACES_BUTTON_PREF, false)) return;
  await (CustomizableUI.readyPromise ?? Promise.resolve());
  await wait(3000);
  try {
    if (CustomizableUI.getPlacementOfWidget(SPACES_BUTTON)) {
      CustomizableUI.removeWidgetFromArea(SPACES_BUTTON);
      Services.prefs.setBoolPref(SPACES_BUTTON_PREF, true);
    }
  } catch (e) {
    console.error("[HuneTheme] could not move", SPACES_BUTTON, e);
  }
}

interface TabLike extends Element {
  lastAccessed: number;
  pinned: boolean;
  hidden: boolean;
  selected: boolean;
  group?: Element | null;
}

/**
 * The tab list has no day headings (redesign T2: no "Today"). With the
 * fold on (hune.tabs.foldEarlier, off by default), old sleeping tabs
 * outside folders get hune-sleeper and fold under one heading, "Earlier ·
 * 6 asleep", which opens or closes the fold; the window gets
 * hune-earlier-folded while the fold is closed.
 */
export function labelTabGroups(tabs: TabLike[], now = Date.now()): void {
  const lang = huneLang();
  const visible = tabs.filter((t) => !t.pinned && !t.hidden);
  const times = visible.map((t) => (t.selected ? now : t.lastAccessed || now));
  const groups = dayGroups(times, now);
  const foldOn = Services.prefs.getBoolPref(FOLD_EARLIER_PREF, true);
  const sleepers = foldOn
    ? earlierSleepers(
      visible.map((t, i) => ({
        time: times[i],
        asleep: t.hasAttribute("pending"),
        inFolder: !!t.group,
        selected: t.selected,
      })),
      now,
    )
    : visible.map(() => false);
  const count = sleepers.filter(Boolean).length;
  const folded = Services.prefs.getBoolPref(EARLIER_FOLDED_PREF, true);
  // The list can switch between Today and Earlier more than once: the
  // first Earlier heading carries the fold.
  const foldAt = groups.indexOf("Earlier");
  visible.forEach((tab, i) => {
    let label = "";
    if (i === foldAt && count > 0) {
      label = `${tr("Earlier", lang)} · ${
        trCount(count, "1 asleep", "{n} asleep", lang)
      }`;
      // The chevron after the words is drawn by hune.css from this value.
      tab.setAttribute("hune-group-fold", folded ? "closed" : "open");
    } else {
      tab.removeAttribute("hune-group-fold");
    }
    if (label) tab.setAttribute("hune-group", label);
    else tab.removeAttribute("hune-group");
    tab.toggleAttribute("hune-sleeper", sleepers[i]);
  });
  for (const tab of tabs) {
    if (tab.pinned || tab.hidden) {
      tab.removeAttribute("hune-group");
      tab.removeAttribute("hune-group-fold");
      tab.removeAttribute("hune-sleeper");
    }
  }
  tab0Root(tabs)?.toggleAttribute("hune-earlier-folded", folded && count > 0);
}

function tab0Root(tabs: TabLike[]): Element | null {
  return tabs[0]?.ownerDocument?.documentElement ?? null;
}

/**
 * A click on the "Earlier · n asleep" heading (drawn above its tab, in the
 * tab's margin) opens or closes the fold. Returns the function that stops
 * listening.
 */
export function earlierFoldToggle(
  container: Element,
  relabel: () => void,
): () => void {
  const onDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    const head = container.querySelector(
      ".tabbrowser-tab[hune-group-fold]",
    );
    if (!head) return;
    const r = head.getBoundingClientRect();
    // The heading is drawn in the tab's top margin (smaller when the
    // sidebar shows favicons only).
    const margin = parseFloat(getComputedStyle(head)?.marginTop ?? "") || 0;
    if (
      margin > 0 && e.clientY >= r.top - margin + 4 && e.clientY < r.top &&
      e.clientX >= r.left && e.clientX <= r.right
    ) {
      e.preventDefault();
      e.stopPropagation();
      Services.prefs.setBoolPref(
        EARLIER_FOLDED_PREF,
        !Services.prefs.getBoolPref(EARLIER_FOLDED_PREF, true),
      );
      relabel();
    }
  };
  container.addEventListener("mousedown", onDown as EventListener, true);
  return () =>
    container.removeEventListener("mousedown", onDown as EventListener, true);
}

/**
 * The address field says "Search or enter address", without the engine's
 * name: the engine was chosen in the onboarding, there is no need to repeat
 * it. Firefox sets the named placeholder each time the engine changes, so
 * it is swapped back. Returns the function that stops it.
 */
export function plainPlaceholder(doc: Document): () => void {
  const field = doc.getElementById("urlbar-input");
  if (!field) return () => {};
  const NAMED = "urlbar-placeholder-with-name";
  const swap = () => {
    if (field.getAttribute("data-l10n-id") === NAMED) {
      doc.l10n?.setAttributes(field, "urlbar-placeholder");
    }
  };
  const observer = new MutationObserver(swap);
  observer.observe(field, {
    attributes: true,
    attributeFilter: ["data-l10n-id"],
  });
  swap();
  return () => observer.disconnect();
}

// ---------------------------------------------------------------- layout menu

/** The prefs the layout menu and the sidebar's head follow. */
export const LAYOUT_PREFS = {
  compact: "hune.compact.enabled",
  compactMode: "hune.compact.mode",
  sideStart: "sidebar.position_start",
  urlbar: "hune.urlbar.position",
  topbar: "hune.topbar.mode",
} as const;

/** The menu's id: T1 opens it from the top bar by this id. */
export const LAYOUT_MENU_ID = "hune-layout-menu";

/** Where "More layout options" leads (hune://settings/appearance). */
export const LAYOUT_SETTINGS_URL = "about:settings#appearance";

/**
 * What keeps its own menu on a right click in the sidebar: tabs, folder
 * names, the space bar, the address field and buttons with a menu of their
 * own (back and forward: their history). "New tab" and the other buttons
 * get the layout menu, not Firefox's toolbar menu.
 */
export const OWN_MENU_SELECTOR =
  ".tabbrowser-tab, .tab-group-label-container, #hune-spaces, " +
  "#urlbar-container, toolbarbutton[context], input, textarea";

type Popup = XULElement & {
  openPopupAtScreen(x: number, y: number, isContext: boolean): void;
  hidePopup(): void;
};

/**
 * The layout menu (#hune-layout-menu): compact mode off / hide the sidebar
 * / hide the top bar too, sidebar left or right, address on top or in the
 * sidebar and, only with the address in the sidebar, the top bar normal,
 * reduced or hidden; then the way to the Appearance settings. Nothing else
 * (no tab commands, no shortcut hints). It opens on a right click anywhere
 * in the sidebar but on what has its own menu (OWN_MENU_SELECTOR); the top
 * bar (T1) opens it by its id. Its state is read each time it opens.
 * Returns the function that removes it.
 */
export function layoutMenu(
  doc: Document,
  openUrl: (url: string) => void,
): () => void {
  const prefs = Services.prefs;
  const popup = doc.createXULElement("menupopup") as Popup;
  popup.id = LAYOUT_MENU_ID;

  const item = (
    label: string,
    attrs: Record<string, string> = {},
    run?: () => void,
  ) => {
    const mi = doc.createXULElement("menuitem");
    mi.setAttribute("label", label);
    for (const [k, v] of Object.entries(attrs)) mi.setAttribute(k, v);
    if (run) mi.addEventListener("command", run);
    return mi;
  };

  const compactItems = (
    [
      ["off", "Off"],
      ["sidebar", "Hide the sidebar"],
      ["all", "Hide the top bar too"],
    ] as [CompactChoice, string][]
  ).map(([choice, label]) =>
    item(tr(label), {
      type: "radio",
      name: "hune-layout-compact",
      id: `hune-layout-compact-${choice}`,
    }, () => {
      const next = compactPrefs(
        choice,
        prefs.getStringPref(LAYOUT_PREFS.compactMode, "left"),
      );
      prefs.setStringPref(LAYOUT_PREFS.compactMode, next.mode);
      prefs.setBoolPref(LAYOUT_PREFS.compact, next.enabled);
    })
  );

  /** A row: its name, then its choices side by side (a segmented control). */
  const row = (
    id: string,
    label: string,
    choices: [string, string][],
    pick: (value: string) => void,
  ) => {
    const group = doc.createXULElement("menugroup");
    group.id = id;
    group.className = "hune-layout-row";
    group.append(item(tr(label), {
      disabled: "true",
      class: "hune-layout-label",
    }));
    for (const [value, text] of choices) {
      group.append(item(tr(text), {
        type: "radio",
        name: id,
        class: "hune-layout-seg",
        id: `${id}-${value}`,
      }, () => pick(value)));
    }
    return group;
  };

  const sideRow = row("hune-layout-side", "Sidebar", [
    ["left", "Left"],
    ["right", "Right"],
  ], (v) => prefs.setBoolPref(LAYOUT_PREFS.sideStart, v === "left"));
  const urlbarRow = row("hune-layout-urlbar", "Address", [
    ["top", "On top"],
    ["sidebar", "In the sidebar"],
  ], (v) => prefs.setStringPref(LAYOUT_PREFS.urlbar, v));
  const topbarRow = row("hune-layout-topbar", "Top bar", [
    ["normal", "Normal"],
    ["reduced", "Reduced"],
    ["hidden", "Hidden"],
  ], (v) => prefs.setStringPref(LAYOUT_PREFS.topbar, v));

  popup.append(
    item(tr("Compact mode"), { disabled: "true", class: "hune-layout-head" }),
    ...compactItems,
    doc.createXULElement("menuseparator"),
    sideRow,
    urlbarRow,
    topbarRow,
    doc.createXULElement("menuseparator"),
    item(tr("More layout options"), {
      id: "hune-layout-more",
      class: "menuitem-iconic",
    }, () => openUrl(LAYOUT_SETTINGS_URL)),
  );

  const check = (id: string, on: boolean) => {
    const el = popup.querySelector(`#${id}`);
    if (on) el?.setAttribute("checked", "true");
    else el?.removeAttribute("checked");
  };
  const refresh = (e: Event) => {
    if (e.target !== popup) return;
    const choice = compactChoice(
      prefs.getBoolPref(LAYOUT_PREFS.compact, false),
      prefs.getStringPref(LAYOUT_PREFS.compactMode, "left"),
    );
    for (const c of ["off", "sidebar", "all"]) {
      check(`hune-layout-compact-${c}`, c === choice);
    }
    const left = prefs.getBoolPref(LAYOUT_PREFS.sideStart, true);
    check("hune-layout-side-left", left);
    check("hune-layout-side-right", !left);
    const position = parseUrlbarPosition(
      prefs.getStringPref(LAYOUT_PREFS.urlbar, "top"),
    );
    check("hune-layout-urlbar-top", position === "top");
    check("hune-layout-urlbar-sidebar", position === "sidebar");
    const topbar = parseTopbarMode(
      prefs.getStringPref(LAYOUT_PREFS.topbar, "normal"),
    );
    for (const m of ["normal", "reduced", "hidden"]) {
      check(`hune-layout-topbar-${m}`, m === topbar);
    }
    topbarRow.toggleAttribute("hidden", position !== "sidebar");
  };
  popup.addEventListener("popupshowing", refresh);
  doc.getElementById("mainPopupSet")?.append(popup);

  const sidebar = doc.getElementById("sidebar-container");
  const onContext = (e: Event) => {
    const me = e as MouseEvent;
    const target = me.target as Element | null;
    if (me.defaultPrevented || target?.closest?.(OWN_MENU_SELECTOR)) return;
    me.preventDefault();
    me.stopPropagation();
    popup.openPopupAtScreen(me.screenX, me.screenY, true);
  };
  sidebar?.addEventListener("contextmenu", onContext);

  return () => {
    sidebar?.removeEventListener("contextmenu", onContext);
    popup.removeEventListener("popupshowing", refresh);
    popup.remove();
  };
}

// ----------------------------------------------------------- sidebar head

/** The sidebar's head: the top bar's buttons, then the address field. */
export const SIDEBAR_HEAD_ID = "hune-sidebar-head";

/**
 * Moves the address field (hune.urlbar.position = "sidebar") and, with the
 * top bar hidden (hune.topbar.mode = "hidden"), the top bar's buttons to
 * the head of the sidebar; puts them back otherwise. The root gets
 * hune-urlbar-position and hune-topbar-mode for the top bar's styles (T1).
 * Moved in the DOM only, as the extensions button is: CustomizableUI keeps
 * them in the top bar, and they go back there while the toolbar is being
 * customised. Returns the function that stops it.
 */
export function sidebarHeadLayout(doc: Document): () => void {
  const root = doc.documentElement!;
  const win = doc.defaultView!;
  const homes: [Element, { parent: Node; next: Node | null }][] = [];
  let head: Element | null = null;
  let customizing = false;

  const toolbar = (id: string) => {
    const bar = doc.createXULElement("toolbar");
    bar.id = id;
    bar.setAttribute("mode", "icons");
    bar.setAttribute("class", "browser-toolbar");
    return bar;
  };

  // Back in the reverse order of the moves, each before what followed it.
  const putBack = () => {
    for (const [el, home] of homes.reverse()) {
      const next = home.next?.parentNode === home.parent ? home.next : null;
      home.parent.insertBefore(el, next);
    }
    homes.length = 0;
  };

  const move = (el: Element | null, into: Element) => {
    if (!el?.parentNode) return;
    homes.push([el, { parent: el.parentNode, next: el.nextSibling }]);
    into.append(el);
  };

  const apply = () => {
    const position = Services.prefs.getStringPref(LAYOUT_PREFS.urlbar, "top");
    const topbar = Services.prefs.getStringPref(LAYOUT_PREFS.topbar, "normal");
    const want = sidebarHead(position, topbar);
    root.setAttribute("hune-urlbar-position", parseUrlbarPosition(position));
    root.setAttribute("hune-topbar-mode", parseTopbarMode(topbar));
    putBack();
    if (customizing || (!want.urlbar && !want.buttons.length)) {
      head?.remove();
      head = null;
      return;
    }
    const sidebar = doc.getElementById("sidebar-container");
    if (!sidebar) return;
    if (!head) {
      head = doc.createXULElement("vbox");
      head.id = SIDEBAR_HEAD_ID;
      head.append(toolbar("hune-sidebar-nav"), toolbar("hune-sidebar-urlbar"));
      sidebar.prepend(head);
    }
    const nav = head.querySelector("#hune-sidebar-nav")!;
    for (const id of want.buttons) move(doc.getElementById(id), nav);
    nav.toggleAttribute("hidden", want.buttons.length === 0);
    if (want.urlbar) {
      move(
        doc.getElementById("urlbar-container"),
        head.querySelector("#hune-sidebar-urlbar")!,
      );
    }
  };

  const observer = { observe: apply };
  for (const p of [LAYOUT_PREFS.urlbar, LAYOUT_PREFS.topbar]) {
    Services.prefs.addObserver(p, observer);
  }
  const before = () => {
    customizing = true;
    apply();
  };
  const after = () => {
    customizing = false;
    apply();
  };
  win.addEventListener("beforecustomization", before);
  win.addEventListener("aftercustomization", after);
  apply();
  // Buttons that CustomizableUI builds a little later (the sidebar toggle).
  let stopped = false;
  (CustomizableUI.readyPromise ?? Promise.resolve()).then(() => {
    if (!stopped) apply();
  });

  return () => {
    stopped = true;
    for (const p of [LAYOUT_PREFS.urlbar, LAYOUT_PREFS.topbar]) {
      Services.prefs.removeObserver(p, observer);
    }
    win.removeEventListener("beforecustomization", before);
    win.removeEventListener("aftercustomization", after);
    putBack();
    head?.remove();
    root.removeAttribute("hune-urlbar-position");
    root.removeAttribute("hune-topbar-mode");
  };
}
