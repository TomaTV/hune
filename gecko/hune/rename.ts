// SPDX-License-Identifier: MPL-2.0
//
// What a curious user can read in Hune (about:config, the browser console,
// the profile folder) must not say "Floorp". hune/rename.json is the table;
// this script applies it to the sources and checks that it still holds after
// a Floorp merge (docs/rename.md, docs/upstream.md).
//
//   deno run -A hune/rename.ts --apply   rewrite the sources (idempotent)
//   deno run -A hune/rename.ts --check   exit 1 if a Floorp name is back
//
// --check fails on:
//   - a renamed pref (rename.json "prefs") that is back under its old name;
//   - a `floorp.*` name that the table neither renames nor keeps on purpose
//     ("kept", with its reason): a new Floorp pref after a merge;
//   - a console message prefixed with Floorp's or Noraneko's name.
//
// Licence notices and credits are never touched: the scope below leaves out
// LICENSE files and `THIRD-PARTY-NOTICES.md`, and only strings that match the
// table are rewritten.

import * as path from "@std/path";
import { walkSync } from "@std/fs";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);

export interface Table {
  prefs: Record<string, string>;
  prefixes: Record<string, string>;
  substrings: Record<string, string>;
  kept: Array<{ pattern: string; reason: string }>;
  logPrefixes: Record<string, string>;
  /** Built names (`"floorp.x." + id`) that are not prefs, with the reason. */
  builtOk?: Array<{ pattern: string; reason: string }>;
}

export function loadTable(
  file = path.join(ROOT, "hune", "rename.json"),
): Table {
  return JSON.parse(Deno.readTextFileSync(file));
}

// A `floorp.`, `noraneko.` or `nora.` name: not the tail of a longer dotted name (blog.floorp.app,
// one.ablaze.floorp.pwa.x), except behind services.sync.prefs.sync. which
// names the synced pref itself.
const NAME_RE =
  /(?:(?<![\w.-])|(?<=services\.sync\.prefs\.sync\.))(?:floorp|noraneko|nora)\.[A-Za-z_][\w.-]*/g;

// The same names written inside a regular expression: floorp\.os\.enabled.
// Only the names the table renames are looked at.
const ESCAPED_RE =
  /(?<![\w.\\-])(?:floorp|noraneko|nora)(?:\\\.[A-Za-z0-9_-]+)+/g;

