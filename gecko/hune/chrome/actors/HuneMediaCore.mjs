// SPDX-License-Identifier: MPL-2.0
//
// Which media elements "pause media when the user leaves the tab" pauses,
// without browser globals so Deno tests can load it (hune/features_test.ts).

/**
 * A media element that plays with sound: paused when its tab is left.
 * @param {{ paused: boolean, ended: boolean, muted: boolean, volume: number } | null | undefined} media
 * @returns {boolean}
 */
export function pausesOnLeave(media) {
  return !!media && !media.paused && !media.ended && !media.muted &&
    media.volume > 0;
}

