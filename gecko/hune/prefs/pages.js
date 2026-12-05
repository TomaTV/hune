// Hune default preferences: Hune's pages (settings, library, extensions,
// memory: T4 to T7, each in a section named after its task).
//
// Appended after hune.js, in the order of PREF_FILES in hune/apply.ts
// (design/refonte/PLAN.md, T0). Same rules as hune.js: one pref per line,
// each with its reason.

// --- T4: settings -----------------------------------------------------------
// The settings page reads these with the same fallbacks; the features that
// act on them (top bar, sidebar, spaces) are T1 and T2's. Declared here so
// the defaults are Hune's and about:config shows them.

// Where the address bar sits: "top" (in the top bar) or "side" (at the head
// of the sidebar). Set in Settings > Appearance and the layout menu.
pref("hune.urlbar.position", "top");
// Alignment of the address bar when it is on top: "left", "center", "right".
// Left is Thomas's choice of 2026-12-05.
pref("hune.urlbar.align", "left");
// Widest the address bar grows, in px (the mock-up's 1120).
pref("hune.urlbar.maxWidth", 1120);
// Top bar when the address is on the side: "normal", "reduced" (32 px) or
// "hidden" (its buttons move to the sidebar).
pref("hune.topbar.mode", "normal");
// Length in ms of the layout motion (0, 160, 240 or 320).
pref("hune.ui.animationMs", 240);
// Space bar: each space's icon instead of its colour dot.
pref("hune.spaces.showIcons", false);
