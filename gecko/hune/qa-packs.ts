// SPDX-License-Identifier: MPL-2.0
//
// QA module of hune/qa.ts: checks `packs` and `packs-download`: optional pack files.

import * as path from "@std/path";
import { isolatedEnv } from "./qa-sandbox.ts";
import { MarionetteClient } from "../tools/src/browser_connector.ts";
import {
  PACK_LIST,
  type PackFile,
  parsePackList,
} from "./chrome/modules/HunePacksCore.mjs";
import {
  closeOtherTabs,
  consoleErrors,
  exeOf,
  type Finding,
  finding,
  IS_WINDOWS,
  openTab,
  poll,
  prefLine,
  quit,
  type Session,
  sleep,
  start,
} from "./qa-core.ts";

/** Files and folders a pack would hold, relative to the install folder. */
export const PACK_PIECES: Record<string, string[]> = {
  webgpu: ["dxcompiler.dll"],
  ai: ["onnxruntime.dll", "mozinference.dll"],
  devtools: ["browser/chrome/devtools"],
};

/** Marionette awaits a returned promise; the body itself is not async. */
export const asyncBody = (body: string) => `return (async () => {${body}})();`;

export const PROBE_WEBGPU = asyncBody(`
  const out = { href: location.href, gpu: !!navigator.gpu,
    secure: isSecureContext };
  if (!navigator.gpu) return JSON.stringify(out);
  try {
    const timed = (p, what) => Promise.race([p, new Promise((_, no) =>
      setTimeout(() => no(new Error(what + ": no answer in 20 s")), 20000))]);
    let adapter = await timed(navigator.gpu.requestAdapter(), "adapter");
    out.adapter = !!adapter;
    if (!adapter) {
      // A runner without a GPU may only have Windows' software adapter.
      adapter = await timed(navigator.gpu.requestAdapter(
        { forceFallbackAdapter: true }), "fallback adapter");
      out.fallbackAdapter = !!adapter;
    }
    if (!adapter) return JSON.stringify(out);
    out.info = adapter.info ? { vendor: adapter.info.vendor,
      architecture: adapter.info.architecture,
      description: adapter.info.description } : null;
    const device = await timed(adapter.requestDevice(), "device");
    device.pushErrorScope("validation");
    device.pushErrorScope("internal");
    const module = device.createShaderModule({ code:
      "@group(0) @binding(0) var<storage, read_write> v: array<f32>;" +
      "@compute @workgroup_size(1) fn main() { v[0] = v[0] * 2.0; }" });
    const info = await timed(module.getCompilationInfo(), "compilation");
    out.compilationMessages = info.messages.map(m => m.type + ": " + m.message);
    try {
      await timed(device.createComputePipelineAsync({ layout: "auto",
        compute: { module, entryPoint: "main" } }), "pipeline");
      out.pipeline = "ok";
    } catch (e) { out.pipeline = String(e); }
    out.errors = [];
    for (const kind of ["internal", "validation"]) {
      const e = await device.popErrorScope();
      if (e) out.errors.push(kind + ": " + e.message);
    }
    out.lost = await Promise.race([
      device.lost.then(i => i.reason + " " + i.message),
      new Promise(r => setTimeout(() => r(null), 500)),
    ]);
    device.destroy();
  } catch (e) {
    out.error = String(e);
  }
  return JSON.stringify(out);
`);

export const PROBE_AI = asyncBody(`
  const out = {};
  Services.prefs.setBoolPref("browser.ml.enable", true);
  try {
    const { createEngine } = ChromeUtils.importESModule(
      "chrome://global/content/ml/EngineProcess.sys.mjs");
    const engine = await Promise.race([
      createEngine({
        engineId: "hune-packs-probe-" + arguments[0],
        taskName: "feature-extraction",
        modelId: "Xenova/all-MiniLM-L6-v2",
        modelHub: "huggingface",
        modelRevision: "main",
        dtype: "q8",
        backend: arguments[1],
      }),
      new Promise((_, no) => setTimeout(
        () => no(new Error("engine: no answer in 150 s")), 150000)),
    ]);
    const res = await engine.run({ args: ["Hune"],
      options: { pooling: "mean", normalize: true } });
    out.ran = true;
    out.result = Array.isArray(res) ? "array " + res.length : typeof res;
    await engine.terminate?.();
  } catch (e) {
    out.error = String(e?.message ?? e).slice(0, 400);
  }
  return out;
`);

