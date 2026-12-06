/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** What the folder rule reads of a tab, in the tab strip's order. */
export interface StripTab {
  pinned: boolean;
  hidden: boolean;
  /** The folder (tab group) id, or null for a loose tab. */
  group: string | null;
}

/**
 * The sidebar lists folders above loose tabs (redesign T2). For a new
 * folder: the index of the first visible loose tab it should move before,
 * or -1 when it already sits above every loose tab (or there is none).
 */
export function folderTarget(tabs: StripTab[], folder: string): number {
  const visible = tabs
    .map((t, i) => ({ ...t, i }))
    .filter((t) => !t.pinned && !t.hidden);
  const firstLoose = visible.find((t) => t.group === null);
  const firstOwn = visible.find((t) => t.group === folder);
  if (!firstLoose || !firstOwn || firstOwn.i < firstLoose.i) return -1;
  return firstLoose.i;
}
