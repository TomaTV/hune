/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export type Mode = "day" | "night";

/** A colour the user picked: the value for each theme. */
export interface CustomColor {
  day: string;
  night: string;
}

/** A preset's key (model.ts PRESETS) or a picked colour. */
export type Stop = string | CustomColor;

/** How one space looks (design/refonte/07-space-theme.html). */
export interface SpaceTheme {
  fill: "plain" | "gradient";
  /** Plain uses the first stop only. */
  stops: [Stop, Stop];
  /** Gradient direction, CSS degrees (0 = towards the top). */
  angle: number;
  /** Frost, 0 to 40: how soft the gradient's transition is. */
  blur: number;
  /** Frost, 0 to 50 %: how much the frame lets through. */
  transparency: number;
  /** A soft light in the bottom-left corner, in the space's colour. */
  glow: boolean;
  /** Active tab, current space, toggles and primary buttons take the colour. */
  follow: boolean;
}

export interface Preset {
  key: string;
  day: string;
  night: string;
  /** Controls in this colour (dot, toggles, primary buttons). */
  ink: { day: string; night: string };
  /** The nearest colour of a space's look (hune-spaces/looks.ts COLORS). */
  look: string;
}

/** A theme worked out for day or night: what the CSS variables say. */
export interface ResolvedTheme {
  g1: string;
  g2: string;
  angle: number;
  ink: string;
  onInk: string;
  glow: boolean;
  /** Half-width of the gradient's transition, in %. */
  spread: number;
  /** How opaque the frame is, in %. */
  opacity: number;
}
