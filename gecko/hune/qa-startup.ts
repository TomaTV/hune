// SPDX-License-Identifier: MPL-2.0
//
// QA module of hune/qa.ts: checks `newtab-url`, `no-dev-urls`,
// `adblock-unpinned` and `real-folders` (v0.9 plan, phase 0, CA-01 to CA-04).

import { MarionetteClient } from "../tools/src/browser_connector.ts";
import { findDevUrls } from "./devurls.ts";
import { type Finding, finding, poll, quit, sleep, start } from "./qa-core.ts";
import { CTRL_T, NEW_TAB_BUTTON } from "./qa-newtab.ts";
import { type GuardResult } from "./qa-sandbox.ts";

/** Hune's new tab, by the address Firefox opens it with. */
export const HUNE_NEW_TAB_URLS = [
  "about:newtab",
  "chrome://hune-pages/content/newtab.html",
];

/** Why a tab's address is not Hune's new tab ("" when it is). */
export function badNewTabUrl(url: string): string {
  if (/localhost|127\.0\.0\.1/.test(url)) return "a dev server address";
  if (/neterror|certerror/.test(url)) return "an error page";
  if (!HUNE_NEW_TAB_URLS.includes(url)) return "not Hune's new tab";
  return "";
}

const CTRL_SHIFT_T = `
  window.focus();
  gBrowser.selectedBrowser.focus();
  const tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
  if (!tip.beginInputTransactionForTests(window)) return false;
  const ctrl = new KeyboardEvent("", { key: "Control", code: "ControlLeft", keyCode: KeyboardEvent.DOM_VK_CONTROL });
  const shift = new KeyboardEvent("", { key: "Shift", code: "ShiftLeft", keyCode: KeyboardEvent.DOM_VK_SHIFT });
  const t = new KeyboardEvent("", { key: "T", code: "KeyT", keyCode: KeyboardEvent.DOM_VK_T });
  tip.keydown(ctrl); tip.keydown(shift); tip.keydown(t); tip.keyup(t); tip.keyup(shift); tip.keyup(ctrl);
  return true;
`;

const MENU_NEW_TAB = `
  const cmd = document.getElementById("cmd_newNavigatorTab");
  if (!cmd) return false;
  cmd.doCommand();
  return true;
`;

const COUNT = "return gBrowser.tabs.length;";
const SELECTED_URL = "return gBrowser.selectedBrowser.currentURI?.spec ?? '';";

interface Opened {
  how: string;
  opened: boolean;
  at2s: string;
  at8s: string;
  /** Firefox does nothing on an empty history: no tab is not a failure. */
  optional: boolean;
}

/** Each real entry point, then the address of the tab it left, at 2 s and 8 s. */
async function entryPoints(m: MarionetteClient): Promise<Opened[]> {
  await m.setContext("chrome");
  const out: Opened[] = [];
  const actions: [string, string, boolean][] = [
    ["Ctrl+T", CTRL_T, false],
    ["the New tab button", NEW_TAB_BUTTON, false],
    ["the menu's New tab", MENU_NEW_TAB, false],
    ["Ctrl+Shift+T on an empty history", CTRL_SHIFT_T, true],
  ];
  for (const [how, script, optional] of actions) {
    await m.executeScript(
      "try { while (gBrowser.tabs.length > 1) gBrowser.removeTab(gBrowser.tabs[gBrowser.tabs.length - 1], { animate: false }); gBrowser.selectedTab = gBrowser.tabs[0]; } catch (e) { return String(e); } return '';",
    );
    await sleep(500);
    const before = Number(await m.executeScript(COUNT));
    await m.executeScript(script);
    const n = await poll(
      () => m.executeScript(COUNT),
      (v: number) => v > before,
      5,
    );
    const opened = n > before;
    await sleep(2000);
    const at2s = opened ? String(await m.executeScript(SELECTED_URL)) : "";
    await sleep(6000);
    const at8s = opened ? String(await m.executeScript(SELECTED_URL)) : "";
    out.push({ how, opened, at2s, at8s, optional });
  }
  return out;
}

function judge(
  when: string,
  newTabURL: string,
  opened: Opened[],
  f: Finding[],
): void {
  if (newTabURL !== "about:newtab") {
    f.push(finding(
      "newtab-url",
      `${when}: AboutNewTab.newTabURL is ${newTabURL}`,
      newTabURL,
      "blocks daily use",
      "browser-features/modules/modules/NoranekoStartup.sys.mts",
    ));
  }
  for (const o of opened) {
    if (!o.opened && o.optional) continue;
    const why = !o.opened ? "opened no tab" : badNewTabUrl(o.at2s) ||
      badNewTabUrl(o.at8s);
    if (why) {
      f.push(finding(
        "newtab-url",
        `${when}: ${o.how} ${
          o.opened ? `left ${o.at8s || "no address"} (${why})` : why
        }`,
        JSON.stringify(o),
        "blocks daily use",
        "browser-features/modules/modules/NoranekoStartup.sys.mts",
      ));
    }
  }
}

const NEW_TAB_URL_PREF = `
  const { AboutNewTab } = ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");
  return AboutNewTab.newTabURL;
`;

