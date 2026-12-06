// SPDX-License-Identifier: MPL-2.0
//
// Upstream tracking for Hune on Gecko (G14, docs/upstream.md).
//
// Hune is Floorp's tree (pinned in hune/upstream.json) plus Hune's own files
// and a few edits to Floorp's files (hune/TOUCHED.md). The Firefox runtime
// comes from Floorp's floorp-runtime.lock.json, so moving to a new Floorp
// release also moves the runtime.
//
//   deno run -A hune/upstream.ts status
//       Pinned Floorp, runtime and Firefox versions against the latest
//       ones. Exit 10 when Firefox has shipped a release newer than the
//       runtime (security fixes ship as Firefox releases), 0 otherwise.
//       --json prints the same as JSON (UpstreamStatus), for the scheduled
//       watch (.github/workflows/upstream-watch.yml).
//
//   deno run -A hune/upstream.ts update <floorp tag or branch> [--write]
//       Three-way update from the pinned Floorp to <ref>: files Hune never
//       touched take the new version, files only Hune changed stay, files
//       both changed are merged with `git merge-file`. Without --write it is
//       a dry run that only reports. With --write it writes the merge,
//       leaves conflict markers where needed and updates upstream.json.
//
// Only `git` is needed (no GitHub API): ls-remote and shallow clones.

import * as path from "@std/path";
import { existsSync } from "@std/fs";
import { loadTable, rewriteBytes, type Table } from "./rename.ts";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const WORK = path.join(ROOT, "_dist", "upstream");
const PIN_FILE = path.join(ROOT, "hune", "upstream.json");
const FIREFOX_GIT = "https://github.com/mozilla-firefox/firefox";
const RUNTIME_GIT = "https://github.com/Floorp-Projects/Floorp-Runtime";

interface Pin {
  floorp: {
    repository: string;
    ref: string;
    commit: string;
    imported: string;
  };
}

function git(args: string[], cwd = ROOT): string {
  const out = new Deno.Command("git", {
    args,
    cwd,
    stdout: "piped",
    stderr: "piped",
    env: { GIT_TERMINAL_PROMPT: "0" },
  }).outputSync();
  if (!out.success) {
    throw new Error(
      `git ${args.join(" ")}: ${new TextDecoder().decode(out.stderr)}`,
    );
  }
  return new TextDecoder().decode(out.stdout);
}

function lsRemote(url: string, ...patterns: string[]): Map<string, string> {
  const refs = new Map<string, string>();
  for (const line of git(["ls-remote", url, ...patterns]).split("\n")) {
    const [sha, ref] = line.split("\t");
    if (sha && ref) refs.set(ref.replace(/\^\{\}$/, ""), sha);
  }
  return refs;
}

/** Compares dotted versions with numeric parts ("161.0.1" > "161.0"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** FIREFOX_161_0_1_RELEASE → "161.0.1"; betas and ESR → null. */
export function firefoxReleaseVersion(tag: string): string | null {
  const m = /^refs\/tags\/FIREFOX_(\d+(?:_\d+)*)_RELEASE$/.exec(tag);
  return m ? m[1].replaceAll("_", ".") : null;
}

function latest(values: string[]): string | undefined {
  return [...values].sort(compareVersions).at(-1);
}

function readPin(): Pin {
  return JSON.parse(Deno.readTextFileSync(PIN_FILE)) as Pin;
}

interface LockSummary {
  ref: string;
  version: string;
}

function lockSummary(file: string): LockSummary {
  const lock = JSON.parse(Deno.readTextFileSync(file));
  const win = lock.artifacts.find((
    a: { platform: string; architecture: string },
  ) => a.platform === "windows" && a.architecture === "x86_64");
  return { ref: lock.source.ref, version: win?.version ?? "?" };
}

/** What `status --json` prints (the upstream watch workflow reads it). */
export interface UpstreamStatus {
  floorp: { pinned: string; latest: string; behind: boolean };
  runtime: { locked: string; firefox: string; newest: string };
  firefox: { latest: string; behind: boolean };
}

