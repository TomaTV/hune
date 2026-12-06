// SPDX-License-Identifier: MPL-2.0
//
// Builds a portable Hune package from Floorp's prebuilt runtime, without
// compiling Gecko:
//
//   1. download the locked runtime (floorp-runtime.lock.json, sha256 checked)
//   2. build the UI (feles-build before-mach) unless --skip-ui-build
//   3. apply Floorp's runtime JS patches (tools/patches) and pref overrides
//   4. copy the built UI into the runtime and register it (noraneko/)
//   5. inject the UI loader into browser.xhtml (tools/scripts/xhtml.ts)
//   6. unpack the built-in languages (hune/langpacks.ts, sha256 checked)
//   7. apply Hune's layer (hune/apply.ts): branding, prefs, policies, theme,
//      install folder cleaned; no file name says Firefox or Floorp
//   8. store Firefox's .js/.mjs without comments and indentation
//      (hune/minify.ts; --no-minify skips it), and with --omni, pack
//      chrome and resources into omni.ja (hune/omni.ts)
//   8b. with --packs, take the optional packs out (hune/packs.ts): the
//      WebGPU compiler and the local AI libraries go to
//      _dist/hune-package/packs/<sha256>.dll, their SHA-256 into the build
//      (full package by default: PACKS_BY_DEFAULT)
//   9. zip it: _dist/hune-package/Hune-<version>-<target>-x86_64-portable.zip
//      (the Windows installer is built from the same folder by
//      hune/installer.ts)
//
// The target can differ from the host: the Windows zip can be assembled on
// Linux (only the launcher icon needs rcedit, run when --rcedit is given).
//
//   deno run -A hune/package.ts --target windows [--skip-ui-build] [--rcedit path] [--omni]
//       [--skip-langpacks]  (development only: no built-in languages)
//       [--no-minify]       (Firefox's scripts as Mozilla wrote them)
//       [--packs | --full]  (optional packs out of the package, or in it)
//   deno run -A hune/package.ts --check-names <unpacked Hune folder>

import * as path from "@std/path";
import { copySync, existsSync } from "@std/fs";
import { encodeHex } from "@std/encoding/hex";
import { applyHune, type Target } from "./apply.ts";
import { installLangpacks } from "./langpacks.ts";
import { packOmni } from "./omni.ts";
import { findDevUrls } from "./devurls.ts";
import { minifyScripts } from "./minify.ts";
import { takeOutPacks } from "./packs.ts";
import { loadTable, rewriteRuntime } from "./rename.ts";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const OUT = path.join(ROOT, "_dist", "hune-package");
const CACHE = path.join(ROOT, "_dist", "hune-cache");

interface LockArtifact {
  platform: string;
  architecture: string;
  format: string;
  asset: { name: string; size: number; sha256: string };
  version: string;
  buildId: string;
}

function arg(name: string): string | undefined {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : undefined;
}

function log(message: string): void {
  console.log(`[package] ${message}`);
}

function run(
  cmd: string,
  args: string[],
  cwd = ROOT,
  env?: Record<string, string>,
): void {
  log(`$ ${cmd} ${args.join(" ")}`);
  const out = new Deno.Command(cmd, {
    args,
    cwd,
    env,
    stdout: "inherit",
    stderr: "inherit",
  })
    .outputSync();
  if (!out.success) throw new Error(`${cmd} failed with code ${out.code}`);
}

async function sha256(file: string): Promise<string> {
  const data = await Deno.readFile(file);
  return encodeHex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}

async function download(
  lock: { source: { repository: string; ref: string } },
  a: LockArtifact,
) {
  Deno.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, a.asset.name);
  if (existsSync(file) && (await sha256(file)) === a.asset.sha256) {
    log(`runtime cached: ${a.asset.name}`);
    return file;
  }
  const url = `https://github.com/${lock.source.repository}/releases/download/${
    encodeURIComponent(lock.source.ref)
  }/${encodeURIComponent(a.asset.name)}`;
  log(`downloading ${url} (${(a.asset.size / 1e6).toFixed(0)} MB)`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  const f = await Deno.open(file, {
    write: true,
    create: true,
    truncate: true,
  });
  await res.body.pipeTo(f.writable);
  const digest = await sha256(file);
  if (digest !== a.asset.sha256) {
    Deno.removeSync(file);
    throw new Error(`sha256 mismatch for ${a.asset.name}: ${digest}`);
  }
  log(`sha256 ok: ${digest}`);
  return file;
}

