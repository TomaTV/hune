/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The space card: a floating card over a blurred window, to create a space
// or edit one. It asks what the space is for (which suggests an icon and a
// colour), a name, an icon and a colour, and for a new space whether it
// keeps its own cookies and sign-ins.

import { tr } from "../hune-theme/locale.ts";
import {
  COLORS,
  ICONS,
  lookForPurpose,
  PURPOSES,
  type SpaceLook,
} from "./looks.ts";

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
/** Icons of the switcher itself, not offered for a space. */
const UI_ICONS: Record<string, string> = {
  plus: "M12 6v12M6 12h12",
  // Two stacked sheets: "spaces", before the space bar's name.
  layers: "M12 3.75l9 4.5-9 4.5-9-4.5zM3 12.75l9 4.5 9-4.5",
};
export const DIALOG_ID = "hune-space-card";

let closeOpenCard: (() => void) | null = null;

const label = (key: string) => tr(key.charAt(0).toUpperCase() + key.slice(1));

export interface SpaceCardResult {
  name: string;
  look: SpaceLook;
  ownCookies: boolean;
}

export interface SpaceCardOptions {
  mode: "create" | "edit";
  name: string;
  look: SpaceLook;
  /** Edit only: opens Floorp's own dialog (container, more). */
  onMore?: () => void;
}