function status(json: boolean): number {
  const pin = readPin();
  const lock = lockSummary(path.join(ROOT, "floorp-runtime.lock.json"));

  const floorpTags = [
    ...lsRemote(pin.floorp.repository, "refs/tags/v*")
      .keys(),
  ]
    .map((r) => r.replace("refs/tags/v", ""))
    .filter((v) => /^\d+(\.\d+)*$/.test(v));
  const floorpLatest = latest(floorpTags) ?? "?";

  const dailies = [...lsRemote(RUNTIME_GIT, "refs/tags/daily-*").keys()]
    .map((r) => Number(r.replace("refs/tags/daily-", "")))
    .filter(Number.isFinite);
  const runtimeLatest = `daily-${Math.max(...dailies)}`;

  const firefox = [
    ...lsRemote(FIREFOX_GIT, "refs/tags/FIREFOX_*_RELEASE")
      .keys(),
  ]
    .map(firefoxReleaseVersion)
    .filter((v): v is string => v !== null);
  const firefoxLatest = latest(firefox) ?? "?";

  const floorpBehind = compareVersions(
    floorpLatest,
    pin.floorp.ref.replace(/^v/, ""),
  ) > 0;
  const firefoxBehind = compareVersions(firefoxLatest, lock.version) > 0;

  if (json) {
    const result: UpstreamStatus = {
      floorp: {
        pinned: pin.floorp.ref,
        latest: `v${floorpLatest}`,
        behind: floorpBehind,
      },
      runtime: {
        locked: lock.ref,
        firefox: lock.version,
        newest: runtimeLatest,
      },
      firefox: { latest: firefoxLatest, behind: firefoxBehind },
    };
    console.log(JSON.stringify(result, null, 2));
    return firefoxBehind ? 10 : 0;
  }
  console.log(
    `Floorp   pinned ${pin.floorp.ref}, latest v${floorpLatest}${
      floorpBehind ? "  -> update available" : ""
    }`,
  );
  console.log(
    `Runtime  locked ${lock.ref} (Firefox ${lock.version}), newest ${runtimeLatest}${
      runtimeLatest !== lock.ref ? " (Floorp has not locked it yet)" : ""
    }`,
  );
  console.log(
    `Firefox  latest release ${firefoxLatest}${
      firefoxBehind
        ? "  -> SECURITY: the runtime is behind Firefox (docs/upstream.md)"
        : ", runtime up to date"
    }`,
  );
  return firefoxBehind ? 10 : 0;
}

/** Every tracked file of a shallow clone of the repository at `ref`. */
function cloneAt(repository: string, ref: string): string {
  const dir = path.join(WORK, ref.replaceAll("/", "_"));
  if (!existsSync(path.join(dir, ".git"))) {
    Deno.mkdirSync(WORK, { recursive: true });
    if (existsSync(dir)) Deno.removeSync(dir, { recursive: true });
    git(["clone", "--quiet", "--depth", "1", "--branch", ref, repository, dir]);
  }
  return dir;
}

function trackedFiles(dir: string): Set<string> {
  return new Set(git(["ls-files", "-z"], dir).split("\0").filter(Boolean));
}

/** Paths Hune's own git ignores (Floorp's QA logs, editor settings). */
async function ignoredByHune(paths: string[]): Promise<Set<string>> {
  const child = new Deno.Command("git", {
    args: ["check-ignore", "--stdin", "-z"],
    cwd: ROOT,
    stdin: "piped",
    stdout: "piped",
    stderr: "null",
  }).spawn();
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(paths.join("\0") + "\0"));
  await writer.close();
  const out = await child.output();
  return new Set(
    new TextDecoder().decode(out.stdout).split("\0").filter(Boolean),
  );
}

function read(file: string): Uint8Array | null {
  try {
    return Deno.readFileSync(file);
  } catch {
    return null;
  }
}

function renamedRead(
  file: string,
  rel: string,
  table: Table,
): Uint8Array | null {
  const bytes = read(file);
  return bytes === null ? null : rewriteBytes(rel, bytes, table);
}

