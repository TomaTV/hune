// SPDX-License-Identifier: MPL-2.0
//
// QA module of hune/qa.ts: check `newtab`: the new tab and the welcome tour through the real entry points.

import * as path from "@std/path";
import { MarionetteClient } from "../tools/src/browser_connector.ts";
import {
  chromeNow,
  consoleErrors,
  type Finding,
  finding,
  OUT,
  poll,
  quit,
  sleep,
  start,
} from "./qa-core.ts";

/**
 * A Zen-like profile written by hand (no real profile is ever read): a
 * profiles.ini, places.sqlite with bookmarks and history, cookies.sqlite,
 * and a session with pinned tabs and Zen's space fields. Hune's importer is
 * pointed at it by replacing the AppData folder of the directory service in
 * this session only. Returns the fake AppData folder.
 */
export const ZEN_FIXTURE = `return (async () => {
  const root = PathUtils.join(PathUtils.tempDir, "hune-qa-appdata-" + Date.now());
  const zen = PathUtils.join(root, "zen");
  const dir = PathUtils.join(zen, "Profiles", "qa.Default (release)");
  await IOUtils.makeDirectory(dir, { createAncestors: true });
  await IOUtils.writeUTF8(PathUtils.join(zen, "profiles.ini"),
    "[Profile0]\\nName=Default (release)\\nIsRelative=1\\nPath=Profiles/qa.Default (release)\\nDefault=1\\n\\n[General]\\nStartWithLastProfile=1\\nVersion=2\\n");
  const { Sqlite } = ChromeUtils.importESModule("resource://gre/modules/Sqlite.sys.mjs");
  const db = await Sqlite.openConnection({ path: PathUtils.join(dir, "places.sqlite") });
  await db.execute("CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT)");
  await db.execute("CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, guid TEXT, dateAdded INTEGER)");
  await db.execute("CREATE TABLE moz_historyvisits (id INTEGER PRIMARY KEY, place_id INTEGER, visit_date INTEGER, visit_type INTEGER)");
  const now = Date.now() * 1000;
  const urls = ["https://example.com/", "https://example.org/a", "https://example.net/b", "https://example.edu/c"];
  for (let i = 0; i < urls.length; i++) {
    await db.execute("INSERT INTO moz_places (id, url, title) VALUES (?, ?, ?)", [i + 1, urls[i], "Page " + i]);
    await db.execute("INSERT INTO moz_historyvisits (place_id, visit_date, visit_type) VALUES (?, ?, 1)", [i + 1, now - i * 1e9]);
  }
  await db.execute("INSERT INTO moz_bookmarks VALUES (1, 2, NULL, 0, 0, '', 'root________', ?)", [now]);
  await db.execute("INSERT INTO moz_bookmarks VALUES (2, 2, NULL, 1, 0, 'toolbar', 'toolbar_____', ?)", [now]);
  await db.execute("INSERT INTO moz_bookmarks VALUES (3, 1, 1, 2, 0, 'Example', 'qabookmark01', ?)", [now]);
  await db.execute("INSERT INTO moz_bookmarks VALUES (4, 1, 2, 2, 1, 'Org', 'qabookmark02', ?)", [now]);
  await db.close();
  const c = await Sqlite.openConnection({ path: PathUtils.join(dir, "cookies.sqlite") });
  await c.execute("CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER, schemeMap INTEGER)");
  await c.execute("INSERT INTO moz_cookies (name, value, host, path, expiry, isSecure, isHttpOnly, sameSite, schemeMap) VALUES ('qa', 'x', '.example.com', '/', ?, 1, 1, 0, 2)", [Date.now() + 864e5 * 30]);
  await c.close();
  const tab = (url, extra = {}) => ({ entries: [{ url, title: url }], index: 1, ...extra });
  const state = { version: ["sessionrestore", 1], windows: [{ selected: 3, tabs: [
    tab("https://example.com/", { pinned: true, zenEssential: true, zenWorkspace: "{w1}" }),
    tab("https://example.org/a", { pinned: true, zenWorkspace: "{w1}" }),
    tab("https://example.net/b", { zenWorkspace: "{w1}" }),
    tab("https://example.edu/c", { zenWorkspace: "{w2}" }),
  ] }], spaces: [{ uuid: "{w1}", name: "Perso" }, { uuid: "{w2}", name: "Travail" }] };
  await IOUtils.writeJSON(PathUtils.join(dir, "sessionstore.jsonlz4"), state, { compress: true });
  await IOUtils.writeJSON(PathUtils.join(dir, "zen-sessions.jsonlz4"), state, { compress: true });
  const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  f.initWithPath(root);
  try { Services.dirsvc.undefine("AppData"); } catch (_) { /* not cached yet */ }
  Services.dirsvc.set("AppData", f);
  const local = PathUtils.join(root, "local");
  await IOUtils.makeDirectory(local, { createAncestors: true });
  const lf = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  lf.initWithPath(local);
  try { Services.dirsvc.undefine("LocalAppData"); } catch (_) { /* not cached yet */ }
  Services.dirsvc.set("LocalAppData", lf);
  return root;
})();`;

