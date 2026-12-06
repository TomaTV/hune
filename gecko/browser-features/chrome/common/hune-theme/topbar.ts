/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Puts the address field over the page, not over the window: it starts at
// the page card's left edge (the line the page itself starts on), never
// goes into the buttons on either side, and is at most URLBAR_MAX wide. The
// bookmarks bar follows the field, right under it and exactly as wide, and
// the tab list rises into the empty space left of the bookmarks bar. Sizes are measured live because the
// sidebar can be resized, hidden or folded away (compact mode).

import type { Span, UrlbarPlace } from "./types.ts";

export const PLACED_ATTR = "hune-urlbar-placed";

/** Widest the address field gets, in CSS pixels (hune.urlbar.width). */
export const URLBAR_MAX = 720;

export const URLBAR_ALIGN_PREF = "hune.urlbar.align";
export const URLBAR_WIDTH_PREF = "hune.urlbar.width";

export type UrlbarAlign = "left" | "center" | "right";

/** Where the field sits over the page: left (default), centre or right. */
export function parseUrlbarAlign(value: unknown): UrlbarAlign {
  return value === "center" || value === "right" ? value : "left";
}

/** The field's widest width in px: a number from 360 to 1200, else 720. */
export function parseUrlbarWidth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return URLBAR_MAX;
  return Math.min(1200, Math.max(360, Math.round(value)));
}

/**
 * The host of an address with no "www.", for the sidebar's address field
 * when it is not being edited; "" for pages that have none (about:, file:).
 */
