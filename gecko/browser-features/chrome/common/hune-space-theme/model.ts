/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The space theme without a browser: presets, reading the pref, working
// out the colours for day or night, contrast, and the CSS variables the
// window and Hune's pages read (design/refonte/PLAN.md, T12).

import type {
  CustomColor,
  Mode,
  Preset,
  ResolvedTheme,
  SpaceTheme,
  Stop,
} from "./types.ts";

/** Each space's theme, JSON keyed by workspace id. */
export const THEMES_PREF = "hune.spaceTheme.looks";

/** Text on the frame (tokens.css --text). */
export const TEXT: Record<Mode, string> = { day: "#2B2118", night: "#F3EADF" };
/** Text on a control in the space's colour (tokens.css --on-accent). */
export const ON_INK: Record<Mode, string> = {
  day: "#FFFDF9",
  night: "#15121A",
};
/** The frame without a theme (tokens.css --frame). */
export const BASE: Record<Mode, string> = { day: "#F5ECDF", night: "#0E0C11" };

/** WCAG AA for text. */
export const MIN_TEXT_CONTRAST = 4.5;

/** The swatches of the panel, in its order (mock-up 07-space-theme). */
export const PRESETS: Preset[] = [
  {
    key: "sand",
    day: "#F2DCBC",
    night: "#2A2119",
    ink: { day: "#8A5E2E", night: "#D9B27E" },
    look: "ochre",
  },
  {
    key: "apricot",
    day: "#F8DCC0",
    night: "#3B2418",
    ink: { day: "#B8582A", night: "#E8A070" },
    look: "dusk",
  },
  {
    key: "sage",
    day: "#DCE5D0",
    night: "#17221B",
    ink: { day: "#4E6B4F", night: "#9CC0A0" },
    look: "sage",
  },
  {
    key: "rose",
    day: "#F4D3D0",
    night: "#2C1622",
    ink: { day: "#9A5446", night: "#E5A497" },
    look: "rose",
  },
  {
    key: "lavender",
    day: "#D6CBF2",
    night: "#17142F",
    ink: { day: "#7A58B4", night: "#B9A2EE" },
    look: "violet",
  },
  {
    key: "sky",
    day: "#CFE3EC",
    night: "#10202A",
    ink: { day: "#3A6A86", night: "#9CC4DA" },
    look: "sky",
  },
];

/** The preset a space's look colour suggests (hune-spaces/looks.ts COLORS). */
const PRESET_OF_LOOK: Record<string, string> = {
  dusk: "apricot",
  rose: "rose",
  ochre: "sand",
  sage: "sage",
  teal: "sky",
  sky: "sky",
  violet: "lavender",
  ink: "sand",
};

/** The eight quick directions of the panel. */
export const DIRECTIONS = [0, 45, 90, 135, 180, 225, 270, 315];

export const LIMITS = {
  blur: [0, 40],
  transparency: [0, 50],
} as const;

const HEX = /^#[0-9a-f]{6}$/i;

export function presetOf(key: string): Preset | undefined {
  return PRESETS.find((p) => p.key === key);
}

/** The theme a space starts from when the panel opens on it. */
export function defaultTheme(lookColor?: string): SpaceTheme {
  const key = (lookColor && PRESET_OF_LOOK[lookColor]) || "sand";
  return {
    fill: "plain",
    stops: [key, key],
    angle: 135,
    blur: 24,
    transparency: 16,
    glow: true,
    follow: true,
  };
}

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

/** 0 to 359, whole degrees. */
export function normalizeAngle(deg: number): number {
  if (!Number.isFinite(deg)) return 135;
  return ((Math.round(deg) % 360) + 360) % 360;
}

function parseStop(v: unknown): Stop | null {
  if (typeof v === "string") return presetOf(v) ? v : null;
  if (v && typeof v === "object") {
    const c = v as Record<string, unknown>;
    if (
      typeof c.day === "string" && HEX.test(c.day) &&
      typeof c.night === "string" && HEX.test(c.night)
    ) {
      return { day: c.day.toUpperCase(), night: c.night.toUpperCase() };
    }
  }
  return null;
}

function num(v: unknown, fallback: number, lo: number, hi: number): number {
  return typeof v === "number" && Number.isFinite(v)
    ? clamp(Math.round(v), lo, hi)
    : fallback;
}

/** One theme from JSON; null when it cannot be read. */
export function parseTheme(v: unknown): SpaceTheme | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const t = v as Record<string, unknown>;
  const stops = Array.isArray(t.stops) ? t.stops.map(parseStop) : [];
  const first = stops[0];
  if (!first) return null;
  const d = defaultTheme();
  return {
    fill: t.fill === "gradient" ? "gradient" : "plain",
    stops: [first, stops[1] ?? first],
    angle: typeof t.angle === "number" ? normalizeAngle(t.angle) : d.angle,
    blur: num(t.blur, d.blur, ...LIMITS.blur),
    transparency: num(t.transparency, d.transparency, ...LIMITS.transparency),
    glow: typeof t.glow === "boolean" ? t.glow : d.glow,
    follow: typeof t.follow === "boolean" ? t.follow : d.follow,
  };
}

