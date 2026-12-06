// SPDX-License-Identifier: MPL-2.0
//
// Keeps QA and the visual bench away from the user's real folders. A Hune
// (or any browser) started by a test gets a temporary APPDATA, LOCALAPPDATA
// and HOME, so nothing it writes reaches %APPDATA%. On 2026-12-06 the bench
// wrote a hand-made profiles.ini over Thomas's real Zen one (issue 57).
// `realFolders` fingerprints the places a browser keeps its profile list, so
// a run that still touches one fails.

import * as path from "@std/path";

/** A fresh temporary home for one launched process. */
export function isolatedEnv(
  tmp: () => string = () => Deno.makeTempDirSync({ prefix: "hune-qa-home-" }),
): Record<string, string> {
  const root = tmp();
  const roaming = path.join(root, "AppData", "Roaming");
  const local = path.join(root, "AppData", "Local");
  Deno.mkdirSync(roaming, { recursive: true });
  Deno.mkdirSync(local, { recursive: true });
  return {
    APPDATA: roaming,
    LOCALAPPDATA: local,
    HOME: root,
    XDG_CONFIG_HOME: path.join(root, ".config"),
    XDG_CACHE_HOME: path.join(root, ".cache"),
  };
}

/** Files and folders where browsers keep their profile list (real ones). */
export function realFolders(
  env: (name: string) => string | undefined = (n) => Deno.env.get(n),
): string[] {
  const roaming = env("APPDATA");
  const local = env("LOCALAPPDATA");
  const out: string[] = [];
  if (roaming) {
    for (const d of ["Hune", "zen", "Mozilla/Firefox", "Floorp", "librewolf"]) {
      out.push(path.join(roaming, d), path.join(roaming, d, "profiles.ini"));
    }
  }
  if (local) {
    for (
      const d of [
        "Google/Chrome/User Data",
        "Microsoft/Edge/User Data",
        "BraveSoftware/Brave-Browser/User Data",
        "Hune",
      ]
    ) {
      out.push(path.join(local, d), path.join(local, d, "Local State"));
    }
  }
  return out;
}

/** "missing", or the modification time and size, of each watched path. */
export function fingerprint(paths: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of paths) {
    try {
      const s = Deno.statSync(p);
      out[p] = `${s.mtime?.getTime() ?? 0}:${s.size}`;
    } catch {
      out[p] = "missing";
    }
  }
  return out;
}

/** Paths whose fingerprint differs between two runs. */
export function changedPaths(
  before: Record<string, string>,
  after: Record<string, string>,
): string[] {
  return Object.keys(after).filter((p) => before[p] !== after[p]).sort();
}
