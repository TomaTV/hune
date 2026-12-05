// SPDX-License-Identifier: MPL-2.0
//
// Which of Floorp's window actors and startup modules a build loads
// (docs/light.md, "Floorp modules at start and in every page"). Starts the
// build headless on a new profile, opens a local web page with an iframe
// and a new tab, then reports:
//   - the Floorp actor child modules loaded in each content process (an
//     actor created in a frame loads its module there);
//   - the actors a web page matches (getActor answers or throws);
//   - the actors created on the new tab page (in the parent process);
//   - the Floorp startup modules loaded in the parent process.
//
//   deno run -A hune/actors.ts --exe <hune.exe|hune-bin> [--out result.json]

import * as path from "@std/path";
import { MarionetteClient } from "../tools/src/browser_connector.ts";

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 && Deno.args[i + 1] ? Deno.args[i + 1] : fallback;
}

if (!arg("--exe", "")) throw new Error("--exe <browser> is required");
const exe = path.resolve(arg("--exe", ""));
const out = arg("--out", "");
const port = 2900 + Math.floor(Math.random() * 90);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ACTORS = [
  "NRAboutPreferences",
  "NRAppConstants",
  "NRChromeWebStore",
  "NRContextMenu",
  "NRExperimemmt",
  "NRI18n",
  "NRKeyboardShortcutFocus",
  "NRMouseGestureScroll",
  "NROSAutomotor",
  "NRPanelSidebar",
  "NRPluginStore",
  "NRProfileManager",
  "NRProgressiveWebApp",
  "NRPwaManager",
  "NRRestartBrowser",
  "NRSearchEngine",
  "NRSettings",
  "NRStartPage",
  "NRSyncManager",
  "NRTabManager",
  "NRWebPanelClipboard",
  "NRWebScraper",
  "NRWelcomePage",
  "NRWorkspaces",
];

const MODULES = [
  "modules/os-apis/OSGlue",
  "modules/os-apis/web/WebScraperServices",
  "modules/os-apis/web/TabManagerServices",
  "modules/os-server/server",
  "modules/os-automotor/OSAutomotor-manager",
  "modules/remote-notifications/FloorpRemoteNotificationService",
  "modules/experiments/Experiments",
  "modules/pwa/SsbRestart",
  "modules/pwa/SsbCommandLineHandler",
  "modules/i18n/I18n-Utils",
].map((m) => `resource://noraneko/${m}.sys.mjs`);

const page = Deno.serve(
  { hostname: "127.0.0.1", port: 0, onListen() {} },
  (req) =>
    new Response(
      new URL(req.url).pathname === "/frame"
        ? "<!doctype html><p>frame</p>"
        : '<!doctype html><title>page</title><input><iframe src="/frame"></iframe>',
      { headers: { "content-type": "text/html" } },
    ),
);
const pageUrl = `http://127.0.0.1:${page.addr.port}/`;

const profile = Deno.makeTempDirSync({ prefix: "hune-actors-" });
Deno.writeTextFileSync(
  path.join(profile, "user.js"),
  `user_pref("marionette.port", ${port});\n`,
);
const child = new Deno.Command(exe, {
  args: ["--headless", "--marionette", "--no-remote", "-profile", profile],
  env: {
    MOZ_CRASHREPORTER_DISABLE: "1",
    MOZ_HEADLESS: "1",
    MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1",
  },
  stdout: "null",
  stderr: "null",
}).spawn();

let m: MarionetteClient | null = null;
for (let i = 0; i < 300 && !m; i++) {
  try {
    (await Deno.connect({ hostname: "127.0.0.1", port })).close();
    m = await MarionetteClient.connect(port);
  } catch {
    await sleep(200);
  }
}
if (!m) throw new Error(`Marionette did not open port ${port}`);
await m.setContext("chrome");

const result: Record<string, unknown> = { exe };
try {
  for (let i = 0; i < 150; i++) {
    const done = await m.executeScript(
      "return !!Services.startup.getStartupInfo().sessionRestored;",
    );
    if (done) break;
    await sleep(200);
  }
  await sleep(5000);

  result.newTab = await m.executeScript(
    `const tab = gBrowser.addTrustedTab("about:newtab");
     gBrowser.selectedTab = tab;
     return new Promise((resolve) => setTimeout(() => {
       const b = tab.linkedBrowser;
       const wgc = b.isRemoteBrowser ? null
         : b.contentWindow?.windowGlobalChild;
       resolve({
         remote: b.isRemoteBrowser,
         uri: b.currentURI.spec,
         created: wgc ? arguments[0].filter((n) => {
           try { return !!wgc.getExistingActor(n); } catch { return false; }
         }) : "remote",
       });
     }, 3000));`,
    [ACTORS],
  );

  await m.executeScript(
    `const tab = gBrowser.addTrustedTab(arguments[0]);
     gBrowser.selectedTab = tab;`,
    [pageUrl],
  );
  for (let i = 0; i < 60; i++) {
    const busy = await m.executeScript(
      "return gBrowser.selectedTab.hasAttribute('busy') || " +
        "gBrowser.selectedBrowser.currentURI.spec === 'about:blank';",
    );
    if (!busy) break;
    await sleep(500);
  }
  await sleep(3000);

  result.contentProcesses = await m.executeScript(
    `const urls = arguments[0].map((n) =>
       "resource://noraneko/actors/" + n + "Child.sys.mjs");
     return new Promise((resolve) => {
       const seen = [];
       const listener = { receiveMessage(msg) { seen.push(msg.data); } };
       Services.ppmm.addMessageListener("hune-actors:report", listener);
       const script = "data:,(" + encodeURIComponent(String(function (urls) {
         const loaded = urls.filter((u) => Cu.isESModuleLoaded(u))
           .map((u) => u.replace(/^.*\\/(NR\\w+)Child\\.sys\\.mjs$/, "$1"));
         sendAsyncMessage("hune-actors:report", {
           remoteType: Services.appinfo.remoteType, loaded,
         });
       })) + ")(" + encodeURIComponent(JSON.stringify(urls)) + ")";
       Services.ppmm.loadProcessScript(script, false);
       setTimeout(() => {
         Services.ppmm.removeMessageListener("hune-actors:report", listener);
         Services.ppmm.removeDelayedProcessScript(script);
         resolve(seen);
       }, 3000);
     });`,
    [ACTORS],
  );

  result.webPageMatches = await m.executeScript(
    `const wg = gBrowser.selectedBrowser.browsingContext.currentWindowGlobal;
     return arguments[0].filter((n) => {
       try { wg.getActor(n); return true; } catch { return false; }
     });`,
    [ACTORS],
  );

  result.parentModules = await m.executeScript(
    `return arguments[0].filter((u) => Cu.isESModuleLoaded(u))
       .map((u) => u.replace("resource://noraneko/modules/", ""));`,
    [MODULES],
  );
} finally {
  console.log(JSON.stringify(result, null, 2));
  if (out) Deno.writeTextFileSync(out, JSON.stringify(result, null, 2));
  try {
    await m.send("Marionette:Quit", { flags: ["eForceQuit"] });
  } catch {
    // The connection closes as the browser quits.
  }
  await Promise.race([child.status, sleep(30000)]);
  await page.shutdown();
  await sleep(1000);
  try {
    Deno.removeSync(profile, { recursive: true });
  } catch {
    // A file still held by a closing process: left in the temp folder.
  }
}
