/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Set on the window's root while the launcher is open. */
export const LAUNCHER_ATTR = "hune-launcher";
/** Off: Ctrl+T opens a plain new tab, as the "+" button does. */
export const LAUNCHER_PREF = "hune.launcher.enabled";
export const BACKDROP_ID = "hune-launcher-backdrop";

/** The parts of a key event the shortcut looks at. */
export type KeyLike = {
  key?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
};
