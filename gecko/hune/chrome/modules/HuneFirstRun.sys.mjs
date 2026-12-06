// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck: plain JavaScript for Gecko (Services, ChromeUtils); the logic is tested by hune/firstrun_test.ts
//
// The first launch window (design/refonte/PLAN.md, T8): Hune's welcome
// (hune/chrome/pages/welcome.html) in a window of its own, 1080 x 700,
// with Windows' own minimise and close buttons and no maximise, before the
// first browser window.
//
// How it comes first without C++: a command-line handler that runs before
// the browser's own ("a-" sorts before "m-browser") opens the window as a
// modal window with no parent. Gecko spins the event loop until it closes,
// as Firefox did for years with its import wizard at first start; only
// then does the browser's handler open the browser window, with the theme,
// language and search engine already chosen. Imported tabs and the first
// spaces need a browser window: they wait here until it has started.
//
// Not opened under automation (Marionette) or headless, where nothing can
// close it, unless hune.firstrun.window says "always" (the QA run does).

export const DONE_PREF = "hune.onboarding.done";
export const SHOWN_PREF = "hune.onboarding.shown";
/** "auto" (default), "always" (tests) or "never". */
export const WINDOW_PREF = "hune.firstrun.window";
/** Tests only: closes the window that many milliseconds after it loads. */
export const TEST_CLOSE_PREF = "hune.firstrun.testCloseMs";
/** Tests only: where to save a picture of the window before that. */
export const TEST_SHOT_PREF = "hune.firstrun.testShot";
export const WINDOW_URL = "chrome://hune-pages/content/welcome.html";
export const WIDTH = 1080;
export const HEIGHT = 700;
/** Native minimise and close; a dialog has no maximise and keeps its size. */
export const FEATURES =
  `chrome,dialog,centerscreen,titlebar,minimizable,close,width=${WIDTH},height=${HEIGHT}`;
/** Event the hune-spaces feature listens to in the browser window. */
export const SPACES_EVENT = "hune-spaces-setup";
export const MAX_TABS = 300;
const HANDLER_ENTRY = "a-hune-firstrun";
const HANDLER_CONTRACT = "@hune/first-run-command-line-handler;1";
const TAG = "[HuneFirstRun]";

/**
 * Whether the first launch window opens before the browser window: on the
 * first launch of a profile that has neither finished nor been shown the
 * welcome, and not under automation or headless unless asked.
 */
export function shouldOpen(
  { done, shown, mode, initialLaunch, automation, headless },
) {
  if (mode === "never" || !initialLaunch || done || shown) return false;
  if (mode === "always") return true;
  return !automation && !headless;
}

/** The tabs a Firefox-family session held, at most `max`, web pages only. */
export function tabsFromSession(state, max = MAX_TABS) {
  const tabs = [];
  for (const w of state?.windows ?? []) {
    for (const tab of w.tabs ?? []) {
      const entries = tab.entries ?? [];
      const entry = entries[(tab.index ?? entries.length) - 1];
      if (!entry?.url || !/^(https?|ftp|file):/i.test(entry.url)) continue;
      tabs.push({
        url: entry.url,
        title: entry.title || entry.url,
        pinned: !!tab.pinned,
      });
      if (tabs.length >= max) return tabs;
    }
  }
  return tabs;
}

/**
 * The names of the first spaces from the welcome's cards, in order, trimmed,
 * without blanks or repeats, at most five (hune-spaces takes five).
 */
export function spaceNames(cards) {
  const out = [];
  for (const c of cards) {
    const name = String(c.name ?? "").trim().slice(0, 40);
    if (!c.on || !name || out.includes(name)) continue;
    out.push(name);
  }
  return out.slice(0, 5);
}

/**
 * What closing the window with its own button does: during an import it
 * waits (or asks to cancel); otherwise it keeps the choices made, with the
 * defaults for the steps not reached (uBlock Origin when its box is ticked,
 * as it is by default). The first spaces are made only once their step was
 * confirmed; theme and language are already applied when chosen.
 */