/**
 * Startup probe for DevTools (autoconfig, runs with the system principal
 * before any window): after the first window, opens the toolbox, puts the
 * files back when told to and opens it again, writes what it saw to
 * HUNE_PROBE_OUT and quits. The first line of an autoconfig file is skipped.
 */
export const DEVTOOLS_PROBE_CFG = `// Hune QA probe (qa.ts, packs)
(() => {
  const Cc = Components.classes;
  const Ci = Components.interfaces;
  const env = Cc["@mozilla.org/process/environment;1"]
    .getService(Ci.nsIEnvironment);
  const out = env.get("HUNE_PROBE_OUT");
  if (!out) return;
  const file = (p) => {
    const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    f.initWithPath(p);
    return f;
  };
  const result = { loaded: true, started: false, errors: [] };
  const write = () => {
    const s = Cc["@mozilla.org/network/file-output-stream;1"]
      .createInstance(Ci.nsIFileOutputStream);
    s.init(file(out), 0x02 | 0x08 | 0x20, 0o644, 0);
    const c = Cc["@mozilla.org/intl/converter-output-stream;1"]
      .createInstance(Ci.nsIConverterOutputStream);
    c.init(s, "UTF-8");
    c.writeString(JSON.stringify(result));
    c.close();
  };
  write();
  try {
    const S = globalThis.Services ?? ChromeUtils.importESModule(
      "resource://gre/modules/Services.sys.mjs").Services;
    const quit = () => S.startup.quit(Ci.nsIAppStartup.eForceQuit);
    S.console.registerListener({ observe(m) {
      if (!(m instanceof Ci.nsIScriptError) ||
        (m.flags & Ci.nsIScriptError.warningFlag)) return;
      if (result.errors.length < 15) {
        result.errors.push((m.sourceName || "") + ": " + m.errorMessage);
      }
    } });
    const toolbox = async (win) => {
      const r = {};
      try {
        const { require } = ChromeUtils.importESModule(
          "resource://devtools/shared/loader/Loader.sys.mjs");
        const { gDevTools } = require("devtools/client/framework/devtools");
        const tb = await Promise.race([
          gDevTools.showToolboxForTab(win.gBrowser.selectedTab,
            { toolId: "webconsole" }),
          new Promise((_, no) => win.setTimeout(
            () => no(new Error("toolbox: no answer in 60 s")), 60000)),
        ]);
        r.toolbox = !!tb;
        r.panel = tb?.currentToolId ?? null;
        await tb?.destroy();
      } catch (e) {
        r.error = String(e?.message ?? e).slice(0, 400);
      }
      // What F12 runs: DevToolsStartup's key, then the toolbox.
      r.keyF12 = !!win.document.getElementById("key_toggleToolbox");
      return r;
    };
    // A JSON file: Firefox's JSON viewer lives in the DevTools folder.
    const jsonView = async (win) => {
      const url = env.get("HUNE_PROBE_JSON");
      if (!url) return null;
      const tab = win.gBrowser.addTrustedTab(url);
      await new Promise((r) => win.setTimeout(r, 4000));
      const b = tab.linkedBrowser;
      const r = { title: b.contentTitle, uri: b.documentURI?.spec,
        contentType: b.documentContentType };
      win.gBrowser.removeTab(tab);
      return r;
    };
    const done = async (win) => {
      result.started = true;
      result.first = await toolbox(win);
      result.firstJson = await jsonView(win);
      write();
      const stash = env.get("HUNE_PROBE_STASH");
      const dest = env.get("HUNE_PROBE_DEST");
      if (stash && dest) {
        const d = file(dest);
        file(stash).copyTo(d.parent, d.leafName);
        result.afterRestore = await toolbox(win);
        result.afterRestoreJson = await jsonView(win);
      }
    };
    S.obs.addObserver(function obs(win) {
      S.obs.removeObserver(obs, "browser-delayed-startup-finished");
      win.setTimeout(() => done(win).catch((e) => {
        result.probeError = String(e);
      }).finally(() => {
        write();
        quit();
      }), 3000);
    }, "browser-delayed-startup-finished");
  } catch (e) {
    result.setupError = String(e);
    write();
  }
})();
`;

