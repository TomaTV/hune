// SPDX-License-Identifier: MPL-2.0
//
// Keeps QA, the visual bench and every script that starts a browser away
// from the user's real folders. On 2026-12-06 the bench wrote a hand-made
// profiles.ini over Thomas's real Zen one (issue 57).
//
// Two layers:
//   1. `launchHune` is the only way scripts start a browser. The process gets
//      a temporary USERPROFILE, APPDATA, LOCALAPPDATA, HOME and TEMP (Windows
//      resolves its known folders from USERPROFILE, so APPDATA alone does not
//      move them), and the caller's environment cannot undo it.
//   2. `startGuard` / `guardRealFolders` fingerprint the places browsers keep
//      their profile list (Hune, Zen, Firefox, Floorp, LibreWolf, Chromium
//      browsers) before and after a run and report any change. If a real
//      browser is running, only the .ini files and `Local State` are compared,
//      since a running browser legitimately touches the rest.
//
// hune/qa_sandbox_test.ts fails if a script starts a browser any other way.

import { createHash } from "node:crypto";
import * as path from "@std/path";

const sandboxes: string[] = [];

/** A fresh temporary home for one launched process. */
export function isolatedEnv(
  tmp: () => string = () => Deno.makeTempDirSync({ prefix: "hune-qa-home-" }),
): Record<string, string> {
  const root = tmp();
  sandboxes.push(root);
  const roaming = path.join(root, "AppData", "Roaming");
  const local = path.join(root, "AppData", "Local");
  const temp = path.join(root, "Temp");
  for (const d of [roaming, local, temp]) {
    Deno.mkdirSync(d, { recursive: true });
  }
  return {
    USERPROFILE: root,
    APPDATA: roaming,
    LOCALAPPDATA: local,
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
    HOME: root,
    XDG_CONFIG_HOME: path.join(root, ".config"),
    XDG_CACHE_HOME: path.join(root, ".cache"),
  };
}

/** Deletes every sandbox made so far (fixtures and temp files with them). */
export function cleanupSandboxes(): void {
  for (const root of sandboxes.splice(0)) {
    try {
      Deno.removeSync(root, { recursive: true });
    } catch { /* still held by a process that is quitting, or gone */ }
  }
}

export type Spawner = (
  exe: string,
  options: Deno.CommandOptions,
) => Deno.ChildProcess;

const defaultSpawn: Spawner = (exe, options) =>
  new Deno.Command(exe, options).spawn();

export interface LaunchOptions {
  args: string[];
  /** Added to the process environment; the sandbox always wins. */
  env?: Record<string, string>;
  stdout?: "piped" | "null" | "inherit";
  stderr?: "piped" | "null" | "inherit";
  cwd?: string;
  /** An existing sandbox (from `isolatedEnv`), to read its folders afterwards. */
  sandbox?: Record<string, string>;
}

/**
 * Starts a browser (Hune, or another one the bench compares with) in a
 * sandbox. Returns the process and the sandbox it runs in.
 */
export function launchHune(
  exe: string,
  options: LaunchOptions,
  spawn: Spawner = defaultSpawn,
): { child: Deno.ChildProcess; sandbox: Record<string, string> } {
  const sandbox = options.sandbox ?? isolatedEnv();
  const child = spawn(exe, {
    args: options.args,
    env: { ...(options.env ?? {}), ...sandbox },
    stdout: options.stdout ?? "null",
    stderr: options.stderr ?? "null",
    ...(options.cwd ? { cwd: options.cwd } : {}),
  });
  return { child, sandbox };
}

const ROAMING_DIRS = [
  "Hune",
  "zen",
  "Mozilla/Firefox",
  "Floorp",
  "librewolf",
];
const LOCAL_DIRS = [
  "Hune",
  "zen",
  "Mozilla/Firefox",
  "Floorp",
  "librewolf",
  "Google/Chrome/User Data",
  "Microsoft/Edge/User Data",
  "BraveSoftware/Brave-Browser/User Data",
];
const HOME_DIRS = [
  ".hune",
  ".zen",
  ".mozilla/firefox",
  ".floorp",
  ".librewolf",
];
const LIST_FILES = ["profiles.ini", "installs.ini", "Local State"];

export interface RealFolders {
  /** Profile lists and `Local State`: always compared. */
  files: string[];
  /** Browser folders, compared by the names inside (the profile list). */
  dirs: string[];
}