/** Windows' own bsdtar (reads and writes zip); GNU tar from Git Bash cannot. */
function winTar(): string {
  return path.join(
    Deno.env.get("SystemRoot") ?? "C:\\Windows",
    "System32",
    "tar.exe",
  );
}

function extract(archive: string, format: string, dest: string): void {
  if (existsSync(dest)) Deno.removeSync(dest, { recursive: true });
  Deno.mkdirSync(dest, { recursive: true });
  if (format === "zip") {
    if (Deno.build.os === "windows") {
      run(winTar(), ["-xf", archive, "-C", dest]);
    } else run("unzip", ["-q", archive, "-d", dest]);
  } else if (format === "tar.xz") {
    run("tar", ["-xJf", archive, "-C", dest]);
  } else {
    throw new Error(`unsupported runtime format: ${format}`);
  }
}

function applyFloorpPatches(binDir: string, target: Target): void {
  const dir = path.join(ROOT, "tools", "patches");
  const patches = [...Deno.readDirSync(dir)]
    .map((e) => e.name)
    .filter((n) => n.endsWith(".patch"))
    .filter((n) => {
      const m = n.match(/\.(darwin|linux|windows)\.patch$/);
      return !m || m[1] === target;
    })
    .sort();
  // The runtime sits inside the hune checkout: stop git from finding that
  // repository, so patch paths stay relative to the runtime directory.
  const env = { GIT_CEILING_DIRECTORIES: path.dirname(binDir) };
  for (const p of patches) {
    const file = path.join(dir, p);
    const reverse = new Deno.Command("git", {
      args: ["apply", "--reverse", "--check", file],
      cwd: binDir,
      env,
      stdout: "null",
      stderr: "null",
    }).outputSync();
    if (reverse.success) {
      log(`patch already in runtime: ${p}`);
      continue;
    }
    run("git", ["apply", "--check", file], binDir, env);
    run("git", ["apply", file], binDir, env);
  }
  log(`${patches.length} Floorp runtime patches checked`);
  // The patched files read Floorp's prefs: they get Hune's names (rename.ts).
  const renamed = rewriteRuntime(binDir, dir, loadTable());
  log(`${renamed.length} patched runtime file(s) use Hune's pref names`);
}

function applyFloorpPrefs(binDir: string): void {
  const firefoxJs = path.join(
    binDir,
    "browser/defaults/preferences/firefox.js",
  );
  // Forward slashes: on Windows this runs in Git Bash.
  const slash = (p: string) => p.replaceAll("\\", "/");
  run("bash", [
    slash(path.join(ROOT, "static/gecko/pref/override.sh")),
    slash(firefoxJs),
  ]);
}

function injectUi(binDir: string): void {
  const dir = path.join(binDir, "noraneko");
  if (existsSync(dir)) Deno.removeSync(dir, { recursive: true });
  Deno.mkdirSync(dir, { recursive: true });
  // Hune: Floorp's notes and profile manager pages are not packaged: only
  // the panel sidebar and the profile manager button opened them, and both
  // features are out of the bundle (browser-features/chrome/common/mod.ts);
  // nothing else loads chrome://noraneko-notes/ or
  // chrome://noraneko-profile-manager/ (JOURNAL.md 2026-12-04 Size).
  // Neither is Floorp's hub (pages-settings, chrome://noraneko-settings/):
  // Hune's settings page took over what was useful (issue #51,
  // docs/hub.md).
  const mounts: Array<[string, string]> = [
    ["content", "bridge/loader-features/_dist"],
    ["startup", "bridge/startup/_dist"],
    ["skin", "browser-features/skin"],
    ["resource", "bridge/loader-modules/_dist"],
    ["pages-modal-child", "browser-features/pages-modal-child/_dist"],
    ["pages-aboutDialog", "browser-features/pages-aboutDialog/_dist"],
  ];
  const skip = new Set([
    "node_modules",
    "deno.json",
    "package.json",
    "moz.build",
    "jar.mn",
    // Unit tests of Floorp's modules, never loaded by the browser.
    "test",
  ]);
  for (const [sub, from] of mounts) {
    const src = path.join(ROOT, from);
    if (!existsSync(src)) throw new Error(`UI build output missing: ${src}`);
    const dst = path.join(dir, sub);
    Deno.mkdirSync(dst, { recursive: true });
    for (const e of Deno.readDirSync(src)) {
      if (skip.has(e.name) || e.name.endsWith(".map")) continue;
      copySync(path.join(src, e.name), path.join(dst, e.name), {
        overwrite: true,
      });
    }
  }
  Deno.writeTextFileSync(
    path.join(dir, "noraneko.manifest"),
    [
      "content noraneko content/ contentaccessible=yes",
      "content noraneko-startup startup/ contentaccessible=yes",
      "content noraneko-skin skin/ contentaccessible=yes",
      "resource noraneko resource/ contentaccessible=yes",
      "content noraneko-pages-aboutdialog pages-aboutDialog/ contentaccessible=yes",
      "override chrome://browser/content/aboutDialog.xhtml chrome://noraneko-pages-aboutdialog/content/aboutDialog.html",
      "content noraneko-modal-child pages-modal-child/ contentaccessible=yes",
      "",
    ].join("\n"),
  );
  const manifest = path.join(binDir, "chrome.manifest");
  const text = Deno.readTextFileSync(manifest);
  if (!text.includes("manifest noraneko/noraneko.manifest")) {
    Deno.writeTextFileSync(
      manifest,
      `${text.trimEnd()}\nmanifest noraneko/noraneko.manifest\n`,
    );
  }
  run("deno", [
    "run",
    "--allow-read",
    "--allow-write",
    "tools/scripts/xhtml.ts",
    binDir,
  ]);
  log("UI copied into noraneko/ and injected into browser.xhtml");
}