/** An SVG of one of Hune's icons. */
export function iconSvg(doc: Document, key: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(SVG, "path");
  path.setAttribute("d", ICONS[key] ?? UI_ICONS[key] ?? ICONS.gust);
  svg.append(path);
  return svg;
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

/** Opens the card; resolves with the choices, or null when cancelled. */
export function openSpaceCard(
  doc: Document,
  options: SpaceCardOptions,
): Promise<SpaceCardResult | null> {
  // One card at a time: an open one is cancelled.
  closeOpenCard?.();
  const opener = doc.activeElement as HTMLElement | null;
  return new Promise((resolve) => {
    let look: SpaceLook = { ...options.look };
    // Until the user picks an icon or a colour, the purpose chooses them.
    let iconTouched = options.mode === "edit";
    let colorTouched = options.mode === "edit";

    const overlay = h(doc, "div");
    overlay.id = DIALOG_ID;
    const card = h(doc, "form", "hsc-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("autocomplete", "off");

    const head = h(doc, "div", "hsc-head");
    const badge = h(doc, "span", "hsc-badge");
    const title = h(
      doc,
      "h2",
      "hsc-title",
      options.mode === "create" ? tr("New space") : tr("Edit space"),
    );
    title.id = "hsc-title";
    card.setAttribute("aria-labelledby", title.id);
    head.append(badge, title);

    const nameInput = h(doc, "input", "hsc-name");
    nameInput.type = "text";
    nameInput.maxLength = 40;
    nameInput.value = options.name;
    nameInput.placeholder = tr("Name");
    nameInput.setAttribute("aria-label", tr("Name"));

    const purposeLabel = h(doc, "p", "hsc-label", tr("What is it for?"));
    const purposes = h(doc, "div", "hsc-purposes");
    purposes.setAttribute("role", "radiogroup");
    purposes.setAttribute("aria-label", tr("What is it for?"));

    const iconLabel = h(doc, "p", "hsc-label", tr("Icon"));
    const icons = h(doc, "div", "hsc-icons");
    icons.setAttribute("role", "radiogroup");
    icons.setAttribute("aria-label", tr("Icon"));

    const colorLabel = h(doc, "p", "hsc-label", tr("Colour"));
    const colors = h(doc, "div", "hsc-colors");
    colors.setAttribute("role", "radiogroup");
    colors.setAttribute("aria-label", tr("Colour"));

    const own = h(doc, "label", "hsc-own");
    const ownBox = h(doc, "input");
    ownBox.type = "checkbox";
    ownBox.checked = Services.prefs.getBoolPref(
      "hune.spaces.ownContainer",
      true,
    );
    const ownText = h(doc, "span");
    ownText.append(
      h(doc, "strong", "", tr("Its own cookies and sign-ins")),
      h(
        doc,
        "span",
        "hsc-hint",
        tr("Sites in this space do not see the others' sessions."),
      ),
    );
    own.append(ownBox, ownText);

    const actions = h(doc, "div", "hsc-actions");
    const more = h(doc, "button", "hsc-more", tr("More options…"));
    more.type = "button";
    const cancel = h(doc, "button", "hsc-cancel", tr("Cancel"));
    cancel.type = "button";
    const ok = h(
      doc,
      "button",
      "hsc-ok",
      options.mode === "create" ? tr("Create") : tr("Save"),
    );
    ok.type = "submit";
    if (options.onMore) actions.append(more);
    actions.append(cancel, ok);

    card.append(
      head,
      nameInput,
      purposeLabel,
      purposes,
      iconLabel,
      icons,
      colorLabel,
      colors,
    );
    if (options.mode === "create") card.append(own);
    card.append(actions);
    overlay.append(card);

    const radio = (b: HTMLElement, on: boolean) =>
      b.setAttribute("aria-checked", String(on));

    const paint = () => {
      const color = COLORS[look.color] ?? COLORS.dusk;
      card.style.setProperty("--hsc-color", color);
      badge.replaceChildren(iconSvg(doc, look.icon));
      for (const b of purposes.children) {
        radio(
          b as HTMLElement,
          (b as HTMLElement).dataset.key === look.purpose,
        );
      }
      for (const b of icons.children) {
        radio(b as HTMLElement, (b as HTMLElement).dataset.key === look.icon);
      }
      for (const b of colors.children) {
        radio(b as HTMLElement, (b as HTMLElement).dataset.key === look.color);
      }
    };

    for (const [key, label] of PURPOSES) {
      const b = h(doc, "button", "hsc-chip", tr(label));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.key = key;
      b.addEventListener("click", () => {
        const suggested = lookForPurpose(key);
        look = {
          purpose: key,
          icon: iconTouched ? look.icon : suggested.icon,
          color: colorTouched ? look.color : suggested.color,
        };
        if (!nameInput.value.trim() || nameInput.dataset.suggested === "true") {
          nameInput.value = key === "other" ? "" : tr(label);
          nameInput.dataset.suggested = "true";
        }
        paint();
      });
      purposes.append(b);
    }
    for (const key of Object.keys(ICONS)) {
      const b = h(doc, "button", "hsc-icon");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-label", label(key));
      b.title = label(key);
      b.dataset.key = key;
      b.append(iconSvg(doc, key));
      b.addEventListener("click", () => {
        iconTouched = true;
        look = { ...look, icon: key };
        paint();
      });
      icons.append(b);
    }
    for (const [key, value] of Object.entries(COLORS)) {
      const b = h(doc, "button", "hsc-color");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-label", label(key));
      b.title = label(key);
      b.dataset.key = key;
      b.style.setProperty("--swatch", value);
      b.addEventListener("click", () => {
        colorTouched = true;
        look = { ...look, color: key };
        paint();
      });
      colors.append(b);
    }
    nameInput.addEventListener("input", () => {
      nameInput.dataset.suggested = "false";
    });

    let closed = false;
    const close = (result: SpaceCardResult | null) => {
      if (closed) return;
      closed = true;
      closeOpenCard = null;
      doc.removeEventListener("keydown", onKey, true);
      overlay.classList.add("closing");
      doc.defaultView?.setTimeout(() => overlay.remove(), 160);
      if (opener?.isConnected) opener.focus();
      resolve(result);
    };
    closeOpenCard = () => close(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(null);
        return;
      }
      // The card is modal: Tab stays inside it.
      if (e.key === "Tab") {
        const items = [...card.querySelectorAll<HTMLElement>(
          "input, button",
        )].filter((x) => !x.hidden && x.getClientRects().length);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = doc.activeElement;
        if (e.shiftKey && (active === first || !card.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !card.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    doc.addEventListener("keydown", onKey, true);
    cancel.addEventListener("click", () => close(null));
    more.addEventListener("click", () => {
      close(null);
      options.onMore?.();
    });
    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) close(null);
    });
    card.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = nameInput.value.trim() ||
        tr(PURPOSES.find(([k]) => k === look.purpose)?.[1] ?? "New space");
      close({ name, look, ownCookies: ownBox.checked });
    });

    paint();
    (doc.body ?? doc.documentElement)?.append(overlay);
    nameInput.focus();
    nameInput.select();
  });
}
