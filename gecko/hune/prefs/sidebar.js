// Hune default preferences: the sidebar, spaces, tabs and compact mode
// (T2).
//
// Appended after hune.js, in the order of PREF_FILES in hune/apply.ts
// (design/refonte/PLAN.md, T0). Same rules as hune.js: one pref per line,
// each with its reason.

// Length in ms of the layout motion (sidebar in and out of compact mode,
// the sidebar peeking over the page): 0, 160, 240 or 320 (Thomas's notes 13
// and V9: one motion at a time, its length a setting). Replaces
// hune.ui.animation.duration.
pref("hune.ui.animationMs", 240);
// Compact mode hides the sidebar only by default ("left"); "full" hides the
// top bar too. Ctrl+B and the layout menu (right click on the sidebar).
pref("hune.compact.mode", "left");
// The address field on top (default) or at the head of the sidebar
// ("sidebar"): the layout menu and Settings > Appearance.
pref("hune.urlbar.position", "top");
// The space bar shows a dot per space; on, each space's icon instead.
pref("hune.spaces.icons", false);
// Sleeping tabs stay in the list, greyed (mock-up 01): no fold under an
// "Earlier" heading unless turned on.
pref("hune.tabs.foldEarlier", false);
// No bookmarks bar under the address field (Thomas's notes 7 and V3);
// bookmarks live in hune://bookmarks and the star.
pref("browser.toolbars.bookmarks.visibility", "never");
