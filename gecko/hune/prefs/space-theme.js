// Hune default preferences: the space theme panel (T12).
//
// Appended after hune.js, in the order of PREF_FILES in hune/apply.ts
// (design/refonte/PLAN.md, T0). Same rules as hune.js: one pref per line,
// each with its reason.

// Each space's theme (colour or gradient, frost, glow, controls that follow
// the colour), JSON keyed by workspace id, written by the theme panel
// (hune-space-theme). Empty: every space keeps the frame's own colour.
pref("hune.spaceTheme.looks", "{}");
