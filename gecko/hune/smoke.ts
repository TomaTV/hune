// SPDX-License-Identifier: MPL-2.0
//
// Smoke test of a packaged Hune (hune/package.ts output): start it headless,
// take a screenshot, and check that the profile went to Hune's own folder
// (%APPDATA%\Hune on Windows, ~/.hune on Linux) and never to Floorp's.
//
//   deno run -A hune/smoke.ts [--target windows|linux] [--url https://example.org]
//
// Writes _dist/hune-smoke/{shot.png,stdout.txt,result.json}. Exit code 1 on
// failure.

import * as path from "@std/path";
import { existsSync } from "@std/fs";
import { endGuard, isolatedEnv, launchHune, startGuard } from "./qa-sandbox.ts";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const OUT = path.join(ROOT, "_dist", "hune-smoke");

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : fallback;
}

const target = arg(
  "--target",
  Deno.build.os === "windows" ? "windows" : "linux",
);
const url = arg("--url", "https://example.org/");
const binDir = path.join(ROOT, "_dist", "hune-package", target, "Hune");
const exe = path.join(binDir, target === "windows" ? "hune.exe" : "hune-bin");

Deno.mkdirSync(OUT, { recursive: true });
const env: Record<string, string> = { MOZ_CRASHREPORTER_DISABLE: "1" };
// No -profile: Hune picks its own default folder, in a temporary home.
const sandbox = isolatedEnv();
const guard = await startGuard();
let profileRoot: string;
let floorpRoot: string;
if (target === "windows") {
  profileRoot = path.join(sandbox.APPDATA, "Hune");
  floorpRoot = path.join(sandbox.APPDATA, "Floorp");
} else {
  profileRoot = path.join(sandbox.HOME, ".hune");
  floorpRoot = path.join(sandbox.HOME, ".floorp");
}

const shot = path.join(OUT, "shot.png");
if (existsSync(shot)) Deno.removeSync(shot);
const started = Date.now();
const launched = launchHune(exe, {
  sandbox,
  args: [
    "--headless",
    "--no-remote",
    "--window-size",
    "1280,800",
    "--screenshot",
    shot,
    url,
  ],
  env,
  stdout: "piped",
  stderr: "piped",
});
const child = launched.child;
const timer = setTimeout(() => {
  try {
    child.kill();
  } catch { /* already gone */ }
}, 120_000);
const out = await child.output();
clearTimeout(timer);
const seconds = (Date.now() - started) / 1000;
const text = new TextDecoder().decode(out.stdout) +
  new TextDecoder().decode(out.stderr);
Deno.writeTextFileSync(path.join(OUT, "stdout.txt"), text);

const checks = {
  exitCode: out.code,
  seconds,
  screenshot: existsSync(shot),
  huneProfile: existsSync(path.join(profileRoot, "profiles.ini")),
  noFloorpProfile: !existsSync(floorpRoot),
  profileRoot,
};
Deno.writeTextFileSync(
  path.join(OUT, "result.json"),
  JSON.stringify(checks, null, 2),
);
console.log(JSON.stringify(checks, null, 2));
const ok = checks.screenshot && checks.huneProfile && checks.noFloorpProfile;
const touched = await endGuard(guard);
if (touched) Deno.exit(1);
if (!ok) {
  console.error(
    "[smoke] FAILED; last output:\n" + text.split("\n").slice(-40).join("\n"),
  );
  Deno.exit(1);
}
console.log(`[smoke] OK in ${seconds.toFixed(1)} s`);