export function closePlan({ importing, adblockTicked, spacesConfirmed }) {
  if (importing) return { ask: true, adblock: false, spaces: false };
  return { ask: false, adblock: !!adblockTicked, spaces: !!spacesConfirmed };
}

/** What happened at the last start, read by the QA run. */
export const lastRun = {
  opened: 0,
  closed: 0,
  browserWindowsAtOpen: -1,
  browserWindowsAtClose: -1,
  shot: "",
};

const pending = { tabs: [], spaces: null, watching: false };

function browserWindows() {
  let n = 0;
  for (const _ of Services.wm.getEnumerator("navigator:browser")) n++;
  return n;
}

function automated() {
  if (Services.env.exists("MOZ_MARIONETTE")) return true;
  try {
    return ChromeUtils.importESModule(
      "chrome://remote/content/components/Marionette.sys.mjs",
    ).Marionette.enabled === true;
  } catch (_) {
    return false;
  }
}

function headless() {
  if (Services.env.get("MOZ_HEADLESS") === "1") return true;
  try {
    return Cc["@mozilla.org/gfx/info;1"].getService(Ci.nsIGfxInfo)
      .isHeadless === true;
  } catch (_) {
    return false;
  }
}

/** Tests only: a picture of the window as a PNG file, then close it. */
function testHooks(win) {
  const ms = Services.prefs.getIntPref(TEST_CLOSE_PREF, 0);
  if (ms <= 0) return;
  const shot = Services.prefs.getStringPref(TEST_SHOT_PREF, "");
  win.addEventListener("load", () => {
    win.setTimeout(async () => {
      try {
        if (shot) {
          const bitmap = await win.browsingContext.currentWindowGlobal
            .drawSnapshot(null, 1, "white");
          const canvas = win.document.createElementNS(
            "http://www.w3.org/1999/xhtml",
            "canvas",
          );
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext("2d").drawImage(bitmap, 0, 0);
          const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
          await IOUtils.write(shot, new Uint8Array(await blob.arrayBuffer()));
          lastRun.shot = shot;
        }
      } catch (e) {
        console.error(TAG, "test picture", e);
      }
      // As the window's own close button does: the page may hold it open
      // a moment to apply the choices.
      const close = new win.Event("close", { cancelable: true });
      if (win.dispatchEvent(close)) win.close();
    }, ms);
  }, { once: true });
}

/**
 * Opens the window and returns once it has closed. If it cannot open, the
 * welcome is not marked as shown, so hune-theme opens it in the first tab.
 */
export function openModal() {
  Services.prefs.setBoolPref(SHOWN_PREF, true);
  lastRun.opened = Date.now();
  lastRun.browserWindowsAtOpen = browserWindows();
  const observer = (subject, topic) => {
    if (topic !== "domwindowopened") return;
    Services.ww.unregisterNotification(observer);
    testHooks(subject);
  };
  Services.ww.registerNotification(observer);
  // Closing the only window must not end the application: the browser
  // window opens right after.
  Services.startup.enterLastWindowClosingSurvivalArea();
  try {
    Services.ww.openWindow(
      null,
      WINDOW_URL,
      "_blank",
      `${FEATURES},modal`,
      null,
    );
  } catch (e) {
    console.error(TAG, "window", e);
    Services.prefs.setBoolPref(SHOWN_PREF, false);
    lastRun.opened = 0;
    return false;
  } finally {
    Services.ww.unregisterNotification(observer);
    Services.startup.exitLastWindowClosingSurvivalArea();
  }
  lastRun.closed = Date.now();
  lastRun.browserWindowsAtClose = browserWindows();
  // Closed with its own button or finished: it does not come back by itself.
  Services.prefs.setBoolPref(DONE_PREF, true);
  return true;
}

