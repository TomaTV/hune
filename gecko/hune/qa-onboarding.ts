// SPDX-License-Identifier: MPL-2.0
//
// QA module of hune/qa.ts: checks `onboarding`, `bookmarks` and `migration`: first start and profile import.

import * as path from "@std/path";
import { existsSync } from "@std/fs";
import {
  type Finding,
  finding,
  openTab,
  poll,
  quit,
  sleep,
  start,
} from "./qa-core.ts";

export async function checkOnboarding(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  // 1. No language requested: the system's.
  let s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  let m = s.m;
  const sys = await m.executeScript(
    "return { system: Services.locale.systemLocales, app: Services.locale.appLocaleAsBCP47, requested: Services.locale.requestedLocales };",
  );
  await openTab(m, "about:welcome");
  const selected = await poll(
    () =>
      m.executeScript(
        "return document.querySelector('#language [aria-checked=\"true\"]')?.dataset.lang || '';",
      ),
    (v: string) => Boolean(v),
  );
  d.system = { ...sys, welcomeLanguage: selected };
  const sysBase = String(sys.system?.[0] ?? "en").split("-")[0];
  const shipped = [
    "en",
    "fr",
    "es",
    "de",
    "it",
    "pt",
    "ru",
    "zh",
    "ja",
    "ko",
    "hi",
    "ar",
  ];
  const want = shipped.includes(sysBase) ? sysBase : "en";
  if (selected !== want) {
    f.push(finding(
      "onboarding",
      "welcome's language does not follow the system",
      `system ${
        sys.system?.join(",")
      }, welcome preselects "${selected}", want "${want}"`,
      "visible bug",
      "hune/chrome/pages/welcome.js:73",
    ));
  }

  // uBlock Origin is offered, not installed by policy: nothing before the
  // tour ends, the box ticked, DuckDuckGo marked as recommended; ending the
  // tour (Skip keeps the defaults) installs it from AMO, signed, allowed in
  // private windows.
  await m.setContext("chrome");
  const UBLOCK_STATE = `return (async () => {
    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
    const a = await AddonManager.getAddonByID("uBlock0@raymondhill.net");
    if (!a) return null;
    const p = await ExtensionPermissions.get(a.id);
    return { version: a.version, active: a.isActive, signed: a.signedState,
      privateWindows: p.permissions.includes("internal:privateBrowsingAllowed") };
  })();`;
  const before = await m.executeScript(UBLOCK_STATE);
  await m.executeScript(
    "gBrowser.selectedBrowser.loadURI(Services.io.newURI('about:welcome?step=search'), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });",
  );
  await m.setContext("content");
  const privacy = await poll(
    () =>
      m.executeScript(`
        const chips = [...document.querySelectorAll("#engines .engine")];
        if (!chips.length) return null;
        const name = (c) => c.querySelector(".name").firstChild.textContent;
        return { adblockTicked: document.getElementById("adblock")?.checked ?? null,
          recommended: chips.filter(c => c.querySelector(".recommended")).map(name),
          engines: chips.map(name) };
      `),
    (v: { adblockTicked: boolean | null; recommended: string[] } | null) =>
      Boolean(v),
  );
  d.adblock = { before, privacy };
  if (before) {
    f.push(finding(
      "onboarding",
      "uBlock Origin installed before the welcome tour's choice",
      JSON.stringify(before),
      "visible bug",
      "hune/policies/policies.json",
    ));
  }
  if (privacy?.adblockTicked !== true) {
    f.push(finding(
      "onboarding",
      "welcome: the ad blocker box is not ticked by default",
      JSON.stringify(privacy),
      "visible bug",
      "hune/chrome/pages/welcome.html",
    ));
  }
  if (JSON.stringify(privacy?.recommended) !== '["DuckDuckGo"]') {
    f.push(finding(
      "onboarding",
      "welcome: DuckDuckGo is not the one engine marked recommended",
      JSON.stringify(privacy),
      "cosmetic",
      "hune/chrome/pages/welcome.js",
    ));
  }
  // Every step skipped, then "Open Hune": the defaults apply.
  await m.executeScript(
    "for (let i = 0; i < 6; i++) document.getElementById('skip').click(); document.getElementById('next').click();",
  );
  await m.setContext("chrome");
  const after = await poll(
    () => m.executeScript(UBLOCK_STATE),
    (v: { active?: boolean; privateWindows?: boolean } | null) =>
      Boolean(v?.active && v.privateWindows),
    90,
  );
  d.adblock = { before, privacy, afterTour: after };
  if (!after?.active || !after.privateWindows) {
    f.push(finding(
      "onboarding",
      "uBlock Origin not installed, active and allowed in private windows after the tour",
      JSON.stringify(after),
      "blocks daily use",
      "hune/chrome/modules/HuneAdblock.sys.mjs",
    ));
  }
  await quit(s);

  // 2. Dutch requested (not shipped): pages fall back to English.
  s = await start(bin, {
    prefs: {
      "intl.locale.requested": "nl",
      "browser.aboutwelcome.enabled": false,
    },
  });
  m = s.m;
  const nlApp = await m.executeScript(
    "return Services.locale.appLocaleAsBCP47;",
  );
  await openTab(m, "about:newtab");
  const nlPage = await poll(
    () =>
      m.executeScript(
        "return document.readyState === 'complete' ? (globalThis.HuneI18n?.lang ?? document.documentElement.lang ?? '') : '';",
      ),
    (v: string) => Boolean(v),
  );
  d.dutch = { appLocale: nlApp, pageLanguage: nlPage };
  if (!String(nlPage).startsWith("en")) {
    f.push(finding(
      "onboarding",
      "Dutch requested: pages not in English",
      `page language "${nlPage}", app locale ${nlApp}`,
      "visible bug",
      "hune/chrome/pages/i18n.js:38",
    ));
  }
  await quit(s);

  // 3. First space named in the language (French).
  s = await start(bin, {
    prefs: {
      "intl.locale.requested": "fr",
      "browser.aboutwelcome.enabled": false,
    },
  });
  m = s.m;
  await m.setContext("chrome");
  const spaces = await poll(
    () =>
      m.executeScript(`
        const root = document.getElementById("hune-spaces");
        if (!root) return null;
        return { label: root.querySelector("label, .hune-spaces-label")?.textContent ?? root.textContent?.trim() ?? "",
          names: [...root.querySelectorAll("[aria-label]")].map(e => e.getAttribute("aria-label")) };
      `),
    (v: { label: string; names: string[] } | null) => Boolean(v?.label),
  );
  d.firstSpace = spaces;
  const name = String(spaces?.label ?? spaces?.names?.[0] ?? "");
  if (!name || /^(workspace|default workspace|space)\b/i.test(name)) {
    f.push(finding(
      "onboarding",
      "first space not named in French",
      `first space "${name}"`,
      "cosmetic",
      "browser-features/chrome/common/hune-spaces/index.ts:194",
    ));
  }
  await quit(s);
}

