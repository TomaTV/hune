// Hune default preferences: the first launch window (T8).
//
// Appended after hune.js, in the order of PREF_FILES in hune/apply.ts
// (design/refonte/PLAN.md, T0). Same rules as hune.js: one pref per line,
// each with its reason.

// The first launch window (hune/chrome/modules/HuneFirstRun.sys.mjs):
// "auto" opens it before the first browser window of a new profile, except
// under automation or headless; "always" for the QA run; "never" skips it.
pref("hune.firstrun.window", "auto");
// B8: Firefox's first start adds "<name> Private Browsing" to the Start
// menu, pointing at private_browsing.exe with the runtime's mask icon.
// True means "already made", so it is never made; private windows keep
// their own taskbar group.
pref("browser.privacySegmentation.createdShortcut", true);
