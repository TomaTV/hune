/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The lens's arithmetic, kept apart so it can be tested: which part of the
// page goes in the lens, and how the wheel changes the zoom.

import { MAX_ZOOM, MIN_ZOOM, type Rect } from "./types.ts";

/** Keeps a zoom level within the magnifier's range. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** The zoom levels the wheel steps through. */
export const ZOOM_STEPS = [1.5, 2, 2.5, 3, 4, 5, 6, 8];

/** One wheel notch: the next level up (wheel up) or down. */
export function wheelZoom(zoom: number, deltaY: number): number {
  const z = clampZoom(zoom);
  if (!deltaY) return z;
  if (deltaY < 0) return ZOOM_STEPS.find((s) => s > z + 0.01) ?? z;
  return [...ZOOM_STEPS].reverse().find((s) => s < z - 0.01) ?? z;
}

/**
 * The region of the page shown in the lens: lens/zoom wide, centred on the
 * pointer (x, y in the page's viewport), kept inside the viewport so the
 * lens never shows an empty edge.
 */
export function sourceRect(
  x: number,
  y: number,
  lens: number,
  zoom: number,
  viewport: { width: number; height: number },
): Rect {
  const size = lens / clampZoom(zoom);
  const width = Math.min(size, viewport.width);
  const height = Math.min(size, viewport.height);
  const left = Math.min(Math.max(x - width / 2, 0), viewport.width - width);
  const top = Math.min(Math.max(y - height / 2, 0), viewport.height - height);
  return { x: left, y: top, width, height };
}
