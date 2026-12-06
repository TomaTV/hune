/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune's own shortcuts, changed or turned off in Settings > Shortcuts
// (issue #32). Each one is a Firefox <key> whose command Hune takes over
// (keys.ts). A changed shortcut disables that <key> and adds Hune's own
// in a keyset of its own; turned off, it only disables Firefox's. Pages
// keep the key first either way (a <key> runs only when the page did not
// use the key). The settings page reads the same pref and checks
// conflicts against the window's keys (hune/chrome/pages/settings.js).

/** The pref: JSON, action -> combo or "off"; a missing action is the default. */
export const SHORTCUTS_PREF = "hune.shortcuts";

/** A <key>'s keys: a character (key) or a named key (keycode), and modifiers. */
export interface Combo {
  key?: string;
  keycode?: string;
  modifiers: string;
}

export type ShortcutChoice = Combo | "off";

/**
 * Keys Hune adds with no Firefox <key> behind them: the next and previous
 * space. Always on, listed in Settings. Ctrl+1 to Ctrl+9 go to a space too,
 * through Firefox's own keys (SPACE_NUMBER_KEYS in controller.ts).
 */
export const SPACE_KEYS: { id: string; keycode: string; modifiers: string }[] =
  [
    { id: "hune-key-space-next", keycode: "VK_RIGHT", modifiers: "accel,alt" },
    { id: "hune-key-space-prev", keycode: "VK_LEFT", modifiers: "accel,alt" },
  ];

/** Hune's changeable shortcuts: Firefox's <key> they start on, Hune's own id. */
export const HUNE_SHORTCUTS: Record<string, { firefox: string; own: string }> =
  {
    palette: { firefox: "key_search", own: "hune-key-palette" },
    compact: { firefox: "viewBookmarksSidebarKb", own: "hune-key-compact" },
    history: { firefox: "key_gotoHistory", own: "hune-key-history" },
  };

const KEYCODE = /^VK_F([1-9]|1[0-9]|2[0-4])$/;
const MODIFIERS = new Set(["accel", "alt", "shift", "control", "meta"]);

function validCombo(v: unknown): v is Combo {
  if (!v || typeof v !== "object") return false;
  const c = v as Record<string, unknown>;
  if (typeof c.modifiers !== "string") return false;
  const mods = c.modifiers.split(/[,\s]+/).filter(Boolean);
  if (!mods.every((m) => MODIFIERS.has(m))) return false;
  if (typeof c.key === "string") {
    // A character needs a modifier other than Shift, or it would take
    // the key from every text field the page does not handle itself.
    return /^[A-Z0-9]$/.test(c.key) && mods.some((m) => m !== "shift");
  }
  return typeof c.keycode === "string" && KEYCODE.test(c.keycode);
}

/** The user's choices, keeping only Hune's actions and valid combos. */
export function parseShortcuts(json: string): Record<string, ShortcutChoice> {
  const out: Record<string, ShortcutChoice> = {};
  let raw: unknown;
  try {
    raw = JSON.parse(json || "{}");
  } catch {
    return out;
  }
  if (!raw || typeof raw !== "object") return out;
  for (const [action, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!Object.hasOwn(HUNE_SHORTCUTS, action)) continue;
    if (v === "off") out[action] = "off";
    else if (validCombo(v)) {
      out[action] = v.key
        ? { key: v.key, modifiers: v.modifiers }
        : { keycode: v.keycode, modifiers: v.modifiers };
    }
  }
  return out;
}

/**
 * Applies the choices to a browser window and returns the cleanup. Hune's
 * keyset is rebuilt whole at each change.
 */
export function applyShortcuts(doc: Document): () => void {
  let keyset: Element | null = null;
  const apply = () => {
    const choices = parseShortcuts(
      Services.prefs.getStringPref(SHORTCUTS_PREF, "{}"),
    );
    const next = doc.createXULElement("keyset");
    next.id = "hune-keyset";
    for (const k of SPACE_KEYS) {
      const key = doc.createXULElement("key");
      key.id = k.id;
      key.setAttribute("keycode", k.keycode);
      key.setAttribute("modifiers", k.modifiers);
      next.append(key);
    }
    for (const [action, ids] of Object.entries(HUNE_SHORTCUTS)) {
      const choice = choices[action];
      const firefox = doc.getElementById(ids.firefox);
      if (choice) firefox?.setAttribute("disabled", "true");
      else firefox?.removeAttribute("disabled");
      if (!choice || choice === "off") continue;
      const key = doc.createXULElement("key");
      key.id = ids.own;
      if (choice.key) key.setAttribute("key", choice.key);
      else key.setAttribute("keycode", choice.keycode ?? "");
      key.setAttribute("modifiers", choice.modifiers);
      // No oncommand (the window's CSP refuses it): the key still sends a
      // command event, which keys.ts takes.
      next.append(key);
    }
    const anchor = doc.getElementById("mainKeyset");
    if (keyset) keyset.replaceWith(next);
    else if (anchor) anchor.after(next);
    else doc.documentElement?.append(next);
    keyset = next;
  };
  const observer = { observe: apply };
  apply();
  Services.prefs.addObserver(SHORTCUTS_PREF, observer);
  return () => {
    Services.prefs.removeObserver(SHORTCUTS_PREF, observer);
    keyset?.remove();
    for (const ids of Object.values(HUNE_SHORTCUTS)) {
      doc.getElementById(ids.firefox)?.removeAttribute("disabled");
    }
  };
}
