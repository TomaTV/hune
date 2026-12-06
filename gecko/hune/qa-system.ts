// SPDX-License-Identifier: MPL-2.0
//
// QA module of hune/qa.ts: checks `offline`, `reminder`, `network`, `prefs` and `prelaunch`.

import * as path from "@std/path";
import { isolatedEnv } from "./qa-sandbox.ts";
import {
  exeOf,
  explainHost,
  type Finding,
  finding,
  nextPort,
  OUT,
  poll,
  quit,
  ROOT,
  sleep,
  start,
} from "./qa-core.ts";

export async function checkOffline(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<string | void> {
  const logDir = Deno.makeTempDirSync({ prefix: "hune-qa-offline-" });
  const logFile = path.join(logDir, "moz.log");
  // Every request goes to a closed local port: the network is unreachable.
  const s = await start(bin, {
    prefs: {
      "intl.locale.requested": "fr",
      "network.proxy.type": 1,
      "network.proxy.http": "127.0.0.1",
      "network.proxy.http_port": 9,
      "network.proxy.ssl": "127.0.0.1",
      "network.proxy.ssl_port": 9,
      "network.proxy.share_proxy_settings": true,
      "network.proxy.allow_hijacking_localhost": false,
    },
    env: {
      MOZ_LOG: "timestamp,nsHttp:3",
      MOZ_LOG_FILE: logFile,
    },
  });
  const { m } = s;
  await m.setContext("chrome");
  const available: string[] = await m.executeScript(
    "return Services.locale.availableLocales;",
  );
  if (!available.some((l) => l.startsWith("fr"))) {
    await quit(s);
    d.availableLocales = available;
    return "this build has no French (built with --skip-langpacks?)";
  }
  await sleep(20_000);
  const state = await m.executeScript(`
    return { app: Services.locale.appLocaleAsBCP47,
      fileMenu: document.getElementById("file-menu")?.getAttribute("label") ?? "",
      langpacks: [] };
  `);
  const addons = await m.executeScript(`
    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    return AddonManager.getAddonsByTypes(["locale"]).then(a => a.map(x => x.id));
  `);
  await quit(s);
  let requests: string[] = [];
  for (const e of Deno.readDirSync(logDir)) {
    if (!e.name.startsWith("moz.log")) continue;
    const text = Deno.readTextFileSync(path.join(logDir, e.name));
    requests = requests.concat(
      [...text.matchAll(/https?:\/\/[^\s"']*language-tools[^\s"']*/g)].map((
        x,
      ) => x[0]),
    );
  }
  d.offline = {
    ...state,
    installedLocaleAddons: addons,
    languageToolsRequests: [...new Set(requests)],
  };
  if (!String(state.app).startsWith("fr")) {
    f.push(finding(
      "offline",
      "first start offline in French: interface not French",
      `appLocaleAsBCP47 = ${state.app}`,
      "blocks daily use",
    ));
  }
  if (requests.length) {
    f.push(finding(
      "offline",
      "language pack download attempted at first start",
      [...new Set(requests)].join(" "),
      "visible bug",
    ));
  }
  try {
    Deno.removeSync(logDir, { recursive: true });
  } catch { /* the log may still be open */ }
}

export async function checkReminder(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<string | void> {
  const profile = Deno.makeTempDirSync({ prefix: "hune-qa-reminder-" });
  const seen: Array<Record<string, unknown>> = [];
  for (let launch = 1; launch <= 4; launch++) {
    const s = await start(bin, {
      profile,
      prefs: { "browser.aboutwelcome.enabled": false },
    });
    const { m } = s;
    // The reminder runs at "browser-idle-startup".
    const state = await poll(
      () =>
        m.executeScript(`
          return { launches: Services.prefs.getIntPref("hune.defaultReminder.launches", 0),
            card: !!document.getElementById("hune-default-reminder"),
            registration: ChromeUtils.importESModule("resource://hune-modules/HuneDefaultBrowser.sys.mjs").HuneDefaultBrowser.registration() };
        `),
      (v: { launches: number; card: boolean; registration: string }) =>
        v?.launches >= launch,
      40,
    );
    await sleep(1000);
    state.card = await m.executeScript(
      "return !!document.getElementById('hune-default-reminder');",
    );
    seen.push({ launch, ...state });
    if (launch === 3 && state.card) {
      await Deno.writeFile(
        path.join(OUT, "shots", "reminder.png"),
        await m.takeScreenshot({ full: false }),
      ).catch(() => {});
    }
    await quit(s);
    if (launch === 1 && !state.registration) {
      d.launches = seen;
      return "this copy is not registered (portable): the reminder never shows; run on the installed copy";
    }
  }
  d.launches = seen;
  const shown = seen.filter((x) => x.card).map((x) => x.launch);
  if (shown.length !== 1 || shown[0] !== 3) {
    f.push(finding(
      "reminder",
      "default browser reminder not shown on the 3rd launch only",
      `shown on launch(es) ${JSON.stringify(shown)}`,
      "visible bug",
      "hune/chrome/modules/HuneDefaultReminder.sys.mjs",
    ));
  }
}

export async function checkNetwork(
  bin: string,
  seconds: number,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const logDir = Deno.makeTempDirSync({ prefix: "hune-qa-net-" });
  const profile = Deno.makeTempDirSync({ prefix: "hune-qa-net-profile-" });
  const env: Record<string, string> = {
    ...isolatedEnv(),
    // nsHostResolver 4: the "Resolving host [..]" lines, every host looked up.
    MOZ_LOG: "timestamp,nsHttp:3,nsHostResolver:4",
    MOZ_LOG_FILE: path.join(logDir, "moz.log"),
    MOZ_CRASHREPORTER_DISABLE: "1",
    MOZ_HEADLESS: "1",
  };
  // No Marionette here: it changes prefs that turn network features off.
  const child = new Deno.Command(exeOf(bin), {
    args: ["--headless", "--no-remote", "-profile", profile],
    env,
    stdout: "null",
    stderr: "null",
  }).spawn();
  await sleep(seconds * 1000);
  try {
    child.kill();
  } catch { /* gone */ }
  await child.status;
  const hosts = new Map<string, number>();
  for (const e of Deno.readDirSync(logDir)) {
    if (!e.name.startsWith("moz.log")) continue;
    const text = Deno.readTextFileSync(path.join(logDir, e.name));
    for (const line of text.split("\n")) {
      // Request lines only: response headers (CSP, Report-To) name hosts
      // that are never contacted.
      for (
        const x of line.matchAll(/\buri=(?:https?|wss?):\/\/([a-z0-9.-]+)/gi)
      ) {
        const h = x[1].toLowerCase();
        if (h === "localhost" || h.startsWith("127.")) continue;
        hosts.set(h, (hosts.get(h) ?? 0) + 1);
      }
      const r = line.match(/Resolving host \[([a-z0-9.-]+)\]/i);
      const rh = r?.[1].toLowerCase();
      if (rh && rh !== "localhost" && !rh.startsWith("127.")) {
        hosts.set(rh, (hosts.get(rh) ?? 0) + 1);
      }
    }
  }
  const list = [...hosts].sort((a, b) => b[1] - a[1]).map(([host, count]) => ({
    host,
    count,
    why: explainHost(host),
  }));
  d.seconds = seconds;
  d.hosts = list;
  for (const h of list.filter((x) => !x.why)) {
    f.push(finding(
      "network",
      `host contacted at idle and not in docs/connections.md: ${h.host}`,
      `${h.count} log line(s)`,
      "visible bug",
      "docs/connections.md",
    ));
  }
  for (const dir of [logDir, profile]) {
    try {
      Deno.removeSync(dir, { recursive: true });
    } catch { /* best effort */ }
  }
}

export async function checkPrefs(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, {
    prefs: {
      "browser.aboutwelcome.enabled": false,
      // Marionette otherwise writes its own values over tracking
      // protection and a few others (RecommendedPreferences.sys.mjs).
      "remote.prefs.recommended": false,
    },
  });
  const port = nextPort - 1;
  const portFile = path.join(ROOT, "_dist", "marionette-port.txt");
  Deno.mkdirSync(path.dirname(portFile), { recursive: true });
  Deno.writeTextFileSync(portFile, String(port));
  const { m } = s;
  // Hune applies the strict category a few seconds after startup
  // (hune.privacy.strictApplied); before that Firefox reports "standard".
  const tp = await poll(
    () =>
      m.executeScript(`
        return { category: Services.prefs.getStringPref("browser.contentblocking.category", ""),
          cookieBehavior: Services.prefs.getIntPref("network.cookie.cookieBehavior", -1) };
      `),
    (v: { category: string }) => v?.category === "strict",
    20,
  );
  d.trackingProtection = tp;
  if (tp.category !== "strict") {
    f.push(finding(
      "prefs",
      "tracking protection is not strict on a new profile",
      JSON.stringify(tp),
      "blocks daily use",
      "hune/prefs/hune.js",
    ));
  }
  // No pref carries Floorp's name (hune/rename.ts, docs/rename.md): about:config
  // lists the defaults and every pref a feature has written by now.
  const floorpPrefs: string[] = await m.executeScript(`
    return ["floorp.", "extensions.floorp.", "services.sync.prefs.sync.floorp.",
      "noraneko.", "nora.tests.", "nora.loader.", "nora.dev.port_offset",
      "nora.dev.allow_http_loader"]
      .flatMap((p) => Services.prefs.getChildList(p));
  `);
  d.floorpPrefs = floorpPrefs;
  d.hunePrefCount = await m.executeScript(
    `return Services.prefs.getChildList("hune.").length;`,
  );
  if (floorpPrefs.length > 0) {
    f.push(finding(
      "prefs",
      "a pref still has Floorp's name",
      floorpPrefs.join("\n"),
      "visible bug",
      "hune/rename.json",
    ));
  }
  // Marionette holds one session: prefcheck's own client needs it free.
  try {
    await m.close();
  } catch { /* closed */ }
  const out = await new Deno.Command(Deno.execPath(), {
    args: ["run", "-A", path.join(ROOT, "hune", "prefcheck.ts")],
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = new TextDecoder().decode(out.stdout) +
    new TextDecoder().decode(out.stderr);
  d.prefcheck = text.split("\n").filter((l) => l.trim()).slice(-40);
  if (!out.success) {
    f.push(finding(
      "prefs",
      "hune/prefcheck.ts: a Hune default is not applied",
      text.split("\n").filter((l) => /differs|syntax|could not/.test(l))
        .join("\n") || text.slice(-2000),
      "visible bug",
      "hune/prefs/hune.js",
    ));
  }
  try {
    s.child.kill();
  } catch { /* gone */ }
  await s.child.status;
}

// ---------------------------------------------------------------------------
// Optional packs, step 0 (docs/light.md "Optional packs"): does the runtime
// start and work without the WebGPU compiler, the local AI libraries and
// the developer tools, what happens when a page or the user needs them,
// and do they work again once the files are back (without and with a
// restart)? Runs on a copy of the build, never on the build itself.
//
// Marionette itself needs the developer tools (first run, 2026-12-04:
// "NewSession timed out" without browser/chrome/devtools), so the DLLs are
// probed through Marionette with DevTools in place, and DevTools through a
// probe script the copy runs at startup (Firefox's autoconfig file).

/** Memory of every process of the browser, in MB. */
export const MEMORY = `return (async () => {
  const info = await ChromeUtils.requestProcInfo();
  const all = [info, ...info.children];
  return { processes: all.length,
    types: info.children.map((c) => c.type).join(","),
    mb: Math.round(all.reduce((n, p) => n + (p.memory || 0), 0) / 1048576) };
})();`;

/**
 * B5 and #49: a first web page with Firefox's spare content process
 * (dom.ipc.processPrelaunch.enabled) on and off, in French where #49 was
 * seen. Each mode gets `rounds` fresh sessions: how long the first local
 * page takes to be drawn, whether it stays blank, the memory once idle,
 * and once per mode the first load of youtube.com (network: details only).
 * A finding only when the mode Hune ships leaves a first page blank.
 */
export async function checkPrelaunch(
  bin: string,
  rounds: number,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const page = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    () =>
      new Response("<!doctype html><title>first page</title><p>Hune", {
        headers: { "content-type": "text/html" },
      }),
  );
  const url = `http://127.0.0.1:${page.addr.port}/`;
  const modes: Record<string, unknown> = {};
  let shipped: boolean | null = null;
  try {
    for (const prelaunch of [false, true]) {
      const runs = [];
      for (let i = 0; i < rounds; i++) {
        const s = await start(bin, {
          prefs: {
            "intl.locale.requested": "fr",
            "dom.ipc.processPrelaunch.enabled": prelaunch,
            "hune.onboarding.done": true,
            "hune.onboarding.shown": true,
          },
        });
        const { m } = s;
        try {
          await m.setContext("chrome");
          shipped ??= await m.executeScript(
            "return Services.prefs.getDefaultBranch('').getBoolPref('dom.ipc.processPrelaunch.enabled', false);",
          );
          await sleep(1500);
          const t0 = Date.now();
          await m.executeScript(
            "gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);",
            [url],
          );
          const drawn = await poll(
            () =>
              m.executeScript(
                "return gBrowser.selectedBrowser.contentTitle === 'first page' && !gBrowser.selectedTab.hasAttribute('busy');",
              ),
            Boolean,
            30,
          );
          const ms = Date.now() - t0;
          await sleep(3000);
          const memory = await m.executeScript(MEMORY);
          let youtube: number | null = null;
          if (i === 0) {
            const y0 = Date.now();
            await m.executeScript(
              "gBrowser.selectedTab = gBrowser.addTrustedTab('https://www.youtube.com/');",
            );
            const done = await poll(
              () =>
                m.executeScript(
                  "return /youtube/i.test(gBrowser.selectedBrowser.currentURI?.spec ?? '') && !gBrowser.selectedTab.hasAttribute('busy');",
                ),
              Boolean,
              60,
            );
            youtube = done ? Date.now() - y0 : null;
          }
          runs.push({
            drawn: Boolean(drawn),
            ms: drawn ? ms : null,
            ...memory,
            youtubeMs: youtube,
          });
        } finally {
          await quit(s);
        }
      }
      const drawnMs = runs.filter((r) => r.ms !== null).map((r) => r.ms!);
      const median = (xs: number[]) =>
        xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : null;
      modes[prelaunch ? "on" : "off"] = {
        runs,
        blank: runs.filter((r) => !r.drawn).length,
        medianMs: median(drawnMs),
        medianMB: median(runs.map((r) => r.mb)),
      };
    }
  } finally {
    await page.shutdown();
  }
  d.shippedPrelaunch = shipped;
  d.modes = modes;
  const mine = modes[shipped ? "on" : "off"] as { blank: number };
  if (mine.blank) {
    f.push(finding(
      "prelaunch",
      `with the spare process ${
        shipped ? "on" : "off"
      } (Hune's default), ${mine.blank} first web page(s) stayed blank`,
      JSON.stringify(modes),
      "blocks daily use",
      "hune/prefs/hune.js (dom.ipc.processPrelaunch.enabled)",
    ));
  }
}
