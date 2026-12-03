/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const SECTION_ID = "hune-site-section";
export const READER_SHEET = "chrome://hune/content/reader.css";
/** Firefox's site panel (the shield in the address field). */
export const TRUST_PANEL_ID = "trustpanel-popup";

/** The page zoom as a whole percentage. */
export function zoomPercent(zoom: number): number {
  return Math.round((Number.isFinite(zoom) && zoom > 0 ? zoom : 1) * 100);
}
