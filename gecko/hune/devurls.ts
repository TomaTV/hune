// SPDX-License-Identifier: MPL-2.0
//
// Finds dev-server addresses in a Hune folder, inside every .ja, .jar, .xpi
// and .zip too: written out (localhost:51xx, 127.0.0.1:51xx; Floorp's dev
// ports are 5173 to 5192) or built at run time (`localhost:${port}`, the
// `httpOrigin(` and `launchDevPort` helpers of Floorp's dev-port table). A
// release must never reach for a dev server: on 2026-12-06 the new tab
// opened http://localhost:5186/ (issue 57, finding 1).
//
//   deno run -A hune/devurls.ts <unpacked Hune folder>

import * as path from "@std/path";
import { unzipSync } from "fflate";

export const DEV_URL = new RegExp(
  [
    String.raw`(?:localhost|127\.0\.0\.1):51\d\d\b`,
    String.raw`(?:localhost|127\.0\.0\.1):\$\{`,
    String.raw`\bhttpOrigin\(`,
    String.raw`\blaunchDevPort`,
  ].join("|"),
);

const ARCHIVES = /\.(?:ja|jar|xpi|zip)$/i;
const TEXT =
  /\.(?:m?js|json|html?|xhtml|css|manifest|ftl|properties|xml|svg|txt|ini|cfg|inc)$/i;
/**
 * Floorp's own unit tests ship in noraneko/ (`*.test.mjs`) and name its dev
 * ports; nothing loads them in a running browser.
 */
const NEVER_LOADED = /\.test\.m?js$/i;
const MAX_NESTING = 3;

const latin1 = new TextDecoder("latin1");

function scanBytes(
  where: string,
  bytes: Uint8Array,
  depth: number,
  found: string[],
): void {
  if (ARCHIVES.test(where)) {
    if (depth > MAX_NESTING) return;
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(bytes);
    } catch {
      return;
    }
    for (const [name, data] of Object.entries(entries)) {
      if (name.endsWith("/")) continue;
      scanBytes(`${where}!/${name}`, data, depth + 1, found);
    }
    return;
  }
  if (!TEXT.test(where) || NEVER_LOADED.test(where)) return;
  const hit = DEV_URL.exec(latin1.decode(bytes));
  if (hit) found.push(`${where}: ${hit[0]}`);
}

/** Files of `dir` (and archives inside them) that name a dev-server port. */
export function findDevUrls(dir: string): string[] {
  const found: string[] = [];
  const walk = (rel: string) => {
    for (const e of Deno.readDirSync(path.join(dir, rel))) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory) {
        walk(child);
      } else if (e.isFile && (ARCHIVES.test(e.name) || TEXT.test(e.name))) {
        scanBytes(child, Deno.readFileSync(path.join(dir, child)), 0, found);
      }
    }
  };
  walk("");
  return found.sort();
}

if (import.meta.main) {
  const dir = Deno.args[0];
  if (!dir) {
    console.error("usage: deno run -A hune/devurls.ts <unpacked Hune folder>");
    Deno.exit(2);
  }
  const found = findDevUrls(path.resolve(dir));
  if (found.length) {
    console.error(`dev-server addresses in the package:\n${found.join("\n")}`);
    Deno.exit(1);
  }
  console.log("no dev-server address in the package");
}