/** Reads the pref; anything malformed is dropped. */
export function parseThemes(text: string): Record<string, SpaceTheme> {
  const out: Record<string, SpaceTheme> = {};
  let raw: unknown;
  try {
    raw = JSON.parse(text || "{}");
  } catch {
    return out;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const theme = parseTheme(value);
    if (theme) out[id] = theme;
  }
  return out;
}

/** The pref with one space's theme set, or removed (null). */
export function withTheme(
  text: string,
  id: string,
  theme: SpaceTheme | null,
): string {
  const all = parseThemes(text);
  if (theme) all[id] = theme;
  else delete all[id];
  return JSON.stringify(all);
}

// ---------------------------------------------------------------- colour

type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return "#" +
    [r, g, b].map((c) =>
      clamp(Math.round(c), 0, 255).toString(16).padStart(2, "0")
    ).join("").toUpperCase();
}

/** `a` mixed into `b`: amount 1 is all `a`. */
export function mix(a: string, b: string, amount: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex(
    [0, 1, 2].map((i) => x[i] * amount + y[i] * (1 - amount)) as RGB,
  );
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === x
    ? (y - z) / d + (y < z ? 6 : 0)
    : max === y
    ? (z - x) / d + 2
    : (x - y) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  if (s === 0) return rgbToHex([l * 255, l * 255, l * 255]);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return rgbToHex([f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]);
}

/**
 * A frame colour text can be read on: moved towards the theme's base
 * (light by day, dark by night) until the text reaches 4.5:1.
 */
export function readableFrame(hex: string, mode: Mode): string {
  let c = hex;
  for (let i = 1; contrast(TEXT[mode], c) < MIN_TEXT_CONTRAST && i <= 20; i++) {
    c = mix(BASE[mode], hex, i / 20);
  }
  return c;
}

/**
 * A control colour from any colour: same hue, darker by day and lighter
 * by night, until the text on it reaches 4.5:1.
 */
export function inkFor(hex: string, mode: Mode): string {
  const [h, s0] = rgbToHsl(hexToRgb(hex));
  const s = Math.max(s0, 0.4);
  const step = mode === "day" ? -0.02 : 0.02;
  let l = mode === "day" ? 0.5 : 0.62;
  let c = hslToHex(h, s, l);
  while (contrast(ON_INK[mode], c) < MIN_TEXT_CONTRAST && l > 0 && l < 1) {
    l += step;
    c = hslToHex(h, s, l);
  }
  return c;
}

/** A picked colour, kept for the theme it was picked in, made for the other. */
export function customColor(hex: string, pickedIn: Mode): CustomColor {
  const c = hex.toUpperCase();
  return pickedIn === "day"
    ? { day: c, night: mix(c, BASE.night, 0.22) }
    : { day: mix(c, BASE.day, 0.3), night: c };
}

export function stopColor(stop: Stop, mode: Mode): string {
  if (typeof stop === "string") {
    const p = presetOf(stop) ?? PRESETS[0];
    return p[mode];
  }
  return stop[mode];
}

/**
 * The colour of the controls: the last preset of the theme (the second
 * stop of a gradient, else the first), or one made from the last colour.
 */
export function inkOf(theme: SpaceTheme, mode: Mode): string {
  const used = theme.fill === "gradient"
    ? [theme.stops[1], theme.stops[0]]
    : [theme.stops[0]];
  for (const stop of used) {
    if (typeof stop === "string") {
      const p = presetOf(stop);
      if (p) return p.ink[mode];
    }
  }
  return inkFor(stopColor(used[0], mode), mode);
}

/** The look colour (hune-spaces/looks.ts COLORS) nearest to the theme. */
export function lookColorOf(theme: SpaceTheme): string {
  const used = theme.fill === "gradient"
    ? [theme.stops[1], theme.stops[0]]
    : [theme.stops[0]];
  for (const stop of used) {
    if (typeof stop === "string") {
      const p = presetOf(stop);
      if (p) return p.look;
    }
  }
  return "dusk";
}

export function resolve(theme: SpaceTheme, mode: Mode): ResolvedTheme {
  const g1 = readableFrame(stopColor(theme.stops[0], mode), mode);
  const g2 = theme.fill === "gradient"
    ? readableFrame(stopColor(theme.stops[1], mode), mode)
    : g1;
  return {
    g1,
    g2,
    angle: normalizeAngle(theme.angle),
    ink: inkOf(theme, mode),
    onInk: ON_INK[mode],
    glow: theme.glow,
    spread: Math.round(clamp(theme.blur, ...LIMITS.blur) * 1.25),
    opacity: 100 - clamp(theme.transparency, ...LIMITS.transparency),
  };
}

/** The variables set on the window's root (and on Hune's pages). */
export function cssVars(r: ResolvedTheme): Record<string, string> {
  return {
    "--g1": r.g1,
    "--g2": r.g2,
    "--angle": `${r.angle}deg`,
    "--sp-ink": r.ink,
    "--sp-on-ink": r.onInk,
    "--glow": r.glow ? r.ink : "transparent",
    "--frost-spread": `${r.spread}%`,
    "--frost-opacity": `${r.opacity}%`,
  };
}

/** The names cssVars sets, to clear them. */
export const CSS_VARS = Object.keys(cssVars(resolve(defaultTheme(), "day")));
