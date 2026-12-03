// SPDX-License-Identifier: MPL-2.0
//
// The arithmetic of Hune's zoom on a spot (HuneZoomChild.sys.mjs), kept
// apart so it can be tested (hune/features_test.ts).

export const MIN_SCALE = 1;
export const MAX_SCALE = 8;

/**
 * Keeps a scale within the zoom's range (1 = not zoomed).
 * @param {number} scale
 * @returns {number}
 */
export function clampScale(scale) {
  if (!Number.isFinite(scale)) return MIN_SCALE;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/**
 * The scale after one wheel event. A mouse notch zooms by a quarter; a
 * touchpad's small deltas zoom smoothly.
 * deltaMode: 0 pixels, 1 lines, 2 pages.
 * @param {number} scale
 * @param {number} deltaY
 * @param {number} [deltaMode]
 * @returns {number}
 */
export function wheelScale(scale, deltaY, deltaMode = 0) {
  // Lines or pages: a mouse notch, a quarter whatever its size. Pixels: a
  // touchpad or smooth wheel, in proportion, a notch at most per event.
  const next = deltaMode !== 0
    ? scale * (deltaY < 0 ? 1.25 : 1 / 1.25)
    : scale * Math.exp(-Math.max(-100, Math.min(100, deltaY)) * 0.0022);
  // Close to 1: snap back, so the page is not left at 101 %.
  return next < 1.02 ? MIN_SCALE : clampScale(next);
}

/**
 * Where the visual viewport goes so the point of the page under the
 * pointer stays under it. pageX/pageY: the point in page coordinates;
 * screenX/screenY: the pointer within the page's box (CSS px at scale 1).
 * @param {number} pageX
 * @param {number} pageY
 * @param {number} screenX
 * @param {number} screenY
 * @param {number} scale
 * @returns {{ x: number, y: number }}
 */
export function anchoredOffset(pageX, pageY, screenX, screenY, scale) {
  return { x: pageX - screenX / scale, y: pageY - screenY / scale };
}
