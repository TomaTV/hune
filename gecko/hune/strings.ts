// SPDX-License-Identifier: MPL-2.0
//
// Renames Floorp to Hune in the user-visible strings of Floorp's locale
// files (every language), keeping the strings that talk about Floorp as a
// third party (credits, trademark, repository, Floorp's blog).
//
//   deno run -A hune/strings.ts          rewrite the files in place
//   deno run -A hune/strings.ts --check  exit 1 if a visible "Floorp" is left
//
// Run it again after every upstream update (docs/upstream.md): it is
// idempotent and is the only way these locale files are edited.

import * as path from "@std/path";
import { walkSync } from "@std/fs";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);

/** Values left as they are: they name Floorp on purpose. */
const KEEP = [
  /Floorp-Projects/,
  /Noraneko/,
  /independent project/i,
  /\bblog\b/i,
  /support Floorp/i,
  /Firefox\/Floorp/,
];

const CREDITS: Record<string, string> = {
  en: "Hune is built on Floorp (Ablaze) and Mozilla Firefox.",
  fr: "Hune est construit sur Floorp (Ablaze) et Mozilla Firefox.",
};
let credit = CREDITS.en;

function rename(value: string): string {
  return value
    .replaceAll("Floorp Hub", "Hune Hub")
    .replaceAll("Floorp Start", "Hune Start")
    .replaceAll("Floorp OS", "Hune OS")
    .replaceAll("Floorp", "Hune");
}

function visit(
  node: unknown,
  key: string,
  stats: { changed: number; kept: string[] },
): unknown {
  if (typeof node === "string") {
    if (!node.includes("Floorp")) return node;
    if (Object.values(CREDITS).includes(node)) {
      return node === credit ? node : (stats.changed++, credit);
    }
    if (key === "trademark") {
      stats.changed++;
      return credit;
    }
    if (KEEP.some((re) => re.test(node))) {
      stats.kept.push(node);
      return node;
    }
    stats.changed++;
    return rename(node);
  }
  if (Array.isArray(node)) return node.map((v) => visit(v, key, stats));
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) out[k] = visit(v, k, stats);
    return out;
  }
  return node;
}

function localeFiles(): string[] {
  const files: string[] = [];
  for (const e of walkSync(path.join(ROOT, "i18n"), { exts: [".json"] })) {
    if (/[\\/][a-z]{2}-[A-Z]{2}[^\\/]*[\\/]/.test(e.path)) files.push(e.path);
  }
  for (
    const e of walkSync(path.join(ROOT, "browser-features"), {
      exts: [".json"],
      skip: [/node_modules/, /_dist/],
    })
  ) {
    if (/[\\/]i18n[\\/]locales[\\/]/.test(e.path)) files.push(e.path);
  }
  return files.sort();
}

/** Product name defaults and page titles outside the locale files. */
function sourceFixes(): Array<[string, RegExp, string]> {
  const fixes: Array<[string, RegExp, string]> = [];
  for (
    const e of walkSync(path.join(ROOT, "browser-features"), {
      exts: [".ts", ".html"],
      skip: [/node_modules/, /_dist/],
    })
  ) {
    if (e.path.endsWith(`${path.SEPARATOR}i18n.ts`)) {
      fixes.push([e.path, /productName: "Floorp"/g, 'productName: "Hune"']);
    }
    if (
      e.path.endsWith(".html") && /pages-[^\\/]+[\\/]index\.html$/.test(e.path)
    ) {
      fixes.push([
        e.path,
        /(<title>[^<]*?)Floorp([^<]*<\/title>)/g,
        "$1Hune$2",
      ]);
    }
  }
  return fixes;
}

const check = Deno.args.includes("--check");
let total = 0;
let pending = 0;
for (const file of localeFiles()) {
  const text = Deno.readTextFileSync(file);
  if (!text.includes("Floorp")) continue;
  credit = /fr-FR/.test(file) ? CREDITS.fr : CREDITS.en;
  const stats = { changed: 0, kept: [] as string[] };
  const out = visit(JSON.parse(text), "", stats);
  if (stats.changed === 0) continue;
  const rel = path.relative(ROOT, file);
  if (check) {
    pending += stats.changed;
    console.log(`${stats.changed}\t${rel}`);
    continue;
  }
  const indent = text.match(/\n( +)"/)?.[1] ?? "  ";
  Deno.writeTextFileSync(
    file,
    JSON.stringify(out, null, indent.length) +
      (text.endsWith("\n") ? "\n" : ""),
  );
  total += stats.changed;
}
for (const [file, re, to] of sourceFixes()) {
  const text = Deno.readTextFileSync(file);
  const out = text.replace(re, to);
  if (out === text) continue;
  const n = (text.match(re) ?? []).length;
  if (check) {
    pending += n;
    console.log(`${n}\t${path.relative(ROOT, file)}`);
  } else {
    Deno.writeTextFileSync(file, out);
    total += n;
  }
}
if (check) {
  console.log(`${pending} visible "Floorp" string(s) left`);
  Deno.exit(pending ? 1 : 0);
}
console.log(`[strings] ${total} string(s) renamed`);
