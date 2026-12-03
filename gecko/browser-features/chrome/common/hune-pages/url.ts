/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Hune's page names. `hune://<name>` typed in the address bar opens
 * `about:<name>` (see JOURNAL.md, G9: a real hune: protocol would need
 * C++ in the engine, which Hune does not build).
 */
export const HUNE_PAGES: Record<string, string> = {
  settings: "about:settings",
  config: "about:config",
  newtab: "about:newtab",
  welcome: "about:welcome",
  hub: "about:hub",
  history: "about:history",
  bookmarks: "about:bookmarks",
  downloads: "about:downloads",
  passwords: "about:logins",
  extensions: "about:addons",
  memory: "about:usage",
};

/** about: address for a typed hune:// address, or null if it is not one. */
export function huneToAbout(typed: string): string | null {
  const m = /^\s*hune:\/{0,2}([a-z-]+)\/?([?#].*)?\s*$/i.exec(typed);
  if (!m) return null;
  const name = m[1].toLowerCase();
  if (!Object.hasOwn(HUNE_PAGES, name)) return null;
  return HUNE_PAGES[name] + (m[2] ?? "");
}

/** The keys of a keydown, as far as library shortcuts care. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Firefox's history and bookmarks shortcuts, sent to Hune's pages instead:
 * Ctrl+H and Ctrl+Shift+H (history), Ctrl+B and Ctrl+Shift+O (bookmarks).
 * Cmd on macOS.
 */
export function libraryShortcut(e: KeyLike): string | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === "h") return "about:history";
  if (key === "b" && !e.shiftKey) return "about:bookmarks";
  if (key === "o" && e.shiftKey) return "about:bookmarks";
  return null;
}
