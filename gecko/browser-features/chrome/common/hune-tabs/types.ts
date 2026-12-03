/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Off: folding a tab folder leaves its tabs loaded, as in Firefox. */
export const FOLDER_SLEEP_PREF = "hune.tabs.folderSleep";

/** The parts of a tab the folder rule looks at. */
export type TabLike = {
  selected?: boolean;
  pinned?: boolean;
  hasAttribute(name: string): boolean;
  linkedBrowser?: unknown;
};
