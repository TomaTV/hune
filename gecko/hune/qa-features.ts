// SPDX-License-Identifier: MPL-2.0
//
// QA module of hune/qa.ts: checks `features`, `sleeping-titles` and `media`.

import {
  chromeNow,
  consoleErrors,
  type Finding,
  finding,
  huneErrors,
  poll,
  quit,
  type Severity,
  sleep,
  start,
} from "./qa-core.ts";

/**
 * Visible features still work with Floorp's startup modules and actors
 * trimmed (docs/light.md, "Floorp modules at start and in every page"), and
 * the trimmed actors stay off web pages and Hune's new tab.
 */
export async function checkFeatures(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const page = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    () =>
      new Response(
        '<!doctype html><title>qa</title><input><iframe src="about:blank"></iframe>',
        { headers: { "content-type": "text/html" } },
      ),
  );
  const url = `http://127.0.0.1:${page.addr.port}/`;
  const s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  const { m } = s;
  const since = await chromeNow(m);
  const run = async (script: string, args: unknown[] = []) => {
    await m.setContext("chrome");
    try {
      return await m.executeScript(script, args);
    } catch (e) {
      return { error: String(e) };
    }
  };
  const fail = (what: string, got: unknown, severity: Severity) =>
    f.push(finding("features", what, JSON.stringify(got), severity));
  try {
    await sleep(3000);
    await run("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", [
      url,
    ]);
    await poll(
      () => run("return gBrowser.selectedBrowser.currentURI.spec;"),
      (v) => v === url,
    );
    await sleep(1000);

    const actors = await run(
      `const wg = gBrowser.selectedBrowser.browsingContext.currentWindowGlobal;
       return arguments[0].filter((n) => {
         try { wg.getActor(n); return true; } catch { return false; }
       });`,
      [["NRWebScraper", "NRProgressiveWebApp", "NRWebPanelClipboard"]],
    );
    d.webPageActors = actors;
    if (!Array.isArray(actors) || actors.length) {
      fail("trimmed Floorp actors still on a web page", actors, "cosmetic");
    }

    const spaces = await run(
      `return { id: window.workspacesFuncs?.getSelectedWorkspaceID?.() ?? null,
        switcher: !!document.getElementById("hune-spaces") };`,
    );
    d.spaces = spaces;
    if (!spaces?.id || !spaces?.switcher) {
      fail(
        "spaces not ready (no selected space or no switcher)",
        spaces,
        "blocks daily use",
      );
    }

    const palette = await run(
      `const shown = () => !!document.getElementById("command-palette-overlay");
       const before = shown();
       document.getElementById("key_search").doCommand();
       return new Promise((r) => setTimeout(() => r(!before && shown()), 1000));`,
    );
    d.palette = palette;
    if (palette !== true) {
      fail(
        "Ctrl+K (key_search) did not open the command palette",
        palette,
        "visible bug",
      );
    }
    await run(
      `window.dispatchEvent(new Event("floorp-command-palette-toggle"));`,
    );

    const glance = await run(
      `window.dispatchEvent(new CustomEvent("HuneGlance", { detail: {
         url: arguments[0], from: gBrowser.selectedBrowser,
         principal: gBrowser.selectedBrowser.contentPrincipal } }));
       return new Promise((r) => setTimeout(() => {
         const layer = document.getElementById("hune-glance-layer");
         r({ layer: !!layer, browser: !!layer?.querySelector("browser") });
       }, 1500));`,
      [url],
    );
    d.glance = glance;
    if (!glance?.layer || !glance?.browser) {
      fail("Glance did not open", glance, "visible bug");
    }
    await run(
      `document.getElementById("hune-glance-layer")?.dispatchEvent(new MouseEvent("mousedown"));`,
    );

    const split = await run(
      `const a = gBrowser.selectedTab;
       const b = gBrowser.addTrustedTab(arguments[0]);
       gBrowser.addTabSplitView([a, b]);
       return new Promise((r) => setTimeout(() => {
         const n = gBrowser.activeSplitView?.tabs?.length ?? 0;
         gBrowser.activeSplitView?.unsplitTabs();
         r(n);
       }, 1500));`,
      [url],
    );
    d.split = split;
    if (split !== 2) {
      fail("split view did not hold two tabs", split, "visible bug");
    }

    const mods = await run(
      `return (async () => {
       const dir = PathUtils.join(PathUtils.profileDir, "chrome", "CSS");
       const file = PathUtils.join(dir, "qa-mod.css");
       await IOUtils.makeDirectory(dir, { createAncestors: true });
       await IOUtils.writeUTF8(file, "#qa-none { color: red }");
       const uri = Services.io.newURI(PathUtils.toFileURI(file));
       const sss = Cc["@mozilla.org/content/style-sheet-service;1"]
         .getService(Ci.nsIStyleSheetService);
       const on = () => [sss.AGENT_SHEET, sss.USER_SHEET, sss.AUTHOR_SHEET]
         .some((t) => sss.sheetRegistered(uri, t));
       const set = (enabled) => window.dispatchEvent(new CustomEvent("hune-mods",
         { detail: JSON.stringify({ action: "set", name: "qa-mod.css", enabled }) }));
       const wait = () => new Promise((r) => setTimeout(r, 1500));
       set(true); await wait(); const enabled = on();
       set(false); await wait(); const disabled = !on();
       return { enabled, disabled };
       })();`,
    );
    d.mods = mods;
    if (!mods?.enabled || !mods?.disabled) {
      fail("a mod could not be switched on and off", mods, "visible bug");
    }

    await run(`gBrowser.selectedTab = gBrowser.addTrustedTab("about:newtab");`);
    await sleep(2000);
    const newTab = await run(
      `const wgc = gBrowser.selectedBrowser.contentWindow?.windowGlobalChild;
       return arguments[0].filter((n) => {
         try { return !!wgc?.getExistingActor(n); } catch { return false; }
       });`,
      [[
        "NRStartPage",
        "NRWelcomePage",
        "NRSearchEngine",
        "NRAppConstants",
        "NRWorkspaces",
        "NRWebScraper",
      ]],
    );
    d.newTabFloorpActors = newTab;
    if (!Array.isArray(newTab) || newTab.length) {
      fail("Floorp actors created on Hune's new tab", newTab, "cosmetic");
    }

    await run(
      `gBrowser.selectedTab = gBrowser.addTrustedTab("about:settings");`,
    );
    const importer = await poll(
      () =>
        run(
          `return typeof gBrowser.selectedBrowser.contentWindow?.wrappedJSObject?.HuneImport?.mount;`,
        ),
      (v) => v === "function",
    );
    d.importer = importer;
    if (importer !== "function") {
      fail(
        "the importer is not loaded in about:settings",
        importer,
        "blocks daily use",
      );
    }

    // Floorp's hub is gone (issue #51): about:hub opens Hune's settings.
    await run(`gBrowser.selectedTab = gBrowser.addTrustedTab("about:hub");`);
    const hubSections = await poll(
      () =>
        run(
          `return gBrowser.selectedBrowser.contentWindow?.document
             ?.querySelectorAll("#sections section").length ?? 0;`,
        ),
      (v) => typeof v === "number" && v > 0,
    );
    d.hubSections = hubSections;
    if (!hubSections) {
      fail(
        "about:hub does not open Hune's settings",
        hubSections,
        "visible bug",
      );
    }

    // Backup of tabs and spaces, from the settings page: the NRWorkspaces
    // bridge, a copy made, listed, then deleted; Floorp's hub API is gone.
    await run(
      `gBrowser.selectedTab = gBrowser.addTrustedTab("about:settings");`,
    );
    const backup = await poll(
      () =>
        run(`return (async () => {
           const w = gBrowser.selectedBrowser.contentWindow?.wrappedJSObject;
           if (!w) return null;
           const bridge = ["NRWorkspacesBackupNow", "NRWorkspacesListBackups",
             "NRWorkspacesRestoreBackup", "NRWorkspacesDeleteBackup"];
           const missing = bridge.filter((n) => typeof w[n] !== "function");
           if (missing.length) return { missing };
           const made = await w.NRWorkspacesBackupNow();
           const list = await w.NRWorkspacesListBackups();
           const listed = !!made.success && !!list.success &&
             list.data.some((b) => b.fileName === made.data.fileName);
           const deleted = made.success
             ? !!(await w.NRWorkspacesDeleteBackup(made.data.fileName)).success
             : false;
           const hubApi = ["NRSettingsSend", "NRGetConstants", "NRI18n"]
             .filter((n) => w[n]);
           return { missing, listed, deleted, hubApi };
           })();`),
      (v) => v !== null,
    );
    d.backup = backup;
    if (
      !backup || backup.missing?.length || !backup.listed || !backup.deleted
    ) {
      fail(
        "the backup of tabs and spaces does not work from the settings",
        backup,
        "visible bug",
      );
    }
    if (backup?.hubApi?.length) {
      fail(
        "Floorp's hub API is still exposed to the settings",
        backup.hubApi,
        "cosmetic",
      );
    }

    const errors = huneErrors(await consoleErrors(m, since));
    d.huneErrors = errors;
    for (const e of errors) {
      fail(
        "console error from Hune while using the features",
        e,
        "visible bug",
      );
    }
  } finally {
    await quit(s);
    await page.shutdown();
  }
}