function same(a: Uint8Array | null, b: Uint8Array | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function isText(data: Uint8Array): boolean {
  return !data.subarray(0, 8000).includes(0);
}

export type Action =
  | "unchanged" // upstream did not change it
  | "take" // Hune never touched it: take upstream's version
  | "delete" // Hune never touched it, upstream removed it
  | "keep" // Hune's version already equals upstream's new one
  | "merged" // both changed, merged cleanly
  | "conflict"; // both changed, needs a person

export function classify(
  base: Uint8Array | null,
  ours: Uint8Array | null,
  theirs: Uint8Array | null,
): Exclude<Action, "merged"> | "merge" {
  if (same(base, theirs)) return "unchanged";
  if (same(ours, theirs)) return "keep";
  if (same(ours, base)) return theirs === null ? "delete" : "take";
  if (
    base && ours && theirs && isText(base) && isText(ours) && isText(theirs)
  ) {
    return "merge";
  }
  return "conflict";
}

function mergeFile(
  base: Uint8Array,
  ours: Uint8Array,
  theirs: Uint8Array,
): { text: Uint8Array; conflicts: number } {
  const tmp = Deno.makeTempDirSync({ prefix: "hune-merge-" });
  const [b, o, t] = ["base", "ours", "theirs"].map((n) => path.join(tmp, n));
  Deno.writeFileSync(b, base);
  Deno.writeFileSync(o, ours);
  Deno.writeFileSync(t, theirs);
  const out = new Deno.Command("git", {
    args: [
      "merge-file",
      "-p",
      "-L",
      "hune",
      "-L",
      "base",
      "-L",
      "upstream",
      o,
      b,
      t,
    ],
    stdout: "piped",
    stderr: "piped",
  }).outputSync();
  Deno.removeSync(tmp, { recursive: true });
  return { text: out.stdout, conflicts: out.code < 0 ? 1 : out.code };
}

async function update(ref: string, write: boolean): Promise<number> {
  const pin = readPin();
  console.log(`Floorp ${pin.floorp.ref} -> ${ref}${write ? "" : " (dry run)"}`);
  const baseDir = cloneAt(pin.floorp.repository, pin.floorp.ref);
  const theirsDir = cloneAt(pin.floorp.repository, ref);
  const commit = git(["rev-parse", "HEAD"], theirsDir).trim();
  const paths = [
    ...new Set([
      ...trackedFiles(baseDir),
      ...trackedFiles(theirsDir),
    ]),
  ].sort();
  const ignored = await ignoredByHune(paths);
  const table = loadTable();

  const counts: Record<Action, number> = {
    unchanged: 0,
    take: 0,
    delete: 0,
    keep: 0,
    merged: 0,
    conflict: 0,
  };
  const merged: string[] = [];
  const conflicts: string[] = [];
  let huneEdits = 0;
  for (const p of paths) {
    if (ignored.has(p)) continue;
    // Floorp's names are renamed as Hune renamed them (rename.ts), or every
    // renamed line would conflict.
    const base = renamedRead(path.join(baseDir, p), p, table);
    const theirs = renamedRead(path.join(theirsDir, p), p, table);
    const oursPath = path.join(ROOT, p);
    const ours = read(oursPath);
    if (!same(ours, base)) huneEdits++;
    let action: Action | "merge" = classify(base, ours, theirs);
    if (action === "merge") {
      const m = mergeFile(base!, ours!, theirs!);
      action = m.conflicts ? "conflict" : "merged";
      if (write) Deno.writeFileSync(oursPath, m.text);
    } else if (write && action === "take") {
      Deno.mkdirSync(path.dirname(oursPath), { recursive: true });
      Deno.writeFileSync(oursPath, theirs!);
    } else if (write && action === "delete") {
      Deno.removeSync(oursPath);
    }
    counts[action as Action]++;
    if (action === "merged") merged.push(p);
    if (action === "conflict") conflicts.push(p);
  }

  console.log(
    `${paths.length} upstream path(s), ${ignored.size} ignored by Hune's ` +
      `git, ${huneEdits} edited by Hune`,
  );
  console.log(
    Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", "),
  );
  if (merged.length) {
    console.log(`merged (Hune's edits kept):\n  ${merged.join("\n  ")}`);
  }
  if (conflicts.length) {
    console.log(
      `conflicts (resolve by hand${write ? ", markers written" : ""}):\n  ${
        conflicts.join("\n  ")
      }`,
    );
  }
  const lock = path.join(theirsDir, "floorp-runtime.lock.json");
  if (existsSync(lock)) {
    const before = lockSummary(path.join(baseDir, "floorp-runtime.lock.json"));
    const after = lockSummary(lock);
    console.log(
      `runtime: ${before.ref} (Firefox ${before.version}) -> ${after.ref} (Firefox ${after.version})`,
    );
  }
  if (write) {
    pin.floorp.ref = ref;
    pin.floorp.commit = commit;
    pin.floorp.imported = new Date().toISOString().slice(0, 10);
    Deno.writeTextFileSync(PIN_FILE, JSON.stringify(pin, null, 2) + "\n");
    console.log(
      "next: resolve conflicts, then deno install, hune/check.ts, " +
        "hune/package.ts, hune/session-smoke.ts, hune/prefcheck.ts (docs/upstream.md)",
    );
  }
  return conflicts.length && write ? 1 : 0;
}

if (import.meta.main) {
  const [cmd, ref] = Deno.args;
  if (cmd === "status") Deno.exit(status(Deno.args.includes("--json")));
  if (cmd === "update" && ref) {
    Deno.exit(await update(ref, Deno.args.includes("--write")));
  }
  console.error(
    "usage: upstream.ts status [--json] | update <floorp tag or branch> [--write]",
  );
  Deno.exit(2);
}