/** Ctrl+T as the keyboard sends it (through the window's key handling). */
export const CTRL_T = `
  window.focus();
  gBrowser.selectedBrowser.focus();
  const tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
  if (!tip.beginInputTransactionForTests(window)) return false;
  const ctrl = new KeyboardEvent("", { key: "Control", code: "ControlLeft", keyCode: KeyboardEvent.DOM_VK_CONTROL });
  const t = new KeyboardEvent("", { key: "t", code: "KeyT", keyCode: KeyboardEvent.DOM_VK_T });
  tip.keydown(ctrl); tip.keydown(t); tip.keyup(t); tip.keyup(ctrl);
  return true;
`;

/** The sidebar's "New tab" button, clicked. */
export const NEW_TAB_BUTTON = `
  const b = ["vertical-tabs-newtab-button", "tabs-newtab-button"]
    .map((id) => document.getElementById(id))
    .find((e) => e && e.getBoundingClientRect().width > 0);
  if (!b) return "";
  b.click();
  return b.id;
`;

/** Opens a new tab with Ctrl+T, then with the button; what each did. */
export async function newTabBothWays(
  m: MarionetteClient,
): Promise<Record<string, unknown>> {
  await m.setContext("chrome");
  const since = await chromeNow(m);
  const count = () => m.executeScript("return gBrowser.tabs.length;");
  const before = await count();
  const sent = await m.executeScript(CTRL_T);
  const afterKey = await poll(count, (n: number) => n > before, 5);
  // Back to the first tab: the launcher steps aside (and closes its tab).
  await m.executeScript("gBrowser.selectedTab = gBrowser.tabs[0];");
  await sleep(800);
  const beforeButton = await count();
  const button = await m.executeScript(NEW_TAB_BUTTON);
  const afterButton = await poll(count, (n: number) => n > beforeButton, 5);
  const errors = (await consoleErrors(m, since)).filter((e) =>
    /getIntPref|openTab|BrowserCommands|Workspaces/i.test(
      `${e.source} ${e.message}`,
    )
  );
  return {
    keySent: sent,
    key: afterKey > before,
    button: Boolean(button) && afterButton > beforeButton,
    buttonId: button,
    tabs: [before, afterKey, beforeButton, afterButton],
    errors,
  };
}