/**
 * Sleeping tabs on Hune's pages show their page's title in the menus'
 * language (#27): restored with a title saved in another language, and
 * after a language change (when French is built in).
 */
export async function checkSleepingTitles(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  const { m } = s;
  const label = (): Promise<string> =>
    m.executeScript(
      `return gBrowser.tabs.find(t => t.id === "hune-qa-sleeper")?.label ?? "";`,
    );
  await m.executeScript(`
    const tab = gBrowser.addTrustedTab("about:blank", { createLazyBrowser: false });
    tab.id = "hune-qa-sleeper";
    SessionStore.setTabState(tab, JSON.stringify({
      entries: [{ url: "about:history", title: "Historique",
        triggeringPrincipal_base64: E10SUtils.SERIALIZED_SYSTEMPRINCIPAL }],
      index: 1,
    }));
  `);
  const restored = await poll(label, (l) => l === "History", 10);
  d.restored = restored;
  if (restored !== "History") {
    f.push(finding(
      "sleeping-titles",
      "a sleeping tab on about:history keeps the title saved in another language",
      `label: ${JSON.stringify(restored)}, expected "History"`,
      "cosmetic",
      "browser-features/chrome/common/hune-theme/sleeping-titles.ts",
    ));
  }
  const pending = await m.executeScript(
    `return gBrowser.tabs.find(t => t.id === "hune-qa-sleeper")?.hasAttribute("pending") ?? false;`,
  );
  d.pending = pending;
  const fr = await m.executeScript(
    `return Services.locale.availableLocales.includes("fr");`,
  );
  if (fr) {
    await m.executeScript(`Services.locale.requestedLocales = ["fr"];`);
    const french = await poll(label, (l) => l === "Historique", 10);
    d.afterLanguageChange = french;
    await m.executeScript(`Services.locale.requestedLocales = [];`);
    if (french !== "Historique") {
      f.push(finding(
        "sleeping-titles",
        "a sleeping tab on about:history keeps its English title after a switch to French",
        `label: ${JSON.stringify(french)}, expected "Historique"`,
        "cosmetic",
        "browser-features/chrome/common/hune-theme/sleeping-titles.ts",
      ));
    }
  } else {
    d.afterLanguageChange = "not checked: French is not built in";
  }
  await quit(s);
}

