/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's layout (G5) on top of Firefox's vertical tabs: a quiet top bar
// (applied once per profile, so later customisation is kept) and
// "Today" / "Earlier" headings in the tab list.

import { dayGroups, earlierSleepers } from "./controller.ts";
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
 * about:bookmarks).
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
        style.textContent =
          ".tools-and-extensions { display: none !important; }";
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
 * Marks the first tab of each day group with its heading. Old sleeping tabs
 * outside folders get hune-sleeper and fold under "Earlier" (the heading
 * then reads "Earlier · 6 asleep" and opens or closes the fold); the window
 * gets hune-earlier-folded while the fold is closed.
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
    const group = groups[i];
    let label = group && tr(group, lang);
    if (i === foldAt && count > 0) {
      label = `${label} · ${trCount(count, "1 asleep", "{n} asleep", lang)}`;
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