/** The real places browsers keep their profile list. */
export function realFolders(
  env: (name: string) => string | undefined = (n) => Deno.env.get(n),
  home: string | undefined = Deno.env.get("USERPROFILE") ??
    Deno.env.get("HOME"),
): RealFolders {
  const roots: string[] = [];
  const roaming = env("APPDATA");
  const local = env("LOCALAPPDATA");
  if (roaming) roots.push(...ROAMING_DIRS.map((d) => path.join(roaming, d)));
  if (local) roots.push(...LOCAL_DIRS.map((d) => path.join(local, d)));
  if (home) roots.push(...HOME_DIRS.map((d) => path.join(home, d)));
  const files: string[] = [];
  const dirs: string[] = [];
  for (const r of roots) {
    dirs.push(r, path.join(r, "Profiles"));
    for (const f of LIST_FILES) files.push(path.join(r, f));
  }
  return { files, dirs };
}

function sha(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** "missing", a content hash (files) or a hash of the names inside (folders). */
export function fingerprint(paths: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of paths) {
    try {
      const s = Deno.statSync(p);
      out[p] = s.isDirectory
        ? "names:" +
          sha([...Deno.readDirSync(p)].map((e) => e.name).sort().join("\n"))
        : "content:" + sha(Deno.readFileSync(p));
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

/** Whether a real browser of the user is running (image names, not ours). */
export async function browserRunning(): Promise<boolean> {
  try {
    if (Deno.build.os === "windows") {
      const out = await new Deno.Command("tasklist", {
        args: ["/FO", "CSV", "/NH"],
        stdout: "piped",
        stderr: "null",
      }).output();
      return /"(hune|zen|firefox|floorp|librewolf)\.exe"/i.test(
        new TextDecoder().decode(out.stdout),
      );
    }
    const out = await new Deno.Command("ps", {
      args: ["-A", "-o", "comm="],
      stdout: "piped",
      stderr: "null",
    }).output();
    return /^(hune-bin|zen|firefox|floorp|librewolf)$/m.test(
      new TextDecoder().decode(out.stdout),
    );
  } catch {
    return false;
  }
}

export interface GuardResult {
  mode: "full" | "ini-only";
  /** Said in the report when the comparison is reduced. */
  note: string;
  watched: number;
  changed: string[];
}

export interface GuardOptions {
  folders?: RealFolders;
  running?: () => Promise<boolean>;
}

/**
 * Fingerprints the real browser folders now; `finish()` deletes the
 * sandboxes and says what changed since.
 */
export async function startGuard(
  options: GuardOptions = {},
): Promise<{ finish: () => Promise<GuardResult> }> {
  const folders = options.folders ?? realFolders();
  const running = await (options.running ?? browserRunning)();
  const watched = running ? folders.files : [...folders.files, ...folders.dirs];
  const before = fingerprint(watched);
  return {
    finish() {
      cleanupSandboxes();
      const changed = changedPaths(before, fingerprint(watched));
      return Promise.resolve({
        mode: running ? "ini-only" : "full",
        note: running
          ? "a real browser is running: only profile lists and Local State were compared"
          : "",
        watched: watched.length,
        changed,
      });
    },
  };
}

/** For scripts: prints the guard's verdict, returns 1 if a real folder changed. */
export async function endGuard(
  guard: { finish: () => Promise<GuardResult> },
): Promise<number> {
  const r = await guard.finish();
  if (r.note) console.log(`[guard] ${r.note}`);
  if (r.changed.length) {
    console.error(
      `[guard] the run touched real browser folders:\n${r.changed.join("\n")}`,
    );
    return 1;
  }
  console.log(`[guard] ${r.watched} real browser paths unchanged`);
  return 0;
}

export class RealFoldersTouched extends Error {
  constructor(public readonly result: GuardResult) {
    super(
      `the run touched real browser folders:\n${result.changed.join("\n")}`,
    );
  }
}

/** Runs `fn`, then fails if it touched a real browser folder. */
export async function guardRealFolders<T>(
  fn: () => Promise<T>,
  options: GuardOptions = {},
): Promise<T> {
  const guard = await startGuard(options);
  let value: T;
  try {
    value = await fn();
  } catch (e) {
    await guard.finish();
    throw e;
  }
  const result = await guard.finish();
  if (result.changed.length) throw new RealFoldersTouched(result);
  return value;
}
