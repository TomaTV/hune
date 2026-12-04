// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck: plain JavaScript for Gecko (Services, IOUtils)
//
// Keeps Gecko's startup caches from one start to the next (issue #34).
// Floorp's runtime treats them as invalid unless <profile>/buildid2 holds
// the same bytes as <install>/browser/buildid2 (toolkit/xre/nsAppRunner.cpp,
// "NORANEKO PATCH [updater]"), and nothing wrote the profile copy: every
// start deleted startupCache/ and compiled every chrome script again. This
// writes the copy once per build. A new package has a new buildid2
// (hune/apply.ts), so the caches are dropped once after an update, as
// intended.
//
// Production builds only: dev and test builds load changing files and rely
// on the caches being dropped at every start.

const TAG = "[hune-startup-cache]";

export const HuneStartupCache = {
  async startup() {
    if (
      Services.prefs.getStringPref("nora.startup.mode", "") !== "production"
    ) {
      return;
    }
    const installed = Services.dirsvc.get("XCurProcD", Ci.nsIFile);
    installed.append("buildid2");
    const copy = Services.dirsvc.get("ProfD", Ci.nsIFile);
    copy.append("buildid2");
    try {
      if (!(await IOUtils.exists(installed.path))) return;
      const id = await IOUtils.read(installed.path);
      if (await IOUtils.exists(copy.path)) {
        const current = await IOUtils.read(copy.path);
        if (
          current.length === id.length && current.every((b, i) => b === id[i])
        ) {
          return;
        }
      }
      await IOUtils.write(copy.path, id, { tmpPath: `${copy.path}.tmp` });
    } catch (e) {
      console.error(TAG, e);
    }
  },
};
