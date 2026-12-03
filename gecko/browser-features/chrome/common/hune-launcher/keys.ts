/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { KeyLike } from "./types.ts";

/** Ctrl+T (Cmd+T on macOS), without Shift or Alt. */
export function isNewTabKey(e: KeyLike, mac = false): boolean {
  const mod = mac ? e.metaKey : e.ctrlKey;
  return !!mod && !e.shiftKey && !e.altKey && e.key?.toLowerCase() === "t";
}

/** Pages a new tab shows before anything was typed. */
const UNTOUCHED = new Set(["about:newtab", "about:home", "about:blank"]);

/** True while the tab the launcher opened still shows its blank start. */
export function isUntouched(spec: string | undefined): boolean {
  return !spec || UNTOUCHED.has(spec);
}