/** Pack DLLs loaded by any running hune.exe (Windows only). */
export async function loadedPackModules(): Promise<string[]> {
  if (!IS_WINDOWS) return [];
  const out = await new Deno.Command("pwsh", {
    args: [
      "-NoProfile",
      "-Command",
      "Get-Process -Name hune -ErrorAction SilentlyContinue | ForEach-Object { try { $_.Modules } catch {} } | Where-Object { $_.ModuleName -match '^(dxcompiler|onnxruntime|mozinference)\\.dll$' } | ForEach-Object { $_.ModuleName } | Sort-Object -Unique",
    ],
    stdout: "piped",
    stderr: "null",
  }).output();
  return new TextDecoder().decode(out.stdout).split(/\r?\n/).filter(Boolean);
}

export async function longScript(
  m: MarionetteClient,
  script: string,
  args: unknown[],
  seconds: number,
): Promise<unknown> {
  await m.send("WebDriver:SetTimeouts", { script: seconds * 1000 });
  const r = await m.sendWithTimeout(
    "WebDriver:ExecuteScript",
    { script, args },
    (seconds + 15) * 1000,
  );
  return r?.value;
}

export async function probeDlls(
  m: MarionetteClient,
  label: string,
  gpuUrl: string,
  ai = true,
): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = {};
  const safe = async (name: string, fn: () => Promise<unknown>) => {
    try {
      r[name] = await fn();
    } catch (e) {
      r[name] = { probeError: String(e).slice(0, 400) };
    }
  };
  r.modulesBefore = await loadedPackModules();
  await m.setContext("chrome");
  await safe("graphics", async () => {
    const v = await longScript(
      m,
      asyncBody(`
        const { Troubleshoot } = ChromeUtils.importESModule(
          "resource://gre/modules/Troubleshoot.sys.mjs");
        const g = (await Troubleshoot.snapshot()).graphics ?? {};
        const pick = {};
        for (const [k, v] of Object.entries(g)) {
          if (/gpu|webgpu|adapter|warp|d3d|compositing|windowLayerManager/i.test(k)) {
            pick[k] = typeof v === "object" ? JSON.stringify(v).slice(0, 600) : v;
          }
        }
        for (const f of g.featureLog?.features ?? []) {
          if (/webgpu|gpu_process|d3d11|warp/i.test(f.name)) {
            pick["feature " + f.name] = f.status + " " + JSON.stringify(f.log ?? []).slice(0, 300);
          }
        }
        return JSON.stringify(pick);
      `),
      [],
      60,
    );
    return typeof v === "string" ? JSON.parse(v) : v;
  });
  await safe("webgpu", async () => {
    await openTab(m, gpuUrl);
    await poll(
      () => m.executeScript("return document.readyState;"),
      (v: string) => v === "complete",
    );
    const v = await longScript(m, PROBE_WEBGPU, [], 120);
    await closeOtherTabs(m);
    return typeof v === "string" ? JSON.parse(v) : { returned: v ?? null };
  });
  await m.setContext("chrome");
  if (ai) {
    await safe(
      "aiNative",
      () => longScript(m, PROBE_AI, [label, "onnx-native"], 170),
    );
  }
  r.modulesAfter = await loadedPackModules();
  return r;
}

// ---------------------------------------------------------------------------
// Optional packs fetched by a light build (package.ts --packs, CA-03 of the
// packs task): a local server stands in for hune.packs.baseUrl. The first
// start downloads every pack file into the install folder; the second
// finds WebGPU (an adapter, the software fallback adapter, or the compiler
// loaded) and asks for no pack.

/** Whether a WebGPU probe result shows WebGPU working. */
export function webgpuWorks(
  probe: Record<string, unknown> | undefined,
): boolean {
  const gpu = probe?.webgpu as Record<string, unknown> | undefined;
  const modules = (probe?.modulesAfter ?? []) as string[];
  return Boolean(
    gpu?.adapter || gpu?.fallbackAdapter ||
      modules.includes("dxcompiler.dll"),
  );
}

