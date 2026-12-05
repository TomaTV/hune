// SPDX-License-Identifier: MPL-2.0
//
// Builds Hune's Windows installer with Inno Setup 6 from the unpacked
// package that hune/package.ts leaves in _dist/hune-package/windows/Hune:
//
//   _dist/hune-package/Hune-<version>-windows-x86_64-setup.exe
//
// next to the portable zip, and its name in installer-name.txt. The script
// is hune/installer/hune.iss; this file passes it the version from
// hune/version.json, the package folder and Hune's icons. Windows only
// (Inno Setup's compiler is a Windows program).
//
//   deno run -A hune/installer.ts [--iscc <ISCC.exe>] [--source <Hune folder>]
//
// ISCC.exe: --iscc, else HUNE_ISCC, else Inno Setup 6's usual folders.

import * as path from "@std/path";
import { existsSync } from "@std/fs";
import { LICENCE_FILES } from "./apply.ts";
import { PACK_LIST, parsePackList } from "./chrome/modules/HunePacksCore.mjs";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const OUT = path.join(ROOT, "_dist", "hune-package");
export const SCRIPT = path.join(ROOT, "hune", "installer", "hune.iss");

/**
 * The four-number version Windows shows in file properties
 * (VersionInfoVersion): 0.1.0-gecko.3 → 0.1.0.3, 1.2.0 → 1.2.0.0. Only for
 * display; Hune's version order is semver (HuneUpdateCore.mjs).
 */
export function fileVersion(version: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!m) throw new Error(`hune/version.json: bad version ${version}`);
  const pre = /(\d+)$/.exec(m[4] ?? "")?.[1] ?? "0";
  const parts = [m[1], m[2], m[3], pre].map(Number);
  if (parts.some((n) => n > 65535)) {
    throw new Error(`version ${version}: a part is above 65535`);
  }
  return parts.join(".");
}

export function setupName(version: string): string {
  return `Hune-${version}-windows-x86_64-setup`;
}

/**
 * Files the installer copies must come from a finished Windows package:
 * the launcher is there, and nothing in it would clash with the
 * uninstaller Inno Setup writes (unins000.*) or is the runtime's own NSIS
 * helper (removed by hune/apply.ts). Returns what is wrong, or [].
 */
export function checkSource(dir: string): string[] {
  const problems: string[] = [];
  if (!existsSync(path.join(dir, "hune.exe"))) problems.push("no hune.exe");
  for (const name of LICENCE_FILES) {
    if (!existsSync(path.join(dir, name))) {
      problems.push(`no ${name} (run hune/apply.ts)`);
    }
  }
  for (const e of Deno.readDirSync(dir)) {
    if (/^unins\d{3}\./i.test(e.name)) {
      problems.push(`${e.name} would clash`);
    }
  }
  if (existsSync(path.join(dir, "uninstall", "helper.exe"))) {
    problems.push("uninstall/helper.exe still there (run hune/apply.ts)");
  }
  return problems;
}

/**
 * The optional packs a light package left out (hune-packs.txt, written by
 * hune/packs.ts) as hune.iss reads them, "sha256:name;...": an upgrade
 * keeps those files when they have this SHA-256, and an install for all
 * users fetches them. Empty for a full package.
 */
export function packsDefine(source: string): string {
  const list = path.join(source, PACK_LIST);
  if (!existsSync(list)) return "";
  return parsePackList(Deno.readTextFileSync(list))
    .map((f) => `${f.sha256}:${f.path}`).join(";");
}

/**
 * hune.packs.baseUrl as hune/prefs/hune.js sets it: where an install for
 * all users fetches the packs (the browser's own default address).
 */
