/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Window shortcuts that pages also use (Ctrl+B bold, Ctrl+K insert link,
// Ctrl+H find and replace) go through Firefox's own <key> elements: Firefox
// gives a web page the key first and runs the <key>'s command only if the
// page did not use it, in the page's process or in the browser's. Hune
// takes over that command instead of the keydown, so it acts exactly when
// Firefox would have, and never steals a key a page used. (A keydown
// listener on the window sees the key before the page, and the reply
// Firefox gets back from the page never reaches it: checked with xdotool,
// JOURNAL.md 2026-12-04.)

/**
 * Runs `actions[id]` instead of the command of Firefox's <key id=...>. An
 * action that returns false leaves the key to Firefox. Returns the cleanup.
 */
export function takeKeyCommands(
  win: Window,
  actions: Record<string, () => void | boolean>,
): () => void {
  const onCommand = (e: Event) => {
    // A <key> with a command="" attribute fires on that <command>; its
    // sourceEvent is the key's (Ctrl+K: Tools:Search from key_search).
    const source = (e as Event & { sourceEvent?: Event | null }).sourceEvent;
    const key = (source?.target as Element | null)?.localName === "key"
      ? source?.target as Element
      : e.target as Element | null;
    const run = actions[key?.id ?? ""];
    if (!run || run() === false) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  win.addEventListener("command", onCommand, true);
  return () => win.removeEventListener("command", onCommand, true);
}
