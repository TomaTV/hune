// SPDX-License-Identifier: MPL-2.0
//
// Session smoke test of a packaged Hune (G13): start it headless with
// Marionette on a fresh profile, open a local page, open Hune's settings,
// read the browser console, and quit cleanly.
//
//   deno run -A hune/session-smoke.ts [--target linux|windows] [--port 2829]
//                                     [--settle 20] [--bin <Hune folder>]
//
// Fails when a step fails, when the browser does not exit by itself after
// the quit request, or when the console holds an error raised by Hune's own
// code (chrome://hune-*, Hune's features). Errors from Firefox or Floorp
// code are listed in the result but do not fail the run: they are upstream
// noise to triage, not regressions of this layer.
//
// Writes _dist/hune-session-smoke/result.json.

import * as path from "@std/path";
import { endGuard, launchHune, startGuard } from "./qa-sandbox.ts";
import { MarionetteClient } from "../tools/src/browser_connector.ts";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const OUT = path.join(ROOT, "_dist", "hune-session-smoke");

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : fallback;
}

const target = arg(
  "--target",
  Deno.build.os === "windows" ? "windows" : "linux",
);
const port = Number(arg("--port", "2829"));
// Seconds to leave the browser idle before reading the console, so errors of
// startup background jobs (remote settings, GMP, search) are caught too.
const settle = Number(arg("--settle", "20"));
// --bin: an unpacked build elsewhere (default: the last package).
const binDir = path.resolve(
  arg("--bin", path.join(ROOT, "_dist", "hune-package", target, "Hune")),
);
const exe = path.join(binDir, target === "windows" ? "hune.exe" : "hune-bin");

/** Console sources that belong to Hune's layer. */
const HUNE_SOURCE =
  /chrome:\/\/hune-|hune-(theme|spaces|pages|mods)|\/hune\/chrome\//;

Deno.mkdirSync(OUT, { recursive: true });
const tmp = Deno.makeTempDirSync({ prefix: "hune-session-smoke-" });
const profile = path.join(tmp, "profile");
Deno.mkdirSync(profile);
Deno.writeTextFileSync(
  path.join(profile, "user.js"),
  `user_pref("marionette.port", ${port});\n`,
);
const page = path.join(tmp, "page.html");
Deno.writeTextFileSync(
  page,
  "<!doctype html><title>Hune smoke page</title><p id=ok>ok</p>",
);

const env: Record<string, string> = {
  MOZ_CRASHREPORTER_DISABLE: "1",
  MOZ_HEADLESS: "1",
  MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1", // chrome-context scripts
};
if (target !== "windows") env.HOME = tmp;

const steps: Record<string, unknown> = {};
const started = Date.now();
const guard = await startGuard();
const { child } = launchHune(exe, {
  args: ["--headless", "--marionette", "--no-remote", "-profile", profile],
  env,
});
const exited = child.status;

async function waitPort(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      (await Deno.connect({ hostname: "127.0.0.1", port })).close();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error(`Marionette did not open port ${port}`);
}

async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  seconds = 20,
): Promise<T> {
  let last = await fn();
  for (let i = 0; i < seconds * 4 && !ok(last); i++) {
    await new Promise((r) => setTimeout(r, 250));
    last = await fn();
  }
  return last;
}

let failure = "";
let consoleErrors: { source: string; message: string; hune: boolean }[] = [];
try {
  await waitPort();
  const m = await MarionetteClient.connect(port);
  await m.setContext("chrome");
  steps.startSeconds = (Date.now() - started) / 1000;
  steps.windowReady = await poll(
    () =>
      m.executeScript(
        "return !!(window.gBrowser && gBrowser.tabs.length && " +
          "window.delayedStartupPromise);",
      ),
    Boolean,
  );

  // A local page in the content process.
  await m.setContext("content");
  await m.navigate(path.toFileUrl(page).href);
  steps.pageTitle = await m.getTitle();
  steps.pageText = await m.executeScript(
    "return document.getElementById('ok')?.textContent;",
  );

  // Hune's settings in a new tab.
  await m.setContext("chrome");
  await m.executeScript(
    "gBrowser.selectedTab = gBrowser.addTrustedTab('about:settings');",
  );
  const handles: string[] = await m.send("WebDriver:GetWindowHandles");
  await m.send("WebDriver:SwitchToWindow", {
    handle: handles[handles.length - 1],
  });
  await m.setContext("content");
  steps.settingsSections = await poll(
    () =>
      m.executeScript(
        "return document.querySelectorAll('#sections section').length;",
      ),
    (n: number) => n > 0,
  );
  steps.settingsTitle = await m.getTitle();

  // Console errors since start, after the idle time.
  await new Promise((r) => setTimeout(r, settle * 1000));
  await m.setContext("chrome");
  consoleErrors = await m.executeScript(`
    return Services.console.getMessageArray()
      .filter(e => e instanceof Ci.nsIScriptError &&
        !(e.flags & Ci.nsIScriptError.warningFlag) &&
        !(e.flags & Ci.nsIScriptError.infoFlag))
      .map(e => ({ source: e.sourceName || "", message: e.errorMessage }));
  `);
  consoleErrors = consoleErrors.map((e) => ({
    ...e,
    hune: HUNE_SOURCE.test(e.source) || HUNE_SOURCE.test(e.message),
  }));

  try {
    await m.send("Marionette:Quit", { flags: ["eAttemptQuit"] });
  } catch { /* the connection closes as the browser quits */ }
} catch (e) {
  failure = e instanceof Error ? e.message : String(e);
}

const timer = setTimeout(() => {
  try {
    child.kill();
  } catch { /* already gone */ }
}, 30_000);
const status = await exited;
clearTimeout(timer);

const huneErrors = consoleErrors.filter((e) => e.hune);
const result = {
  target,
  seconds: (Date.now() - started) / 1000,
  steps,
  exitCode: status.code,
  quitCleanly: status.success,
  consoleErrors: consoleErrors.length,
  huneErrors,
  otherErrors: consoleErrors.filter((e) => !e.hune),
  failure,
};
Deno.writeTextFileSync(
  path.join(OUT, "result.json"),
  JSON.stringify(result, null, 2),
);
try {
  Deno.removeSync(tmp, { recursive: true });
} catch { /* best effort */ }

const ok = !failure && result.quitCleanly &&
  steps.pageTitle === "Hune smoke page" && steps.pageText === "ok" &&
  Number(steps.settingsSections) > 0 && huneErrors.length === 0;
console.log(JSON.stringify({ ...result, otherErrors: undefined }, null, 2));
console.log(
  `[session-smoke] ${ok ? "OK" : "FAILED"}: ${consoleErrors.length} console ` +
    `error(s), ${huneErrors.length} from Hune; details in ${
      path.relative(ROOT, OUT)
    }/result.json`,
);
Deno.exit((await endGuard(guard)) || (ok ? 0 : 1));