export function packsBaseUrl(): string {
  const prefs = Deno.readTextFileSync(
    path.join(ROOT, "hune", "prefs", "hune.js"),
  );
  const m = /^pref\("hune\.packs\.baseUrl", "([^"]*)"\);/m.exec(prefs);
  if (!m || !/^https:\/\/[^\s|{}]+$/.test(m[1])) {
    throw new Error("hune/prefs/hune.js: no https hune.packs.baseUrl");
  }
  return m[1];
}

/** ISCC.exe's arguments: every value hune.iss needs, as /D defines. */
export function isccArgs(
  version: string,
  source: string,
  outDir: string,
): string[] {
  const icons = path.join(ROOT, "hune", "branding", "icons");
  const art = path.join(ROOT, "hune", "installer", "art");
  const defines: Record<string, string> = {
    HuneVersion: version,
    HuneFileVersion: fileVersion(version),
    HuneSource: source,
    HuneOutputDir: outDir,
    HuneOutputBase: setupName(version),
    HuneIcon: path.join(icons, "hune.ico"),
    HuneWizardImage: ["164x314", "246x471", "328x628"]
      .map((s) => path.join(art, `wizard-${s}.png`)).join(","),
    HuneWizardSmallImage: ["55", "83", "110"]
      .map((s) => path.join(art, `wizard-small-${s}.png`)).join(","),
    HunePacks: packsDefine(source),
    HunePacksUrl: packsBaseUrl(),
  };
  return [
    "/Qp",
    ...Object.entries(defines).map(([k, v]) => `/D${k}=${v}`),
    SCRIPT,
  ];
}

function findIscc(): string {
  const given = arg("--iscc") ?? Deno.env.get("HUNE_ISCC");
  const candidates = given ? [given] : [
    path.join(
      Deno.env.get("ProgramFiles(x86)") ?? "C:\\Program Files (x86)",
      "Inno Setup 6",
      "ISCC.exe",
    ),
    path.join(
      Deno.env.get("LOCALAPPDATA") ?? "",
      "Programs",
      "Inno Setup 6",
      "ISCC.exe",
    ),
  ];
  const found = candidates.find((c) => existsSync(c));
  if (!found) {
    throw new Error(
      `Inno Setup 6 not found (${
        candidates.join(", ")
      }): install it or pass --iscc`,
    );
  }
  return found;
}

function arg(name: string): string | undefined {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : undefined;
}

async function main(): Promise<void> {
  if (Deno.build.os !== "windows") {
    throw new Error("Inno Setup runs on Windows only");
  }
  const version = JSON.parse(
    Deno.readTextFileSync(path.join(ROOT, "hune", "version.json")),
  ).version;
  const source = path.resolve(
    arg("--source") ?? path.join(OUT, "windows", "Hune"),
  );
  const problems = checkSource(source);
  if (problems.length) {
    throw new Error(`${source}: ${problems.join("; ")}`);
  }
  const iscc = findIscc();
  Deno.mkdirSync(OUT, { recursive: true });
  const exe = path.join(OUT, `${setupName(version)}.exe`);
  if (existsSync(exe)) Deno.removeSync(exe);
  const started = Date.now();
  console.log(`[installer] ${iscc} (Hune ${version}, from ${source})`);
  const out = await new Deno.Command(iscc, {
    args: isccArgs(version, source, OUT),
    stdout: "inherit",
    stderr: "inherit",
  }).output();
  if (!out.success || !existsSync(exe)) {
    throw new Error(`ISCC failed (exit ${out.code})`);
  }
  const size = Deno.statSync(exe).size;
  console.log(
    `[installer] done: ${exe} (${(size / 1e6).toFixed(1)} MB) in ${
      ((Date.now() - started) / 1000).toFixed(0)
    } s`,
  );
  Deno.writeTextFileSync(
    path.join(OUT, "installer-name.txt"),
    path.basename(exe),
  );
}

if (import.meta.main) {
  try {
    await main();
  } catch (e) {
    console.error(`[installer] ERROR: ${e instanceof Error ? e.message : e}`);
    Deno.exit(1);
  }
}