export async function checkNewTab(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  // The first launch window (T8), day and night: it opens alone, before
  // any browser window, and Hune then opens on one tab. Under Marionette it
  // opens only when asked, and is closed as with its own close button after
  // a picture of it: the choices stay (uBlock Origin ticked by default is
  // installed), no space is made. By night Hune is started from a link
  // (`hune.exe <url>`): the page opens once the window has closed.
  const linkPage = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    () =>
      new Response("<!doctype html><title>from a link</title>", {
        headers: { "content-type": "text/html" },
      }),
  );
  const link = `http://127.0.0.1:${linkPage.addr.port}/from-a-link`;
  const firstRunWindow: Record<string, unknown> = {};
  for (const theme of ["day", "night"]) {
    const fromLink = theme === "night";
    const shot = path.join(OUT, "shots", `firstrun-window-${theme}.png`);
    try {
      Deno.removeSync(shot);
    } catch { /* first run */ }
    const w = await start(bin, {
      prefs: {
        "intl.locale.requested": "fr",
        "hune.theme.mode": theme,
        "hune.firstrun.window": "always",
        "hune.firstrun.testCloseMs": 2000,
        "hune.firstrun.testShot": shot,
      },
      args: fromLink ? [link] : [],
    });
    const run = await w.m.executeScript(`
      const { lastRun } = ChromeUtils.importESModule("resource://hune-modules/HuneFirstRun.sys.mjs");
      return { ...lastRun,
        tabs: [...gBrowser.tabs].map((t) => t.linkedBrowser.currentURI?.spec ?? ""),
        done: Services.prefs.getBoolPref("hune.onboarding.done", false) };
    `);
    await sleep(2500); // the tour would open in a tab 1.5 s after the window
    run.tabsLater = await w.m.executeScript(
      "return [...gBrowser.tabs].map((t) => t.linkedBrowser.currentURI?.spec ?? '');",
    );
    run.spaces = await w.m.executeScript(
      "return [...(document.getElementById('hune-spaces')?.querySelectorAll('[aria-label]') ?? [])].map((e) => e.getAttribute('aria-label'));",
    );
    if (!fromLink) {
      run.adblock = await poll(
        () =>
          w.m.executeScript(`return (async () => {
            const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
            const a = await AddonManager.getAddonByID("uBlock0@raymondhill.net");
            return a ? { active: a.isActive } : null;
          })();`),
        (v: { active?: boolean } | null) => Boolean(v?.active),
        90,
      );
    }
    run.picture = (() => {
      try {
        return Deno.statSync(shot).size > 0;
      } catch {
        return false;
      }
    })();
    firstRunWindow[theme] = run;
    await quit(w);
    const tabs: string[] = run.tabsLater;
    const why = !run.opened
      ? "did not open"
      : run.browserWindowsAtOpen !== 0 || run.browserWindowsAtClose !== 0
      ? "a browser window was open beside it"
      : tabs.some((u) => u.startsWith("about:welcome"))
      ? "the welcome opened again in a tab"
      : fromLink && !tabs.includes(link)
      ? "the link Hune was started with did not open"
      : !fromLink && tabs.length !== 1
      ? "Hune did not open on one tab"
      : !run.done
      ? "not marked done"
      : !fromLink && !run.adblock?.active
      ? "closed with its button: uBlock Origin (ticked by default) not installed"
      : (run.spaces as string[]).some((s) => /travail|work/i.test(s))
      ? "closed with its button: spaces made though their step was not confirmed"
      : "";
    if (why) {
      f.push(finding(
        "newtab",
        `first launch window (${theme}): ${why}`,
        JSON.stringify(run),
        "visible bug",
        "hune/chrome/modules/HuneFirstRun.sys.mjs",
      ));
    }
  }
  await linkPage.shutdown();
  d.firstRunWindow = firstRunWindow;

  // A first start in French, as on Thomas's PC, under Marionette: no window,
  // the welcome opens in the first tab instead (the page the window shows).
  let s = await start(bin, { prefs: { "intl.locale.requested": "fr" } });
  let m = s.m;
  const profile = s.profile;
  const firstTabs = await poll(
    () =>
      m.executeScript(
        "return [...gBrowser.tabs].map((t) => t.linkedBrowser.currentURI?.spec ?? '');",
      ),
    (v: string[]) => v.some((u) => u.startsWith("about:welcome")),
    15,
  );
  await sleep(2000); // the empty first tab is removed after the tour opens
  const tabs: string[] = await m.executeScript(
    "return [...gBrowser.tabs].map((t) => t.linkedBrowser.currentURI?.spec ?? '');",
  );
  d.firstRun = { seen: firstTabs, settled: tabs };
  if (tabs.length !== 1 || !tabs[0].startsWith("about:welcome")) {
    f.push(finding(
      "newtab",
      "first start does not open exactly one tab, the welcome tour",
      JSON.stringify(tabs),
      "visible bug",
      "browser-features/chrome/common/hune-theme/index.ts",
    ));
  }

  // The tour, with an import from a Zen-like profile written by hand.
  const appData = await m.executeScript(ZEN_FIXTURE);
  await m.executeScript(
    "gBrowser.selectedTab = [...gBrowser.tabs].find((t) => t.linkedBrowser.currentURI.spec.startsWith('about:welcome')) ?? gBrowser.selectedTab;",
  );
  const handles: string[] = await m.send("WebDriver:GetWindowHandles");
  await m.send("WebDriver:SwitchToWindow", {
    handle: handles[handles.length - 1],
  });
  await m.setContext("content");
  await poll(
    () => m.executeScript("return !!document.getElementById('next');"),
    Boolean,
  );
  // Theme, language, then the import step.
  await m.executeScript(
    "document.getElementById('next').click(); document.getElementById('next').click();",
  );
  await poll(
    () =>
      m.executeScript(
        "return [...document.querySelectorAll('.ob-import .browser')].some((b) => /Zen/.test(b.textContent));",
      ),
    Boolean,
    30,
  );
  await m.executeScript(
    "[...document.querySelectorAll('.ob-import .browser')].find((b) => /Zen/.test(b.textContent))?.click();",
  );
  await sleep(300);
  // "Import and continue": what is ticked (passwords are not).
  await m.executeScript("document.getElementById('next').click();");
  const imported = await poll(
    () =>
      m.executeScript(
        "return [...document.querySelectorAll('.ob-import .what .srow')].filter((r) => r.querySelector('input').checked).map((r) => r.dataset.state ?? '');",
      ),
    (v: string[]) => v.length > 0 && !v.includes("running") && !v.includes(""),
    60,
  );
  d.import = { appData, steps: imported };
  if (!imported?.length || imported.some((x: string) => x !== "done")) {
    f.push(finding(
      "newtab",
      "import from the hand-made Zen profile did not finish",
      JSON.stringify(imported),
      "visible bug",
      "hune/chrome/pages/import.js",
    ));
  }
  for (let i = 0; i < 8; i++) {
    const step = await m.executeScript(
      "return document.querySelector('.step:not([hidden])')?.dataset.step ?? '';",
    );
    if (step === "adblock") {
      // No download from addons.mozilla.org in this check.
      await m.executeScript(
        "document.getElementById('adblock').checked = false;",
      );
    }
    if (step === "spaces") break;
    await m.executeScript("document.getElementById('next').click();");
    await sleep(500);
  }
  // "Open Hune", with the suggested spaces (Personal and Work, in French).
  await m.executeScript("document.getElementById('next').click();");
  await sleep(2500);
  d.afterTour = await newTabBothWays(m);
  await quit(s);

  // The same profile started again.
  s = await start(bin, { profile, prefs: { "intl.locale.requested": "fr" } });
  m = s.m;
  await sleep(1500);
  d.afterRestart = await newTabBothWays(m);
  await quit(s);

  for (
    const [when, r] of [["after the tour", d.afterTour], [
      "after a restart",
      d.afterRestart,
    ]] as const
  ) {
    const x = r as { key: boolean; button: boolean };
    if (!x.key || !x.button) {
      f.push(finding(
        "newtab",
        `${when}: ${
          [!x.key && "Ctrl+T", !x.button && "the New tab button"].filter(
            Boolean,
          ).join(" and ")
        } opened no tab`,
        JSON.stringify(r),
        "blocks daily use",
        "hune/prefs/hune.js (hune.browser.tabs.openNewTabPosition)",
      ));
    }
  }
}
