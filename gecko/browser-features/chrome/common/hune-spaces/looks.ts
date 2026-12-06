/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How each space looks: an icon, a colour and what it is for, chosen when
// the space is created. Kept by Hune in a pref (hune.spaces.looks, JSON,
// keyed by the workspace id) next to Floorp's workspace data, which Hune
// does not change. The window takes the colour of the current space.
//
// The icons are Hune's own: 24 px grid, drawn with a 1.6 px stroke.

export const LOOKS_PREF = "hune.spaces.looks";

/**
 * The rest of a space's look (gradient, orientation, frost, glow...), set
 * by the space theme panel (T12) through api.ts. Kept as it is written:
 * short names, plain values.
 */
export type SpaceTheme = Record<string, string | number | boolean>;

export interface SpaceLook {
  icon: string;
  color: string;
  purpose: string;
  theme?: SpaceTheme;
}

/** A theme as kept: at most 32 entries, names and texts of a fair size. */
export function parseTheme(value: unknown): SpaceTheme | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const out: SpaceTheme = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (Object.keys(out).length >= 32 || !/^[\w-]{1,32}$/.test(k)) continue;
    if (typeof v === "boolean" || (typeof v === "number" && isFinite(v))) {
      out[k] = v;
    } else if (typeof v === "string" && v.length <= 200) {
      out[k] = v;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/** Icon key to SVG path data (stroke only, round caps). */
export const ICONS: Record<string, string> = {
  gust: "M3 15c4-5 8-5 12-2s5 2 6 1M3 19c4-3 8-3 12-1M7 9c3-3 6-3 9-1",
  briefcase: "M4 8h16v11H4zM9 8V5.5h6V8M4 13h16",
  home: "M4.5 11 12 5l7.5 6v8.5h-15zM10 19.5v-5h4v5",
  book:
    "M5 5.5A2.5 2.5 0 0 1 7.5 3H18v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 20.5A2.5 2.5 0 0 1 7.5 18H18",
  code: "m9 8-4 4 4 4M15 8l4 4-4 4M13 6l-2 12",
  leaf: "M5 19C5 11 11 5 19 5c0 8-6 14-14 14zM5 19l8-8",
  star:
    "m12 4 2.3 4.9 5.4.6-4 3.7 1.1 5.3L12 15.8l-4.8 2.7 1.1-5.3-4-3.7 5.4-.6z",
  heart:
    "M12 19s-7-4.3-7-9.4A3.7 3.7 0 0 1 12 7.4a3.7 3.7 0 0 1 7 2.2c0 5.1-7 9.4-7 9.4z",
  music:
    "M9 17.5V6l10-2v11.5M9 17.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM19 15.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  cart:
    "M3.5 4.5h2.2l2 10.5h10l2-7.5H6.6M9.5 19a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM17.5 19a1 1 0 1 1-2 0 1 1 0 0 1 2 0z",
  plane: "M3.5 12.5 20.5 5l-7.5 17-2.6-7.4z",
  camera:
    "M4 8.5h3.5l2-2.5h5l2 2.5H20v10H4zM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z",
  chat: "M5 5.5h14v10h-8l-4.5 3.5v-3.5H5z",
  game:
    "M8 9h8a4 4 0 0 1 0 8c-1.8 0-2.4-1.8-4-1.8S9.8 17 8 17a4 4 0 0 1 0-8zM8 11.3v3M6.5 12.8h3M15.5 12h.01M17 13.6h.01",
  coffee:
    "M5 9.5h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 11h1.3a2.2 2.2 0 0 1 0 4.4H16M8.5 4.5v2M11.5 4.5v2",
  sun:
    "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
};

/** Colour key to its value (day; the night look mixes it with white). */
export const COLORS: Record<string, string> = {
  dusk: "#E0763A",
  rose: "#D2697D",
  ochre: "#C8962C",
  sage: "#6F9A6B",
  teal: "#2F9A92",
  sky: "#4C8CC4",
  violet: "#8C7BD6",
  ink: "#7A6A58",
};

/** What a space can be for, with the look it suggests. */
export const PURPOSES: [string, string, string, string][] = [
  // key, label, icon, colour
  ["work", "Work", "briefcase", "sky"],
  ["personal", "Personal", "home", "dusk"],
  ["studies", "Studies", "book", "violet"],
  ["projects", "Projects", "code", "teal"],
  ["shopping", "Shopping", "cart", "ochre"],
  ["leisure", "Leisure", "music", "rose"],
  ["travel", "Travel", "plane", "sage"],
  ["other", "Other", "gust", "ink"],
];

export const DEFAULT_LOOK: SpaceLook = {
  icon: "gust",
  color: "dusk",
  purpose: "other",
};

/** The suggested look for a purpose. */
export function lookForPurpose(purpose: string): SpaceLook {
  const p = PURPOSES.find(([key]) => key === purpose);
  return p ? { purpose: p[0], icon: p[2], color: p[3] } : { ...DEFAULT_LOOK };
}

/** Reads the pref; anything malformed or unknown is dropped. */
export function parseLooks(text: string): Record<string, SpaceLook> {
  const out: Record<string, SpaceLook> = {};
  let raw: unknown;
  try {
    raw = JSON.parse(text || "{}");
  } catch {
    return out;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const v = value as Record<string, unknown>;
    const icon = typeof v.icon === "string" && v.icon in ICONS ? v.icon : null;
    const color = typeof v.color === "string" && v.color in COLORS
      ? v.color
      : null;
    if (!icon || !color) continue;
    const purpose = typeof v.purpose === "string" &&
        PURPOSES.some(([key]) => key === v.purpose)
      ? v.purpose
      : "other";
    const theme = parseTheme(v.theme);
    out[id] = theme
      ? { icon, color, purpose, theme }
      : { icon, color, purpose };
  }
  return out;
}

/** What a caller may change in a look; `theme: null` removes the theme. */
export interface LookPatch {
  icon?: string;
  color?: string;
  theme?: SpaceTheme | null;
}

/**
 * A look with a patch applied: an unknown icon or colour is ignored, a
 * theme is replaced whole (checked by parseTheme).
 */
export function mergeLook(look: SpaceLook, patch: LookPatch): SpaceLook {
  const next: SpaceLook = {
    icon: patch.icon && patch.icon in ICONS ? patch.icon : look.icon,
    color: patch.color && patch.color in COLORS ? patch.color : look.color,
    purpose: look.purpose,
  };
  const theme = patch.theme === null
    ? undefined
    : parseTheme(patch.theme ?? look.theme);
  if (theme) next.theme = theme;
  return next;
}

/** The look of a space, or the default one. */
export function lookOf(
  looks: Record<string, SpaceLook>,
  id: string | null,
): SpaceLook {
  return (id && looks[id]) || DEFAULT_LOOK;
}
