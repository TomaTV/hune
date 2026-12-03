// SPDX-License-Identifier: MPL-2.0
//
// Packs the loose chrome, modules and resources of a Hune folder into
// Gecko's two omni.ja archives (stored, not deflated), the way Firefox ships
// them: omni.ja next to hune.exe and browser/omni.ja. Fewer files to install
// and to open at start; the size is the same. Opt-in for now
// (package.ts --omni): the checks that read loose files (strings.ts
// --runtime, package.ts --check-names) must run on an unpacked folder.
// Numbers and the reason it is not the default: docs/light.md, "Package size".
//
//   deno run -A hune/omni.ts <Hune folder>

import * as path from "@std/path";
import { existsSync } from "@std/fs";

/** Folders and files of the GRE directory that go into omni.ja. */
export const GRE_ITEMS = [
  "chrome",
  "components",
  "modules",
  "moz-src",
  "res",
  "localization",
  "hyphenation",
  "actors",
  "contentaccessible",
  "defaults",
  "greprefs.js",
  "noraneko",
  "hune",
];
/** Same for the application directory (browser/). */
export const APP_ITEMS = [
  "actors",
  "chrome",
  "components",
  "defaults",
  "localization",
  "modules",
];

/**
 * The manifest at the root of an omni.ja: relative paths resolve inside the
 * archive, so every manifest the archive holds is listed here. Gecko does
 * not read the loose chrome.manifest of a directory that has an omni.ja.
 */
export function rootManifest(manifests: string[]): string {
  return manifests.map((m) => `manifest ${m}`).join("\n") + "\n";
}

function run(cmd: string, args: string[], cwd: string): void {
  const out = new Deno.Command(cmd, {
    args,
    cwd,
    stdout: "inherit",
    stderr: "inherit",
  }).outputSync();
  if (!out.success) throw new Error(`${cmd} failed with code ${out.code}`);
}

function pack(
  dir: string,
  items: string[],
  manifests: string[],
  out: string,
): void {
  const present = items.filter((i) => existsSync(path.join(dir, i)));
  const manifest = path.join(dir, "chrome.manifest");
  Deno.writeTextFileSync(manifest, rootManifest(manifests));
  const names = ["chrome.manifest", ...present];
  if (existsSync(out)) Deno.removeSync(out);
  if (Deno.build.os === "windows") {
    // The system bsdtar writes zip; a GNU tar earlier in PATH does not.
    run(
      path.join(
        Deno.env.get("SystemRoot") ?? "C:\\Windows",
        "System32",
        "tar.exe",
      ),
      [
        "--format",
        "zip",
        "--options",
        "zip:compression=store",
        "-c",
        "-f",
        out,
        ...names,
      ],
      dir,
    );
  } else {
    run("zip", ["-q", "-r", "-0", "-X", out, ...names], dir);
  }
  Deno.removeSync(manifest);
  for (const i of present) {
    Deno.removeSync(path.join(dir, i), { recursive: true });
  }
}

/**
 * Packs a finished Hune folder in place; returns the two archives. Throws,
 * touching nothing, when either archive is already there.
 */
export function packOmni(dir: string): string[] {
  for (
    const f of [path.join(dir, "omni.ja"), path.join(dir, "browser", "omni.ja")]
  ) {
    if (existsSync(f)) throw new Error(`${f} exists: already packed`);
  }
  const loose = path.join(dir, "chrome.manifest");
  const kept = existsSync(loose) ? Deno.readTextFileSync(loose) : "";
  const manifests = [
    "chrome/chrome.manifest",
    "components/components.manifest",
    ...kept.split(/\r?\n/)
      .map((l) => /^manifest\s+(\S+)/.exec(l)?.[1])
      .filter((m): m is string =>
        !!m && !m.startsWith("chrome/") && !m.startsWith("components/")
      ),
  ];
  const gre = path.join(dir, "omni.ja");
  pack(dir, GRE_ITEMS, manifests, gre);
  const browser = path.join(dir, "browser");
  const app = path.join(browser, "omni.ja");
  pack(browser, APP_ITEMS, [
    "chrome/chrome.manifest",
    "components/components.manifest",
  ], app);
  return [gre, app];
}

if (import.meta.main) {
  const dir = Deno.args[0];
  if (!dir) {
    console.error("usage: omni.ts <Hune folder>");
    Deno.exit(2);
  }
  for (const f of packOmni(path.resolve(dir))) {
    console.log(`[omni] ${f} (${(Deno.statSync(f).size / 1e6).toFixed(1)} MB)`);
  }
}