export function domainOf(spec: string): string {
  try {
    const u = new URL(spec);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export const DOMAIN_ID = "hune-urlbar-domain";

/**
 * Where the address field goes. `card` is the page's horizontal span,
 * `leftEnd` the right edge of the last button before the field and
 * `rightStart` the left edge of the first button after it.
 */
export function placeUrlbar(
  card: Span,
  leftEnd: number,
  rightStart: number,
  max = URLBAR_MAX,
  gap = 8,
  align: UrlbarAlign = "left",
): UrlbarPlace {
  const min = Math.max(card.left, leftEnd + gap);
  const end = Math.min(card.right, rightStart - gap);
  const room = Math.max(0, end - min);
  const width = Math.min(max, room);
  const free = room - width;
  const shift = align === "center" ? free / 2 : align === "right" ? free : 0;
  return { left: Math.round(min + shift), width: Math.round(width) };
}

type Rect = { left: number; right: number; width: number };

/** A computed length in CSS pixels (0 when unset). */
function px(win: Window, el: Element, prop: string): number {
  return parseFloat(win.getComputedStyle(el)?.getPropertyValue(prop) ?? "") ||
    0;
}

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export const LAYOUT_MENU_ID = "hune-layout-menu";

/**
 * Whether a right-click on `target` opens the layout menu: the bar itself
 * and its empty space do; the address field, buttons and window controls
 * keep their own menus.
 */
export function opensLayoutMenu(
  target: { closest(selector: string): unknown } | null,
): boolean {
  if (!target) return false;
  if (
    target.closest(
      "#urlbar, toolbarbutton, toolbaritem, .titlebar-buttonbox, input",
    )
  ) return false;
  return !!target.closest("#nav-bar, #TabsToolbar, #titlebar");
}

type PopupMenu = Element & {
  openPopupAtScreen(x: number, y: number, isContext: boolean): void;
};

/**
 * A right-click on the top bar opens the layout menu (built elsewhere, found
 * by its id when the click comes) instead of the Windows system menu, which
 * Alt+Space still opens. Returns the function that stops it.
 */
function layoutMenuOnRightClick(doc: Document): () => void {
  const onContext = (e: Event) => {
    const ev = e as MouseEvent;
    if (!opensLayoutMenu(ev.target as Element | null)) return;
    ev.preventDefault();
    ev.stopPropagation();
    const menu = doc.getElementById(LAYOUT_MENU_ID) as PopupMenu | null;
    menu?.openPopupAtScreen(ev.screenX, ev.screenY, true);
  };
  // A right mouse-up on the draggable titlebar is what Windows turns into
  // its system menu: take it first.
  const onUp = (e: Event) => {
    const ev = e as MouseEvent;
    if (ev.button === 2 && opensLayoutMenu(ev.target as Element | null)) {
      ev.preventDefault();
    }
  };
  doc.addEventListener("contextmenu", onContext, true);
  doc.addEventListener("mouseup", onUp, true);
  return () => {
    doc.removeEventListener("contextmenu", onContext, true);
    doc.removeEventListener("mouseup", onUp, true);
  };
}

type Browser = {
  selectedBrowser?: { currentURI?: { spec: string } };
  addTabsProgressListener(l: object): void;
  removeTabsProgressListener(l: object): void;
};

/**
 * With the address in the sidebar the field shows the domain only: a label
 * over the text (hidden by topbar.css) while the field is not being edited.
 * Returns the function that stops it.
 */
function domainLabel(doc: Document): () => void {
  const win = doc.defaultView as Window & { gBrowser?: Browser };
  const update = () => {
    const box = doc.getElementById("urlbar-input-container");
    if (!box) return;
    let label = doc.getElementById(DOMAIN_ID);
    if (!label) {
      label = doc.createElementNS("http://www.w3.org/1999/xhtml", "span");
      label.id = DOMAIN_ID;
      box.append(label);
    }
    const domain = domainOf(
      win.gBrowser?.selectedBrowser?.currentURI?.spec ?? "",
    );
    label.textContent = domain;
    doc.documentElement!.toggleAttribute("hune-urlbar-domain", domain !== "");
  };
  const listener = { onLocationChange: update };
  win.gBrowser?.addTabsProgressListener(listener);
  win.addEventListener("TabSelect", update);
  update();
  return () => {
    win.gBrowser?.removeTabsProgressListener(listener);
    win.removeEventListener("TabSelect", update);
    doc.getElementById(DOMAIN_ID)?.remove();
    doc.documentElement!.removeAttribute("hune-urlbar-domain");
  };
}

/** Starts placing the field; returns the function that stops it. */
export function alignTopBar(doc: Document): () => void {
  const win = doc.defaultView as Window;
  const root = doc.documentElement as Element & {
    style: CSSStyleDeclaration;
  };
  let frame = 0;
  const stopMenu = layoutMenuOnRightClick(doc);
  const stopDomain = domainLabel(doc);

  const place = () => {
    frame = 0;
    const container = doc.getElementById("urlbar-container") as
      | (Element & { style: CSSStyleDeclaration })
      | null;
    const card = doc.getElementById("tabbrowser-tabbox");
    if (!container || !card || !container.closest("#nav-bar")) {
      root.removeAttribute(PLACED_ATTR);
      return;
    }
    const cardRect: Rect = card.getBoundingClientRect();
    if (cardRect.width === 0) return;
    let before: Element | null = container.previousElementSibling;
    while (
      before && (!visible(before) || before.localName === "toolbarspring")
    ) {
      before = before.previousElementSibling;
    }
    const navBar = doc.getElementById("nav-bar") as Element;
    const bar = navBar.getBoundingClientRect();
    const leftEnd = before ? before.getBoundingClientRect().right : bar.left;
    // The buttons after the field are pushed right by a spring, so where
    // they are now depends on the field: add up their widths instead.
    let used = px(win, navBar, "padding-inline-end");
    // Everything in the bar that comes after the field, at any depth that
    // is a direct child of its row (the customisation target or the bar).
    const follows = (el: Element) =>
      !el.contains(container) &&
      (container.compareDocumentPosition(el) &
          Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const after = [
      ...Array.from(container.parentElement?.children ?? []),
      ...Array.from(navBar.children),
    ].filter(follows);
    for (const el of after) {
      if (!visible(el) || el.localName === "toolbarspring") continue;
      used += el.getBoundingClientRect().width +
        px(win, el, "margin-inline-start") + px(win, el, "margin-inline-end");
    }
    const rightStart = bar.right - used;
    // The margin is measured from where the container starts without it.
    const start = container.getBoundingClientRect().left -
      px(win, container, "margin-inline-start");
    const { left, width } = placeUrlbar(
      { left: cardRect.left, right: cardRect.right },
      leftEnd,
      rightStart,
      parseUrlbarWidth(
        Services.prefs.getIntPref(URLBAR_WIDTH_PREF, URLBAR_MAX),
      ),
      8,
      parseUrlbarAlign(Services.prefs.getStringPref(URLBAR_ALIGN_PREF, "left")),
    );
    container.style.setProperty("margin-inline-start", `${left - start}px`);
    container.style.setProperty("width", `${width}px`);
    // Items before the field can change width once the margin is set (a
    // flexible spacer): measure again and correct the difference.
    const drift = container.getBoundingClientRect().left - left;
    if (Math.abs(drift) >= 1) {
      container.style.setProperty(
        "margin-inline-start",
        `${left - start - drift}px`,
      );
    }
    root.style.setProperty("--hune-url-left", `${left}px`);
    root.style.setProperty("--hune-url-width", `${width}px`);
    // The bookmarks bar's height, for the tab list to rise beside it.
    const bookmarks = doc.getElementById("PersonalToolbar");
    const bmHeight = bookmarks && visible(bookmarks)
      ? bookmarks.getBoundingClientRect().height
      : 0;
    root.style.setProperty("--hune-bookmarks-h", `${Math.round(bmHeight)}px`);
    root.setAttribute(PLACED_ATTR, "true");
  };
  const schedule = () => {
    if (!frame) frame = win.requestAnimationFrame(place);
  };

  const observer = new win.ResizeObserver(schedule);
  for (
    const id of [
      "tabbrowser-tabbox",
      "nav-bar",
      "sidebar-main",
      "PersonalToolbar",
    ]
  ) {
    const el = doc.getElementById(id) ?? doc.querySelector(id);
    if (el) observer.observe(el);
  }
  // The buttons beside the field come and go (Back shows once there is
  // somewhere to go back to): watch each one, and the rows for new ones.
  const rows = ["nav-bar", "nav-bar-customization-target"]
    .map((id) => doc.getElementById(id))
    .filter((el): el is HTMLElement => !!el);
  const watchItems = () => {
    for (const row of rows) {
      for (const item of row.children) observer.observe(item);
    }
    schedule();
  };
  const added = new win.MutationObserver(watchItems);
  for (const row of rows) added.observe(row, { childList: true });
  watchItems();
  const prefObserver = { observe: schedule };
  for (const p of [URLBAR_ALIGN_PREF, URLBAR_WIDTH_PREF]) {
    Services.prefs.addObserver(p, prefObserver);
  }
  const events = ["resize", "aftercustomization", "sizemodechange"];
  for (const e of events) win.addEventListener(e, schedule);
  schedule();

  return () => {
    stopMenu();
    stopDomain();
    for (const p of [URLBAR_ALIGN_PREF, URLBAR_WIDTH_PREF]) {
      Services.prefs.removeObserver(p, prefObserver);
    }
    observer.disconnect();
    added.disconnect();
    for (const e of events) win.removeEventListener(e, schedule);
    if (frame) win.cancelAnimationFrame(frame);
    const container = doc.getElementById("urlbar-container") as
      | (Element & { style: CSSStyleDeclaration })
      | null;
    container?.style.removeProperty("margin-inline-start");
    container?.style.removeProperty("width");
    root.removeAttribute(PLACED_ATTR);
  };
}
