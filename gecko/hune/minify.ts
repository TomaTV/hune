// SPDX-License-Identifier: MPL-2.0
//
// Stores the runtime's JavaScript without comments and indentation
// (docs/light.md, "Package size", 2026-12-04). Nothing is renamed or
// rewritten: esbuild parses each file and prints the same code with
// `minifyWhitespace` only (no syntax or name minification), so the code
// that runs is the same; only error positions in Firefox's own files
// change (line 1, a column). Comments marked as legal (`@license`, `/*!`)
// are kept. Firefox's `.mjs` and `.js` go from about 69 to 39 MB unpacked
// and the installer about 4.4 MB smaller (xz measure, JOURNAL.md).
//
// Left as they are: preference files (`defaults/`, `greprefs.js`, they are
// not JavaScript), Hune's and Floorp's own folders (`hune/`, `noraneko/`:
// small, and `noraneko/` has source maps), `distribution/`, and the files
// hune/apply.ts edits by text (RUNTIME_FIXES), so it can apply again.
//
//   deno run -A hune/minify.ts <unpacked folder>      (package.ts runs it;
//                                                     --no-minify skips it)

import * as path from "@std/path";
import * as esbuild from "esbuild";
import { RUNTIME_FIXES } from "./apply.ts";

const SKIP_DIRS = ["noraneko/", "hune/", "distribution/"];

/** Whether a package file (path with '/') is stored minified. */
export function shouldMinify(rel: string): boolean {
  if (!/\.(m?js)$/.test(rel)) return false;
  if (SKIP_DIRS.some((d) => rel.startsWith(d))) return false;
  if (rel.split("/").includes("defaults")) return false;
  if (rel === "greprefs.js") return false;
  const fixed = RUNTIME_FIXES.map((f) => f.file.replaceAll("\\", "/"));
  return !fixed.includes(rel);
}

/** The same code without comments and whitespace; null if it cannot parse. */
export async function minifyCode(code: string): Promise<string | null> {
  try {
    const out = await esbuild.transform(code, {
      loader: "js",
      minifyWhitespace: true,
      legalComments: "inline",
      charset: "utf8",
      target: "esnext",
      logLevel: "silent",
    });
    return out.code;
  } catch {
    return null;
  }
}

function walk(root: string, rel = "", out: string[] = []): string[] {
  for (const e of Deno.readDirSync(rel ? path.join(root, rel) : root)) {
    const child = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory) walk(root, child, out);
    else if (e.isFile) out.push(child);
  }
  return out;
}

export async function minifyScripts(
  binDir: string,
  log: (m: string) => void = console.log,
): Promise<{ files: number; before: number; after: number; kept: string[] }> {
  const files = walk(binDir).filter(shouldMinify).sort();
  let before = 0;
  let after = 0;
  const kept: string[] = [];
  const queue = [...files];
  const worker = async () => {
    for (let rel = queue.shift(); rel; rel = queue.shift()) {
      const file = path.join(binDir, rel);
      const code = await Deno.readTextFile(file);
      before += new TextEncoder().encode(code).length;
      const min = await minifyCode(code);
      if (min === null || min.length >= code.length) {
        kept.push(rel);
        after += new TextEncoder().encode(code).length;
        continue;
      }
      await Deno.writeTextFile(file, min);
      after += new TextEncoder().encode(min).length;
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  await esbuild.stop();
  log(
    `[hune] scripts: ${files.length} Firefox .js/.mjs stored without comments ` +
      `and indentation, ${(before / 1e6).toFixed(1)} → ${
        (after / 1e6).toFixed(1)
      } MB; ${kept.length} kept as they were`,
  );
  return { files: files.length, before, after, kept };
}

if (import.meta.main) {
  const dir = Deno.args[0];
  if (!dir) {
    console.error("usage: deno run -A hune/minify.ts <unpacked folder>");
    Deno.exit(2);
  }
  await minifyScripts(path.resolve(dir));
}