// A name that is built, not written out: "floorp.x." + id, `floorp.x.${id}`.
// The table cannot tell which prefs such a name makes, so each one is looked
// at by hand and listed in `builtOk` when it is not a pref.
const BUILT_RE = /(["'`])((?:floorp|noraneko|nora)\.[\w.-]*)(?:\s*\+|\$\{)/g;

const unescape = (token: string) => token.replaceAll("\\.", ".");
const escape = (name: string) => name.replaceAll(".", "\\.");

/** The name a match stands for, without the sentence punctuation after it. */
function trimName(token: string): string {
  return token.replace(/[.-]+$/, "");
}

/** The new name for an old one, or null when the table does not rename it. */
export function renamed(name: string, table: Table): string | null {
  const exact = table.prefs[name];
  if (exact !== undefined) return exact;
  for (const [from, to] of Object.entries(table.prefixes)) {
    if (name === from || name.startsWith(from + ".")) {
      return to + name.slice(from.length);
    }
  }
  return null;
}

/** Rewrite every renamed name in a text; unknown names are left alone. */
export function rewrite(text: string, table: Table): string {
  let out = text.replace(NAME_RE, (token) => {
    const name = trimName(token);
    const to = renamed(name, table);
    return to === null ? token : to + token.slice(name.length);
  });
  out = out.replace(ESCAPED_RE, (token) => {
    const to = renamed(unescape(token), table);
    return to === null ? token : escape(to);
  });
  for (const [from, to] of Object.entries(table.substrings)) {
    out = out.replaceAll(from, to);
  }
  for (const [from, to] of Object.entries(table.logPrefixes)) {
    out = out.replace(literalRe(from), (_, quote) => quote + to);
  }
  return out;
}

export interface Problem {
  line: number;
  message: string;
}

/** A string literal that starts with a log prefix of the table. */
function literalRe(prefix: string): RegExp {
  const escaped = prefix.replace(/[[\]().*+?^$|\\]/g, "\\$&");
  return new RegExp("([\"'`])" + escaped, "g");
}

/** What is wrong in one file's text, given the table. */
export function problems(text: string, table: Table): Problem[] {
  const found: Problem[] = [];
  const kept = table.kept.map((k) => new RegExp(k.pattern));
  const lineOf = (index: number) => text.slice(0, index).split("\n").length;
  for (const m of text.matchAll(NAME_RE)) {
    const name = trimName(m[0]);
    const to = renamed(name, table);
    if (to !== null) {
      found.push({
        line: lineOf(m.index),
        message: `${name} is back, it is ${to} (run hune/rename.ts --apply)`,
      });
    } else if (!kept.some((re) => re.test(name))) {
      found.push({
        line: lineOf(m.index),
        message: `${name} is neither renamed nor kept: add it to ` +
          `"prefs" or "kept" in hune/rename.json`,
      });
    }
  }
  const builtOk = (table.builtOk ?? []).map((k) => new RegExp(k.pattern));
  for (const m of text.matchAll(BUILT_RE)) {
    const name = trimName(m[2]);
    if (!builtOk.some((re) => re.test(name))) {
      found.push({
        line: lineOf(m.index),
        message: `${name} is built from a variable: write each pref out, ` +
          `or list it in "builtOk" in hune/rename.json if it is not a pref`,
      });
    }
  }
  for (const m of text.matchAll(ESCAPED_RE)) {
    const to = renamed(unescape(m[0]), table);
    if (to !== null) {
      found.push({
        line: lineOf(m.index),
        message: `${unescape(m[0])} is back, it is ${to} ` +
          `(run hune/rename.ts --apply)`,
      });
    }
  }
  for (const from of Object.keys(table.substrings)) {
    let at = text.indexOf(from);
    while (at !== -1) {
      found.push({ line: lineOf(at), message: `${from} is back` });
      at = text.indexOf(from, at + 1);
    }
  }
  for (const prefix of Object.keys(table.logPrefixes)) {
    for (const m of text.matchAll(literalRe(prefix))) {
      found.push({
        line: lineOf(m.index),
        message: `a message starts with ${prefix}, it is ` +
          `${table.logPrefixes[prefix]} (run hune/rename.ts --apply)`,
      });
    }
  }
  return found;
}

const SKIP_DIRS = [
  "node_modules",
  "_dist",
  ".git",
  "docs/qa",
  "tools/qa3",
  "tools/patches",
];
const CODE_DIRS = [
  "browser-features",
  "bridge",
  "libs",
  "static",
  "hune",
  "tools",
  ".agents",
];
const DOC_DIRS = ["docs"];
const EXT =
  /\.(ts|tsx|mts|mjs|js|json|ini|py|sh|ps1|yaml|yml|txt|html|css|md)$/;
/** Files that name Floorp's prefs on purpose. */
const SKIP_FILES = [
  "hune/rename.json",
  "hune/rename.ts",
  "hune/rename_test.ts",
  "hune/chrome/modules/HunePrefMigration.sys.mjs",
  "hune/chrome/modules/HunePrefMigrationCore.mjs",
  "hune/pref_migration_test.ts",
  "docs/rename.md",
  // Lists the old prefixes on purpose: no pref may carry them in a fresh build.
  "hune/qa.ts",
  "hune/qa-onboarding.ts",
  "hune/qa-system.ts",
  // Runs code taken from a runtime patch, which keeps Floorp's names until
  // package.ts renames them in the patched runtime.
  "tools/src/workspace_external_containers_patch.test.ts",
];
const ROOT_DOCS_SKIPPED = ["JOURNAL.md", "PROGRESS.md"];

/**
 * Whether the rename applies to a file of Floorp's tree (path relative to
 * `gecko/`). hune/upstream.ts renames Floorp's old and new releases the same
 * way before comparing them with Hune's files, so a merge only shows what
 * Floorp really changed.
 */
export function inScope(rel: string): boolean {
  const parts = rel.split("/");
  const top = parts[0];
  const inDirs = CODE_DIRS.includes(top) || DOC_DIRS.includes(top);
  const rootDoc = parts.length === 1 && rel.endsWith(".md") &&
    !ROOT_DOCS_SKIPPED.includes(rel);
  return (inDirs || rootDoc) && EXT.test(rel) &&
    !parts.includes("node_modules") && !parts.includes("_dist") &&
    !SKIP_DIRS.some((d) => rel === d || rel.startsWith(d + "/")) &&
    !SKIP_FILES.includes(rel);
}

/** A file's bytes with the table applied, when the rename covers it. */
export function rewriteBytes(
  rel: string,
  bytes: Uint8Array,
  table: Table,
): Uint8Array {
  if (!inScope(rel)) return bytes;
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
  const out = rewrite(text, table);
  return out === text ? bytes : new TextEncoder().encode(out);
}

/** The files the rename touches: code always, documentation on request. */
export function sources(docs: boolean, root = ROOT): string[] {
  const dirs = docs ? [...CODE_DIRS, ...DOC_DIRS] : CODE_DIRS;
  const files: string[] = [];
  const skipped = (rel: string) =>
    SKIP_DIRS.some((d) => rel === d || rel.startsWith(d + "/")) ||
    SKIP_FILES.includes(rel);
  for (const dir of dirs) {
    const from = path.join(root, dir);
    try {
      Deno.statSync(from);
    } catch {
      continue;
    }
    for (
      const entry of walkSync(from, {
        includeDirs: false,
        skip: [/[\\/]node_modules[\\/]/, /[\\/]_dist[\\/]/],
      })
    ) {
      const rel = path.relative(root, entry.path).replaceAll("\\", "/");
      if (!EXT.test(rel) || skipped(rel)) continue;
      files.push(rel);
    }
  }
  if (docs) {
    for (const e of Deno.readDirSync(root)) {
      if (
        e.isFile && e.name.endsWith(".md") &&
        !ROOT_DOCS_SKIPPED.includes(e.name)
      ) {
        files.push(e.name);
      }
    }
  }
  return files.sort();
}

/** The files a git patch changes, as paths inside the tree it applies to. */
export function patchedFiles(patch: string): string[] {
  const files = new Set<string>();
  for (const m of patch.matchAll(/^\+\+\+ b\/(\S+)$/gm)) files.add(m[1]);
  return [...files];
}

/**
 * The runtime's own JavaScript, patched by tools/patches, reads Floorp's
 * prefs: rename them in the files those patches touch, after they apply
 * (the patch files stay as Floorp wrote them, so an upstream update never
 * conflicts with them). Returns the files it rewrote.
 */
export function rewriteRuntime(
  binDir: string,
  patchDir: string,
  table: Table,
): string[] {
  const rewritten: string[] = [];
  const patches = [...Deno.readDirSync(patchDir)]
    .filter((e) => e.isFile && e.name.endsWith(".patch"));
  const done = new Set<string>();
  for (const p of patches) {
    const text = Deno.readTextFileSync(path.join(patchDir, p.name));
    for (const rel of patchedFiles(text)) {
      if (done.has(rel)) continue;
      done.add(rel);
      const file = path.join(binDir, rel);
      let before: string;
      try {
        before = Deno.readTextFileSync(file);
      } catch {
        continue;
      }
      const after = rewrite(before, table);
      if (after !== before) {
        Deno.writeTextFileSync(file, after);
        rewritten.push(rel);
      }
    }
  }
  return rewritten.sort();
}

function apply(table: Table): number {
  let changed = 0;
  for (const rel of sources(true)) {
    const file = path.join(ROOT, rel);
    const text = Deno.readTextFileSync(file);
    const out = rewrite(text, table);
    if (out !== text) {
      Deno.writeTextFileSync(file, out);
      changed++;
      console.log(`rewrote ${rel}`);
    }
  }
  console.log(`${changed} file(s) rewritten`);
  return changed;
}

function check(table: Table): number {
  let count = 0;
  for (const rel of sources(false)) {
    const text = Deno.readTextFileSync(path.join(ROOT, rel));
    for (const p of problems(text, table)) {
      console.error(`${rel}:${p.line}: ${p.message}`);
      count++;
    }
  }
  if (count > 0) {
    console.error(`${count} Floorp name(s) to settle (docs/rename.md)`);
  } else console.log("rename: no Floorp name is left");
  return count;
}

if (import.meta.main) {
  const table = loadTable();
  if (Deno.args.includes("--apply")) apply(table);
  else if (Deno.args.includes("--check")) Deno.exit(check(table) ? 1 : 0);
  else {
    console.error("usage: deno run -A hune/rename.ts --apply | --check");
    Deno.exit(2);
  }
}