/** A short tone, so quiet it is silence to the ear (20 s, mono, 8 kHz). */
export function quietWav(seconds = 20): Uint8Array<ArrayBuffer> {
  const rate = 8000;
  const n = rate * seconds;
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (o: number, t: string) =>
    [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, i % 2 ? 2 : -2, true);
  return new Uint8Array(v.buffer as ArrayBuffer);
}

/** A page that plays a video (a canvas stream, no file) and says so in its title. */
export const VIDEO_PAGE =
  '<!doctype html><title>loading</title><canvas id="c" width="64" height="48"></canvas><video id="v"></video><script>const c = document.getElementById("c"); const x = c.getContext("2d"); let n = 0; const draw = () => { x.fillStyle = "hsl(" + (n++ * 30 % 360) + ",60%,50%)"; x.fillRect(0, 0, 64, 48); }; draw(); setInterval(draw, 100); const v = document.getElementById("v"); v.srcObject = c.captureStream(10); v.muted = true; v.onplaying = () => document.title = "playing"; v.onpause = () => document.title = "paused"; v.play();</script>';

/** A page that plays music (an <audio>, inaudible) and says so in its title. */
export const AUDIO_PAGE =
  '<!doctype html><title>loading</title><audio id="a" src="/a.wav" loop autoplay></audio><script>const a = document.getElementById("a"); a.volume = 0.05; a.onplaying = () => document.title = "playing"; a.onpause = () => document.title = "paused";</script>';

/**
 * B7 as Thomas decided it: switching tab leaves a video alone (Firefox's
 * picture-in-picture on tab switch stays off by default); switching space
 * pauses the videos of the space left while music keeps playing; with
 * Settings' "Pause videos when you change space" off, videos keep playing.
 */
