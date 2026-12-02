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
let profileRoot: string;
let floorpRoot: string;
if (target === "windows") {
  const appData = Deno.env.get("APPDATA") ?? "";
  profileRoot = path.join(appData, "Hune");
  floorpRoot = path.join(appData, "Floorp");
} else {
  const home = Deno.makeTempDirSync({ prefix: "hune-smoke-home-" });
  env.HOME = home;
  profileRoot = path.join(home, ".hune");
  floorpRoot = path.join(home, ".floorp");
}

const shot = path.join(OUT, "shot.png");
if (existsSync(shot)) Deno.removeSync(shot);
const started = Date.now();
const cmd = new Deno.Command(exe, {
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
const child = cmd.spawn();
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
if (!ok) {
  console.error(
    "[smoke] FAILED; last output:\n" + text.split("\n").slice(-40).join("\n"),
  );
  Deno.exit(1);
}
console.log(`[smoke] OK in ${seconds.toFixed(1)} s`);