export async function checkBookmarks(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  const { m } = s;
  await sleep(5000); // default bookmarks are written after startup
  const r = await m.executeScript(`
    const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
    return PlacesUtils.withConnectionWrapper("hune-qa", async db => {
      const rows = await db.execute("SELECT b.title, p.url FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk WHERE b.parent NOT IN (0) AND b.guid NOT IN ('root________','menu________','toolbar_____','unfiled_____','mobile______','tags________')");
      return rows.map(r => ({ title: r.getResultByName("title"), url: r.getResultByName("url") }));
    });
  `);
  d.bookmarks = r;
  const mozilla = (r as Array<{ title: string; url: string }>).filter((b) =>
    /mozilla|firefox|floorp/i.test(`${b.title} ${b.url ?? ""}`)
  );
  if (mozilla.length) {
    f.push(finding(
      "bookmarks",
      "Mozilla or Floorp default bookmarks in a new profile",
      JSON.stringify(mozilla),
      "visible bug",
    ));
  }
  await quit(s);
}

/**
 * A profile made before the rename (docs/rename.md): its user.js sets
 * `floorp.*`, `noraneko.*` and `nora.*` prefs and its folder holds files
 * named after Floorp. After a start the features' own names must hold the
 * same values and nothing old may be left.
 */
export async function checkMigration(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const profile = Deno.makeTempDirSync({ prefix: "hune-qa-migration-" });
  Deno.writeTextFileSync(
    path.join(profile, "floorp-workspaces-sync-v2.json"),
    '{"qa":"kept"}',
  );
  Deno.mkdirSync(path.join(profile, "floorp-os"));
  Deno.writeTextFileSync(path.join(profile, "floorp-os", "state.json"), "{}");
  const s = await start(bin, {
    profile,
    prefs: {
      "browser.aboutwelcome.enabled": false,
      "floorp.commandPalette.width": 777,
      "floorp.tabs.hoverReload.enabled": true,
      "floorp.tabs.autoUnload": '{"enabled":false,"qa":1}',
      "services.sync.prefs.sync.floorp.browser.note.memos": false,
      "noraneko.downloadbar.enable": true,
      "nora.tests.run_id": "qa-run",
    },
  });
  const { m } = s;
  const seen = await m.executeScript(`
    const p = Services.prefs;
    const old = ["floorp.", "noraneko.", "nora.tests.",
      "services.sync.prefs.sync.floorp.", "extensions.floorp."]
      .flatMap((x) => p.getChildList(x));
    return {
      width: p.getIntPref("hune.commandPalette.width", -1),
      hover: p.getBoolPref("hune.tabs.hoverReload.enabled", false),
      unload: p.getStringPref("hune.tabs.autoUnload", ""),
      memos: p.getBoolPref("services.sync.prefs.sync.hune.browser.note.memos", true),
      download: p.getBoolPref("hune.downloadbar.enable", false),
      runId: p.getStringPref("hune.tests.run_id", ""),
      old,
    };
  `);
  d.migrated = seen;
  const wrong: string[] = [];
  if (seen.width !== 777) wrong.push("hune.commandPalette.width");
  if (seen.hover !== true) wrong.push("hune.tabs.hoverReload.enabled");
  if (seen.unload !== '{"enabled":false,"qa":1}') {
    wrong.push("hune.tabs.autoUnload");
  }
  if (seen.memos !== false) {
    wrong.push("services.sync.prefs.sync.hune.browser.note.memos");
  }
  if (seen.download !== true) wrong.push("hune.downloadbar.enable");
  if (seen.runId !== "qa-run") wrong.push("hune.tests.run_id");
  if (seen.old.length > 0) wrong.push(`old prefs left: ${seen.old.join(", ")}`);
  const exists = (n: string) => existsSync(path.join(profile, n));
  const files = {
    oldFile: exists("floorp-workspaces-sync-v2.json"),
    newFile: exists("hune-workspaces-sync-v2.json"),
    oldDir: exists("floorp-os"),
    newDir: exists(path.join("hune-os", "state.json")),
  };
  d.files = files;
  if (files.oldFile || !files.newFile || files.oldDir || !files.newDir) {
    wrong.push(`profile files: ${JSON.stringify(files)}`);
  }
  if (wrong.length > 0) {
    f.push(finding(
      "migration",
      "a profile with Floorp's pref and file names is not carried over",
      wrong.join("\n"),
      "blocks daily use",
      "hune/chrome/modules/HunePrefMigration.sys.mjs",
    ));
  }
  await quit(s);
}