export async function checkPacksDownload(
  bin: string,
  packsDir: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<string | void> {
  const listFile = path.join(bin, PACK_LIST);
  let list: PackFile[];
  try {
    list = parsePackList(Deno.readTextFileSync(listFile));
  } catch {
    return "not a light build (no hune-packs.txt)";
  }
  const requests: string[] = [];
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    (req) => {
      const name = new URL(req.url).pathname.slice(1);
      requests.push(name);
      if (!/^[0-9a-f]{64}\.[a-z]+$/.test(name)) {
        return new Response("", { status: 404 });
      }
      try {
        return new Response(Deno.readFileSync(path.join(packsDir, name)));
      } catch {
        return new Response("", { status: 404 });
      }
    },
  );
  const headed = Boolean(Deno.env.get("GITHUB_ACTIONS"));
  const prefs = {
    "hune.packs.baseUrl": `http://127.0.0.1:${server.addr.port}/`,
    "browser.aboutwelcome.enabled": false,
    "hune.onboarding.shown": true,
    "hune.onboarding.done": true,
    ...(headed ? {} : { "dom.webgpu.allow-in-parent": true }),
    "gfx.webgpu.ignore-blocklist": true,
  };
  const onDisk = () =>
    list.filter((p) => {
      try {
        return Deno.statSync(path.join(bin, p.path)).size === p.size;
      } catch {
        return false;
      }
    }).map((p) => p.path);
  const packConsole = async (m: MarionetteClient) =>
    await m.executeScript(
      `return Services.console.getMessageArray()
        .map(e => e.message || e.errorMessage || "")
        .filter(t => t.includes("[hune-packs]"));`,
    );
  d.headed = headed;
  d.packs = list;
  d.before = onDisk();
  try {
    // 1. First start: every pack file fetched, checked, renamed.
    let s = await start(bin, { prefs, headed });
    const t0 = Date.now();
    while (onDisk().length < list.length && Date.now() - t0 < 180_000) {
      await sleep(1000);
    }
    const first: Record<string, unknown> = {
      seconds: (Date.now() - t0) / 1000,
      requests: [...requests],
      onDisk: onDisk(),
      console: await packConsole(s.m),
    };
    await quit(s);
    const hashes: Record<string, boolean> = {};
    for (const p of list) {
      try {
        const data = Deno.readFileSync(path.join(bin, p.path));
        const sha = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("");
        hashes[p.path] = sha === p.sha256;
      } catch {
        hashes[p.path] = false;
      }
    }
    first.sha256Match = hashes;
    d.firstStart = first;
    if (!Object.values(hashes).every(Boolean)) {
      f.push(finding(
        "packs-download",
        "the first start did not install every pack file",
        JSON.stringify(first).slice(0, 1500),
        "blocks daily use",
        "hune/chrome/modules/HunePacks.sys.mjs",
      ));
      return;
    }
    // 2. Second start: WebGPU found, no pack asked for.
    requests.length = 0;
    const gpuFile = path.join(
      Deno.makeTempDirSync({ prefix: "hune-qa-gpu-" }),
      "gpu.html",
    );
    Deno.writeTextFileSync(
      gpuFile,
      `<!doctype html><meta charset="utf-8"><title>gpu</title>`,
    );
    s = await start(bin, { prefs, headed });
    // browser-idle-startup has run by then (the first start fetched in
    // a few seconds); the probe below takes longer still.
    await sleep(20_000);
    const probe = await probeDlls(
      s.m,
      "packsSecondStart",
      path.toFileUrl(gpuFile).href,
      false,
    );
    const second = {
      requests: [...requests],
      console: await packConsole(s.m),
      probe,
      webgpu: webgpuWorks(probe),
    };
    await quit(s);
    d.secondStart = second;
    if (second.requests.length) {
      f.push(finding(
        "packs-download",
        "the second start asked for packs again",
        second.requests.join(", "),
        "visible bug",
        "hune/chrome/modules/HunePacks.sys.mjs",
      ));
    }
    if (!second.webgpu) {
      f.push(finding(
        "packs-download",
        "WebGPU not found after the pack was fetched and Hune restarted",
        JSON.stringify(probe).slice(0, 1500),
        "visible bug",
        "docs/light.md",
      ));
    }
  } finally {
    await server.shutdown();
  }
}

