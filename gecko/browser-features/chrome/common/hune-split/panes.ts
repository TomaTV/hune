/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * What is left of a split once one tab leaves it: the other tabs in their
 * order, or nothing when a single tab would remain (a split of one is not a
 * split, so the last tab goes back to being a plain tab).
 */
export function remainingPanes<T>(tabs: readonly T[], leaving: T): T[] {
  const rest = tabs.filter((t) => t !== leaving);
  return rest.length >= 2 ? rest : [];
}
