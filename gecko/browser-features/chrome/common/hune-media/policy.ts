/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Whether the tab the user just left gets its media paused: not when the
 * user keeps media playing (Settings), not in picture-in-picture, and not
 * when the tab is still on screen (split view) or already gone.
 */
export function pausesTab(tab: {
  keepPlaying: boolean;
  pictureInPicture: boolean;
  stillShown: boolean;
  gone: boolean;
}): boolean {
  return !tab.keepPlaying && !tab.pictureInPicture && !tab.stillShown &&
    !tab.gone;
}