/** CA-01: the new tab is Hune's page from every entry point, after a restart too. */
export async function checkNewTabUrl(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const prefs = { "hune.onboarding.done": true };
  let s = await start(bin, { prefs });
  const profile = s.profile;
  const wait = Math.max(0, 10_000 - (Date.now() - s.started));
  await sleep(wait);
  await s.m.setContext("chrome");
  let url = String(await s.m.executeScript(NEW_TAB_URL_PREF));
  let opened = await entryPoints(s.m);
  d.firstStart = { newTabURL: url, opened };
  judge("10 s after the first start", url, opened, f);
  await quit(s);

  s = await start(bin, { profile, prefs });
  await sleep(Math.max(0, 10_000 - (Date.now() - s.started)));
  await s.m.setContext("chrome");
  url = String(await s.m.executeScript(NEW_TAB_URL_PREF));
  opened = await entryPoints(s.m);
  d.afterRestart = { newTabURL: url, opened };
  judge("after a restart", url, opened, f);
  await quit(s);
}

/** CA-02: no dev-server address anywhere in the installed folder. */
export function checkNoDevUrls(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const found = findDevUrls(bin);
  d.found = found;
  if (found.length) {
    f.push(finding(
      "no-dev-urls",
      `${found.length} file(s) of the build name a dev server`,
      found.slice(0, 20).join("\n"),
      "blocks daily use",
      "browser-features/modules/modules/NoranekoStartup.sys.mts",
    ));
  }
  return Promise.resolve();
}

const UBLOCK = "uBlock0@raymondhill.net";
const UBLOCK_WIDGET = "ublock0_raymondhill_net-browser-action";

/** CA-04: after a fresh install, uBlock Origin sits in the extensions panel. */
export async function checkAdblockUnpinned(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<string | void> {
  const s = await start(bin, { prefs: { "hune.onboarding.done": true } });
  try {
    await s.m.setContext("chrome");
    await s.m.executeScript(`
      const { HuneAdblock } = ChromeUtils.importESModule("resource://hune-modules/HuneAdblock.sys.mjs");
      HuneAdblock.set(true).catch((e) => console.error("[qa] adblock", e));
      return true;
    `);
    const installed = await poll(
      () =>
        s.m.executeScript(`return (async () => {
          const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
          const a = await AddonManager.getAddonByID(${JSON.stringify(UBLOCK)});
          return !!a?.isActive;
        })();`),
      Boolean,
      90,
    );
    if (!installed) return "uBlock Origin did not install (no network?)";
    const placement = await poll(
      () =>
        s.m.executeScript(`
          const { CustomizableUI } = ChromeUtils.importESModule("moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs");
          return { area: CustomizableUI.getPlacementOfWidget(${
          JSON.stringify(UBLOCK_WIDGET)
        })?.area ?? null,
            navBar: CustomizableUI.getWidgetIdsInArea("nav-bar").filter((id) => /ublock/i.test(id)) };
        `),
      (v: { area: string | null }) => v?.area === "unified-extensions-area",
      15,
    );
    d.placement = placement;
    if (placement?.area !== "unified-extensions-area") {
      f.push(finding(
        "adblock-unpinned",
        `uBlock Origin is in ${
          placement?.area ?? "no area"
        }, not the extensions panel`,
        JSON.stringify(placement),
        "visible bug",
        "hune/chrome/modules/HuneAdblock.sys.mjs",
      ));
    }
  } finally {
    await quit(s);
  }
}

/**
 * Folders the sandbox cannot move: on Windows, Gecko's `Home` is the
 * account's profile folder (CSIDL_PROFILE), which Windows reads from the
 * account, not from USERPROFILE. Gecko keeps no profile data there; the
 * real-folders check watches what matters.
 */
export const FIXED_DIRS: Record<string, readonly string[]> = {
  windows: ["Home"],
};

/**
 * The browser itself, not only the environment we gave it, sees the
 * sandbox as its AppData, LocalAppData, home and temp folders (home except
 * where FIXED_DIRS says the system decides it).
 */
export async function checkSandboxDirs(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, { prefs: { "hune.onboarding.done": true } });
  try {
    await s.m.setContext("chrome");
    const dirs = await s.m.executeScript(`
      const get = (k) => { try { return Services.dirsvc.get(k, Ci.nsIFile).path; } catch (e) { return ""; } };
      return { AppData: get("AppData"), LocalAppData: get("LocalAppData"), Home: get("Home"), TmpD: get("TmpD") };
    `) as Record<string, string>;
    const root = s.sandbox.HOME.toLowerCase().replaceAll("/", "\\");
    d.root = s.sandbox.HOME;
    d.dirs = dirs;
    const fixed = FIXED_DIRS[Deno.build.os] ?? [];
    d.fixed = fixed;
    for (const [key, p] of Object.entries(dirs)) {
      if (fixed.includes(key)) continue;
      if (!p.toLowerCase().replaceAll("/", "\\").startsWith(root)) {
        f.push(finding(
          "sandbox-dirs",
          `the browser's ${key} is ${p || "unknown"}, outside the test sandbox`,
          JSON.stringify(dirs),
          "blocks daily use",
          "hune/qa-sandbox.ts",
        ));
      }
    }
  } finally {
    await quit(s);
  }
}

/** A run must leave the real browser folders as it found them. */
export async function checkRealFolders(
  guard: { finish: () => Promise<GuardResult> },
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const r = await guard.finish();
  d.mode = r.mode;
  d.note = r.note;
  d.watched = r.watched;
  d.changed = r.changed;
  if (r.changed.length) {
    f.push(finding(
      "real-folders",
      `the run touched ${r.changed.length} real browser path(s)`,
      r.changed.join("\n"),
      "blocks daily use",
      "hune/qa-sandbox.ts",
    ));
  }
}