function onCommandLine(cmdLine) {
  const open = shouldOpen({
    done: Services.prefs.getBoolPref(DONE_PREF, false),
    shown: Services.prefs.getBoolPref(SHOWN_PREF, false),
    mode: Services.prefs.getStringPref(WINDOW_PREF, "auto"),
    initialLaunch: cmdLine.state === Ci.nsICommandLine.STATE_INITIAL_LAUNCH,
    automation: automated(),
    headless: headless(),
  });
  if (open) openModal();
}

/** Called once at startup by NoranekoStartup.sys.mts. */
export function register() {
  const handler = {
    handle(cmdLine) {
      try {
        onCommandLine(cmdLine);
      } catch (e) {
        console.error(TAG, e);
      }
    },
    helpInfo: "",
    QueryInterface: ChromeUtils.generateQI(["nsICommandLineHandler"]),
  };
  Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(
    Services.uuid.generateUUID(),
    "Hune first launch window",
    HANDLER_CONTRACT,
    { createInstance: (iid) => handler.QueryInterface(iid) },
  );
  Services.catMan.addCategoryEntry(
    "command-line-handler",
    HANDLER_ENTRY,
    HANDLER_CONTRACT,
    false,
    true,
  );
}

/** "Run the welcome again" (Settings): the same window, beside the browser. */
export function openWindow() {
  const parent = Services.wm.getMostRecentBrowserWindow();
  return Services.ww.openWindow(parent, WINDOW_URL, "_blank", FEATURES, null);
}

/** The first browser window that has finished starting, or null. */
function readyBrowserWindow() {
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    if (win.gBrowserInit?.delayedStartupFinished && !win.closed) return win;
  }
  return null;
}

/** Imported tabs, sleeping until selected; pinned ones stay pinned. */
export function openTabs(win, tabs) {
  const principal = Services.scriptSecurityManager.getSystemPrincipal();
  let count = 0;
  for (const tab of tabs.slice(0, MAX_TABS)) {
    try {
      const added = win.gBrowser.addTab(tab.url, {
        createLazyBrowser: true,
        lazyTabTitle: tab.title,
        triggeringPrincipal: principal,
        skipAnimation: true,
        inBackground: true,
      });
      if (tab.pinned) win.gBrowser.pinTab(added);
      count++;
    } catch (_) { /* one bad entry does not stop the others */ }
  }
  return count;
}

/** Sends the first spaces once the spaces bar is drawn (up to 10 s). */
function sendSpaces(win, names, tries = 0) {
  if (win.closed) return;
  if (!win.document.getElementById("hune-spaces") && tries < 40) {
    win.setTimeout(() => sendSpaces(win, names, tries + 1), 250);
    return;
  }
  win.dispatchEvent(
    new win.CustomEvent(SPACES_EVENT, { detail: JSON.stringify(names) }),
  );
}

function applyPending(win) {
  const tabs = pending.tabs.splice(0);
  if (tabs.length) openTabs(win, tabs);
  const names = pending.spaces;
  pending.spaces = null;
  if (names?.length) sendSpaces(win, names);
}

function watch() {
  if (pending.watching) return;
  pending.watching = true;
  const observer = (subject) => {
    Services.obs.removeObserver(observer, "browser-delayed-startup-finished");
    pending.watching = false;
    applyPending(subject);
  };
  Services.obs.addObserver(observer, "browser-delayed-startup-finished");
}

function deliver() {
  const win = readyBrowserWindow();
  if (win) applyPending(win);
  else watch();
}

/** Tabs read by the importer: now, or in the browser window once it opens. */
export function addTabs(tabs) {
  pending.tabs.push(...tabs.slice(0, MAX_TABS));
  deliver();
  return Math.min(tabs.length, MAX_TABS);
}

/** The first spaces: now, or in the browser window once it opens. */
export function setupSpaces(names) {
  if (!names.length) return;
  pending.spaces = names;
  deliver();
}

export const HuneFirstRun = {
  register,
  openWindow,
  addTabs,
  setupSpaces,
  lastRun,
};