export async function checkMedia(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const wav = quietWav();
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    (req) => {
      const p = new URL(req.url).pathname;
      if (p === "/a.wav") {
        return new Response(wav, { headers: { "content-type": "audio/wav" } });
      }
      return new Response(p === "/video" ? VIDEO_PAGE : AUDIO_PAGE, {
        headers: { "content-type": "text/html" },
      });
    },
  );
  const base = `http://127.0.0.1:${server.addr.port}`;
  const video = `${base}/video`;
  const music = `${base}/audio`;
  const s = await start(bin, {
    prefs: {
      "media.autoplay.default": 0,
      "hune.onboarding.done": true,
      "hune.onboarding.shown": true,
    },
  });
  const { m } = s;
  const where = "browser-features/chrome/common/hune-media/index.ts";
  try {
    await m.setContext("chrome");
    const title = (url: string) =>
      m.executeScript(
        "const t = [...gBrowser.tabs].find((t) => t.linkedBrowser.currentURI?.spec === arguments[0]); return t?.linkedBrowser.contentTitle ?? '';",
        [url],
      );
    const both = async () => ({
      video: await title(video),
      music: await title(music),
    });
    const spaceA = await poll(
      () =>
        m.executeScript(
          "return window.workspacesFuncs?.getSelectedWorkspaceID?.() ?? '';",
        ),
      Boolean,
      30,
    );
    d.pipOnTabSwitchDefault = await m.executeScript(
      "return Services.prefs.getBoolPref('media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled', true);",
    );
    if (d.pipOnTabSwitchDefault !== false) {
      f.push(finding(
        "media",
        "the floating player on tab switch is on by default",
        String(d.pipOnTabSwitchDefault),
        "visible bug",
        "hune/prefs/hune.js",
      ));
    }
    // Each page in front once: a tab opened in the background does not
    // start its media until it is shown.
    await m.executeScript(
      "gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);",
      [music],
    );
    await poll(() => title(music), (t) => t === "playing", 15);
    await m.executeScript(
      "gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);",
      [video],
    );
    d.started = await poll(
      both,
      (v: { video: string; music: string }) =>
        v.video === "playing" && v.music === "playing",
      20,
    );

    // 1. Another tab of the same space: nothing changes.
    await m.executeScript(
      "gBrowser.selectedTab = gBrowser.addTrustedTab('about:blank');",
    );
    await sleep(2000);
    d.tabSwitch = await both();

    // 2. Another space: the video pauses, the music goes on.
    const spaceB = await m.executeScript(
      "return window.workspacesFuncs.createNoNameWorkspace();",
    );
    await sleep(2500);
    d.spaceSwitch = await both();

    // 3. The setting off: back to the first space, the video playing again,
    // then away: it keeps playing.
    await m.executeScript(
      "Services.prefs.setBoolPref('hune.media.pauseVideosOnSpaceSwitch', false); window.workspacesFuncs.changeWorkspace(arguments[0]);",
      [spaceA],
    );
    await sleep(1000);
    await m.executeScript(
      "[...gBrowser.tabs].find((t) => t.linkedBrowser.currentURI?.spec === arguments[0])?.linkedBrowser.reload();",
      [video],
    );
    const again = await poll(() => title(video), (t) => t === "playing", 20);
    await m.executeScript(
      "window.workspacesFuncs.changeWorkspace(arguments[0]);",
      [spaceB],
    );
    await sleep(2500);
    d.settingOff = { before: again, ...(await both()) };
    await m.executeScript(
      "Services.prefs.clearUserPref('hune.media.pauseVideosOnSpaceSwitch');",
    );

    const started = d.started as { video: string; music: string };
    const tab = d.tabSwitch as { video: string; music: string };
    const space = d.spaceSwitch as { video: string; music: string };
    const off = d.settingOff as { before: string; video: string };
    if (started.video !== "playing" || started.music !== "playing") {
      f.push(finding(
        "media",
        "the test video or music never started",
        JSON.stringify(d),
        "visible bug",
      ));
      return;
    }
    if (tab.video !== "playing" || tab.music !== "playing") {
      f.push(finding(
        "media",
        "switching tab paused a video or music",
        JSON.stringify(tab),
        "visible bug",
        where,
      ));
    }
    if (space.video !== "paused") {
      f.push(finding(
        "media",
        "a video kept playing in the space left",
        JSON.stringify(space),
        "visible bug",
        where,
      ));
    }
    if (space.music !== "playing") {
      f.push(finding(
        "media",
        "music stopped when the space changed",
        JSON.stringify(space),
        "visible bug",
        where,
      ));
    }
    if (off.before !== "playing" || off.video !== "playing") {
      f.push(finding(
        "media",
        '"Pause videos when you change space" off: the video paused anyway',
        JSON.stringify(off),
        "visible bug",
        where,
      ));
    }
  } finally {
    await quit(s);
    await server.shutdown();
  }
}