/**
 * Folders whose file names are addresses (chrome://, resource://,
 * moz-src://) written in Firefox's and Floorp's compiled code and scripts:
 * renaming a file there breaks whatever loads it. Nothing in them is seen
 * in Explorer at the top of the install folder.
 */
export const NAME_CHECK_SKIP = [
  "browser/chrome",
  "browser/localization",
  "browser/modules",
  "chrome",
  "localization",
  "modules",
  "moz-src",
  "noraneko",
];

/** Files outside NAME_CHECK_SKIP whose name says Firefox or Floorp. */
export function checkFileNames(binDir: string): string[] {
  const found: string[] = [];
  const walk = (rel: string) => {
    for (const e of Deno.readDirSync(path.join(binDir, rel))) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (/firefox|floorp/i.test(e.name)) found.push(child);
      if (e.isDirectory && !NAME_CHECK_SKIP.includes(child)) walk(child);
    }
  };
  walk("");
  return found.sort();
}

function assertFileNames(binDir: string): void {
  const found = checkFileNames(binDir);
  if (found.length) {
    throw new Error(
      `file names with Firefox or Floorp in the package: ${found.join(", ")}`,
    );
  }
  log(
    `file names: none says Firefox or Floorp (outside ${NAME_CHECK_SKIP.length} resource folders)`,
  );
}

function assertNoDevUrls(binDir: string): void {
  const found = findDevUrls(binDir);
  if (found.length) {
    throw new Error(`dev-server addresses in the package: ${found.join(", ")}`);
  }
  log("no dev-server address (localhost:51xx), archives included");
}

/**
 * Whether the optional packs leave the package (hune/packs.ts). Until the
 * packs are online at hune.packs.baseUrl, a package is full unless
 * --packs is given. To make light packages the default, set this to true
 * (docs/light.md "Optional packs"); --full then builds a full one.
 */
export const PACKS_BY_DEFAULT = false;

export function withPacks(args: string[]): boolean {
  if (args.includes("--packs")) return true;
  if (args.includes("--full")) return false;
  return PACKS_BY_DEFAULT;
}

function huneVersion(): string {
  return JSON.parse(
    Deno.readTextFileSync(path.join(ROOT, "hune", "version.json")),
  ).version;
}