export async function checkPacks(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const { copy } = await import("@std/fs");
  const work = Deno.makeTempDirSync({ prefix: "hune-qa-packs-" });
  const copyDir = path.join(work, "Hune");
  const stash = path.join(work, "stash");
  await copy(bin, copyDir);
  const gpuFile = path.join(work, "gpu.html");
  Deno.writeTextFileSync(
    gpuFile,
    `<!doctype html><meta charset="utf-8"><title>gpu</title>`,
  );
  const gpuUrl = path.toFileUrl(gpuFile).href;
  const jsonFile = path.join(work, "probe.json");
  Deno.writeTextFileSync(jsonFile, JSON.stringify({ hune: [1, 2, 3] }));
  const jsonUrl = path.toFileUrl(jsonFile).href;
  // On CI the DLL rounds open a real window: headless runs have no GPU
  // process, and WebGPU through the parent process returned nothing with
  // the compiler in place (runs 47331109330, 47335938102).
  const headed = Boolean(Deno.env.get("GITHUB_ACTIONS"));
  d.headed = headed;
  const prefs = {
    "browser.aboutwelcome.enabled": false,
    // No welcome tab opening over the probe's tab.
    "hune.onboarding.shown": true,
    "hune.onboarding.done": true,
    ...(headed ? {} : { "dom.webgpu.allow-in-parent": true }),
    "gfx.webgpu.ignore-blocklist": true,
  };
  const size = (p: string): number => {
    const st = Deno.statSync(p);
    if (!st.isDirectory) return st.size;
    let n = 0;
    for (const e of Deno.readDirSync(p)) n += size(path.join(p, e.name));
    return n;
  };
  const bytes: Record<string, number> = {};
  const takeOut = (pack: string) => {
    for (const piece of PACK_PIECES[pack]) {
      const from = path.join(copyDir, piece);
      bytes[piece] = size(from);
      const to = path.join(stash, pack, piece);
      Deno.mkdirSync(path.dirname(to), { recursive: true });
      Deno.renameSync(from, to);
    }
  };
  const putBack = async (pack: string) => {
    for (const piece of PACK_PIECES[pack]) {
      await copy(path.join(stash, pack, piece), path.join(copyDir, piece), {
        overwrite: true,
      });
    }
  };

  // A. The DLLs, through Marionette: whole build, then without them on a
  //    new profile, the files put back while it runs, then a restart.
  const dllRound = async (
    label: string,
    profile: string | undefined,
    between?: () => Promise<void>,
    folder = copyDir,
  ): Promise<string | undefined> => {
    const t0 = Date.now();
    let s: Session;
    try {
      s = await start(folder, {
        prefs,
        headed,
        ...(profile ? { profile } : {}),
      });
    } catch (e) {
      d[label] = { started: false, error: String(e) };
      return undefined;
    }
    const startSeconds = (Date.now() - t0) / 1000;
    const errors = await consoleErrors(s.m, 0);
    const r: Record<string, unknown> = {
      started: true,
      startSeconds,
      consoleErrorsAtStart: errors.length,
      errorsAtStart: errors.slice(0, 15).map((e) =>
        `${e.source}: ${e.message}`.slice(0, 300)
      ),
      ...(await probeDlls(s.m, label, gpuUrl)),
    };
    if (between) {
      await between();
      r.afterRestore = await probeDlls(s.m, `${label}-restored`, gpuUrl);
    }
    d[label] = r;
    await quit(s);
    return s.profile;
  };
  // Without the DLLs first: run 47339382446 started the whole build first
  // and every later real window of the run lost its GPU process, with or
  // without the DLLs; this order tells the DLLs from the run's history.
  // The installed folder itself closes the round as a control.
  takeOut("webgpu");
  takeOut("ai");
  const dllProfile = await dllRound("withoutDlls", undefined, async () => {
    await putBack("webgpu");
    await putBack("ai");
  });
  if (!dllProfile) {
    f.push(finding(
      "packs",
      "the build does not start without the WebGPU and AI DLLs",
      JSON.stringify(d.withoutDlls).slice(0, 1500),
      "blocks daily use",
      "docs/light.md",
    ));
  } else {
    // A new start of the same files; a new profile, because a second
    // Marionette session on that profile timed out (run 47331109330).
    await dllRound("dllsRestarted", undefined);
  }
  await dllRound("installedFolder", undefined, undefined, bin);

  // B. DevTools, through the startup probe (no Marionette): without them on
  //    a new profile, put back while it runs, then a restart. The autoconfig
  //    prefs go in both default pref folders Gecko reads.
  for (
    const dir of [["defaults", "pref"], ["browser", "defaults", "preferences"]]
  ) {
    Deno.mkdirSync(path.join(copyDir, ...dir), { recursive: true });
    Deno.writeTextFileSync(
      path.join(copyDir, ...dir, "hune-qa-probe.js"),
      [
        'pref("general.config.filename", "hune-qa-probe.cfg");',
        'pref("general.config.obscure_value", 0);',
        'pref("general.config.sandbox_enabled", false);',
        "",
      ].join("\n"),
    );
  }
  Deno.writeTextFileSync(
    path.join(copyDir, "hune-qa-probe.cfg"),
    DEVTOOLS_PROBE_CFG,
  );
  const devRound = async (
    label: string,
    restore: boolean,
    devProfile: string,
  ) => {
    const outFile = path.join(work, `${label}.json`);
    const env: Record<string, string> = {
      MOZ_CRASHREPORTER_DISABLE: "1",
      MOZ_HEADLESS: "1",
      HUNE_PROBE_OUT: outFile,
      HUNE_PROBE_JSON: jsonUrl,
      ...(restore
        ? {
          HUNE_PROBE_STASH: path.join(
            stash,
            "devtools",
            ...PACK_PIECES
              .devtools[0].split("/"),
          ),
          HUNE_PROBE_DEST: path.join(
            copyDir,
            ...PACK_PIECES.devtools[0].split("/"),
          ),
        }
        : {}),
    };
    Object.assign(env, isolatedEnv());
    Deno.writeTextFileSync(
      path.join(devProfile, "user.js"),
      prefLine("browser.aboutwelcome.enabled", false) + "\n",
    );
    const t0 = Date.now();
    const child = new Deno.Command(exeOf(copyDir), {
      args: ["--headless", "--no-remote", "-profile", devProfile],
      env,
      stdout: "null",
      stderr: "null",
    }).spawn();
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch { /* gone */ }
    }, 120_000);
    const status = await child.status;
    clearTimeout(timer);
    let result: unknown = null;
    try {
      result = JSON.parse(Deno.readTextFileSync(outFile));
    } catch { /* the probe wrote nothing */ }
    d[label] = {
      exitCode: status.code,
      seconds: (Date.now() - t0) / 1000,
      result,
    };
    return result;
  };
  const newProfile = () =>
    Deno.makeTempDirSync({ prefix: "hune-qa-packs-dev-" });
  // The probe itself, with DevTools in place.
  const baseline = await devRound("devtoolsBaseline", false, newProfile());
  if (!(baseline as { started?: boolean } | null)?.started) {
    f.push(finding(
      "packs",
      "the startup probe saw no first window on the whole build",
      JSON.stringify(d.devtoolsBaseline).slice(0, 1500),
      "visible bug",
      "hune/qa.ts",
    ));
  }
  takeOut("devtools");
  // Does Marionette (the QA's own driver) start without DevTools?
  try {
    const s = await start(copyDir, { prefs });
    d.marionetteWithoutDevtools = { session: true };
    await quit(s);
  } catch (e) {
    // start() has already ended that browser.
    d.marionetteWithoutDevtools = { session: false, error: String(e) };
  }
  const devProfile = newProfile();
  const withoutDev = await devRound("withoutDevtools", true, devProfile);
  // Known since run 47335938102: without DevTools the first window never
  // finishes its startup, so they stay in the package (docs/light.md).
  // Recorded, not a finding; a runtime that changes it shows up here.
  d.devtoolsRemovable = Boolean(
    (withoutDev as { started?: boolean } | null)?.started,
  );
  if (d.devtoolsRemovable) {
    await devRound("devtoolsRestarted", false, devProfile);
  }
  d.bytes = bytes;
  try {
    Deno.removeSync(work, { recursive: true });
  } catch { /* best effort */ }
}

// ---------------------------------------------------------------------------
// New tab after the first run (bugs-coeur B1, B3), media in a tab left
// (B7), first web page with and without a spare process (B5).
