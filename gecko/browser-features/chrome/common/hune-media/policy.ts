/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Whether a tab of the space the user just left gets its videos paused:
 * only when Settings has it on (the default), and not when the tab's video
 * is in picture-in-picture (the user took it along).
 */
export function pausesSpaceTab(tab: {
  enabled: boolean;
  inLeftSpace: boolean;
  pictureInPicture: boolean;
}): boolean {
  return tab.enabled && tab.inLeftSpace && !tab.pictureInPicture;
}