async function main(): Promise<void> {
  const checkOnly = arg("--check-names");
  if (checkOnly) {
    assertFileNames(path.resolve(checkOnly));
    assertNoDevUrls(path.resolve(checkOnly));
    return;
  }
  const target = (arg("--target") ??
    (Deno.build.os === "windows" ? "windows" : "linux")) as Target;
  if (target !== "windows" && target !== "linux") {
    throw new Error(`bad --target ${target}`);
  }
  const started = Date.now();

  const lock = JSON.parse(
    Deno.readTextFileSync(path.join(ROOT, "floorp-runtime.lock.json")),
  );
  const artifact = (lock.artifacts as LockArtifact[]).find(
    (a) => a.platform === target && a.architecture === "x86_64",
  );
  if (!artifact) throw new Error(`no locked runtime for ${target}/x86_64`);
  log(
    `runtime: Firefox ${artifact.version} (${artifact.buildId}), ${artifact.asset.name}`,
  );

  const archive = await download(lock, artifact);
  const stage = path.join(OUT, target);
  extract(archive, artifact.format, stage);
  const binDir = path.join(stage, "floorp");
  if (!existsSync(binDir)) {
    throw new Error(`unexpected runtime layout in ${stage}`);
  }

  if (!Deno.args.includes("--skip-ui-build")) {
    run("deno", ["task", "feles-build", "build", "--phase", "before-mach"]);
  }
  applyFloorpPatches(binDir, target);
  applyFloorpPrefs(binDir);
  injectUi(binDir);
  if (Deno.args.includes("--skip-langpacks")) {
    // Development only, where archive.mozilla.org cannot be reached: a
    // package without the 11 built-in languages must never be released.
    log("language packs skipped (--skip-langpacks): English only");
  } else {
    await installLangpacks(binDir, (m) => log(m));
  }
  applyHune(binDir, {
    target,
    rebrandLauncher: true,
    log: (m) => log(m),
    testPage: Deno.args.includes("--test-page"),
  });
  if (Deno.args.includes("--no-minify")) {
    log("scripts left as they are (--no-minify)");
  } else {
    await minifyScripts(binDir, (m) => log(m));
  }
  const packsDir = path.join(OUT, "packs");
  if (existsSync(packsDir)) Deno.removeSync(packsDir, { recursive: true });
  if (withPacks(Deno.args)) {
    if (target !== "windows") throw new Error("--packs: Windows only");
    const files = await takeOutPacks(
      binDir,
      packsDir,
      huneVersion(),
      Deno.readTextFileSync(path.join(ROOT, "hune", "release-public-key.txt")),
    );
    for (const f of files) {
      log(
        `pack ${f.pack}: ${f.path} (${
          (f.size / 1e6).toFixed(1)
        } MB) left out, sha256 ${f.sha256}`,
      );
    }
    log(`packs to upload to hune.packs.baseUrl: ${packsDir}`);
  }
  assertFileNames(binDir);
  assertNoDevUrls(binDir);

  // rcedit runs after hune/apply.ts: the same values as huneVersionValue,
  // or Explorer would show "Hune" as hune.exe's company.
  const rcedit = arg("--rcedit");
  if (target === "windows" && rcedit) {
    run(rcedit, [
      path.join(binDir, "hune.exe"),
      "--set-icon",
      path.join(ROOT, "hune", "branding", "icons", "hune.ico"),
      "--set-version-string",
      "ProductName",
      "Hune",
      "--set-version-string",
      "FileDescription",
      "Hune",
      "--set-version-string",
      "CompanyName",
      "Flukx Studio",
      "--set-version-string",
      "InternalName",
      "hune",
      "--set-version-string",
      "OriginalFilename",
      "hune.exe",
      "--set-version-string",
      "LegalCopyright",
      "Flukx Studio. MPL 2.0.",
    ]);
  }

  const version = huneVersion();
  const finalDir = path.join(stage, "Hune");
  if (existsSync(finalDir)) Deno.removeSync(finalDir, { recursive: true });
  Deno.renameSync(binDir, finalDir);
  Deno.writeTextFileSync(
    path.join(finalDir, "HUNE-BUILD.txt"),
    [
      `Hune ${version} (portable, ${target} x86_64)`,
      `Runtime: Firefox ${artifact.version}, build ${artifact.buildId}, ${lock.source.repository}@${lock.source.ref}`,
      `Built: ${new Date().toISOString()}`,
      "Licences: MPL-2.0. Hune is built on Floorp (Ablaze) and Mozilla Firefox.",
      "",
    ].join("\n"),
  );
  if (Deno.args.includes("--omni")) {
    for (const f of packOmni(finalDir)) log(`omni: ${f}`);
  }
  const zipName = `Hune-${version}-${target}-x86_64-portable.zip`;
  const zip = path.join(OUT, zipName);
  if (existsSync(zip)) Deno.removeSync(zip);
  if (Deno.build.os === "windows") {
    // bsdtar (tar.exe, shipped with Windows 10+) writes zip with -a.
    run(winTar(), ["-a", "-c", "-f", zip, "Hune"], stage);
  } else {
    run("zip", ["-q", "-r", "-9", zip, "Hune"], stage);
  }
  const size = Deno.statSync(zip).size;
  log(
    `done: ${zip} (${(size / 1e6).toFixed(1)} MB) in ${
      ((Date.now() - started) / 1000).toFixed(0)
    } s`,
  );
  Deno.writeTextFileSync(path.join(OUT, "package-name.txt"), zipName);
}

if (import.meta.main) {
  try {
    await main();
  } catch (e) {
    console.error(`[package] ERROR: ${e instanceof Error ? e.message : e}`);
    Deno.exit(1);
  }
}
