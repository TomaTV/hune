// SPDX-License-Identifier: MPL-2.0
//
// Which media elements pause when the user leaves their space, without
// browser globals so Deno tests can load it (hune/features_test.ts).

/**
 * A video that is playing: paused when its space is left. Sound alone
 * (<audio>, or a <video> with no picture) keeps playing: music goes on.
 * @param {{ localName: string, paused: boolean, ended: boolean, videoWidth?: number } | null | undefined} media
 * @returns {boolean}
 */
export function pausesOnSpaceLeave(media) {
  return !!media && media.localName === "video" && !media.paused &&
    !media.ended && (media.videoWidth ?? 0) > 0;
}
