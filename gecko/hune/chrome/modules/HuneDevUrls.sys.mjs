// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck: plain JavaScript for Gecko (Services); the logic is tested by hune/devurls_test.ts
//
// Profiles that ran a build with the dev-server new tab bug (issue 57, finding
// 1) still carry a dev-server address (port 5186): as the new tab override
// pref, and as tabs saved in the session. This clears the pref and sends those tabs to
// about:newtab, once per start, and does nothing for a clean profile.

export const OVERRIDE_PREF = "hune.newtab.overrides.newtaburl";
export const NEW_TAB = "about:newtab";
const DEV_URL = /^https?:\/\/(?:localhost|127\.0\.0\.1):51\d\d(?:[/?#]|$)/i;
const TAG = "[hune-dev-urls]";

/** Whether an address is one of Floorp's dev servers (ports 5173 to 5192). */
export function isDevUrl(url) {
  return DEV_URL.test(String(url ?? ""));
}

/** Clears the new tab override when it points at a dev server. */
export function clearDevOverride(prefs) {
  if (!isDevUrl(prefs.getStringPref(OVERRIDE_PREF, ""))) return false;
  prefs.clearUserPref(OVERRIDE_PREF);
  return true;
}

/** Sends the restored tabs that sit on a dev server to the new tab page. */
export function fixRestoredTabs(windows, load) {
  let fixed = 0;
  for (const win of windows) {
    for (const tab of win.gBrowser?.tabs ?? []) {
      if (!isDevUrl(tab.linkedBrowser?.currentURI?.spec)) continue;
      load(win, tab);
      fixed++;
    }
  }
  return fixed;
}

function geckoDeps() {
  return {
    prefs: Services.prefs,
    obs: Services.obs,
    windows: () => [...Services.wm.getEnumerator("navigator:browser")],
    load: (win, tab) =>
      win.gBrowser.getBrowserForTab(tab).fixupAndLoadURIString(NEW_TAB, {
        triggeringPrincipal: Services.scriptSecurityManager
          .getSystemPrincipal(),
      }),
  };
}

export const RESTORED = "sessionstore-windows-restored";

/** At startup: the pref now, the tabs once the session is restored. */
export function register(deps = geckoDeps()) {
  try {
    if (clearDevOverride(deps.prefs)) {
      console.log(TAG, "cleared the dev-server new tab override");
    }
  } catch (e) {
    console.error(TAG, "pref", e);
  }
  const observer = {
    observe() {
      deps.obs.removeObserver(observer, RESTORED);
      try {
        const n = fixRestoredTabs(deps.windows(), deps.load);
        if (n) {
          console.log(TAG, `${n} restored tab(s) sent to the new tab page`);
        }
      } catch (e) {
        console.error(TAG, "session", e);
      }
    },
  };
  deps.obs.addObserver(observer, RESTORED);
  return observer;
}
