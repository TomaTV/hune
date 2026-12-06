// SPDX-License-Identifier: MPL-2.0
//
// Regression tests 1 and CA-02, CA-03 of the v0.9 plan: a release has no dev
// address, loose or inside an archive, and the startup script cannot reach
// for one.
//
//   deno test -A hune/devurls_test.ts

import { assertEquals, assertMatch } from "@std/assert";
import * as path from "@std/path";
import { zipSync } from "fflate";
import { DEV_URL, findDevUrls } from "./devurls.ts";

const enc = new TextEncoder();

function folder(files: Record<string, Uint8Array | string>): string {
  const dir = Deno.makeTempDirSync({ prefix: "hune-devurls-" });
  for (const [name, data] of Object.entries(files)) {
    const file = path.join(dir, name);
    Deno.mkdirSync(path.dirname(file), { recursive: true });
    Deno.writeFileSync(
      file,
      typeof data === "string" ? enc.encode(data) : data,
    );
  }
  return dir;
}

Deno.test("a clean folder has no dev address", () => {
  const dir = folder({
    "a.js": "const u = 'https://hune.example/';",
    "omni.ja": zipSync({ "chrome/x.js": enc.encode("fetch('chrome://x')") }),
  });
  try {
    assertEquals(findDevUrls(dir), []);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test("found loose, inside a .ja and inside a .ja in a .xpi", () => {
  const inner = zipSync({
    "modules/NoranekoStartup.sys.mjs": enc.encode(
      'x = "http://localhost:5186/"',
    ),
  });
  const dir = folder({
    "noraneko/a.json": '{"u":"http://127.0.0.1:5183/p"}',
    "browser/omni.ja": inner,
    "extensions/e.xpi": zipSync({ "inner.ja": inner }),
    "ok.js": "localhost:8080 and localhost:5",
    "noraneko/resource/actors/test/A.test.mjs": "localhost:5181",
  });
  try {
    const found = findDevUrls(dir);
    assertEquals(found.length, 3);
    assertMatch(found[0], /^browser\/omni\.ja!\/modules\/.*localhost:5186$/);
    assertMatch(
      found[1],
      /^extensions\/e\.xpi!\/inner\.ja!\/.*localhost:5186$/,
    );
    assertMatch(found[2], /^noraneko\/a\.json: 127\.0\.0\.1:5183$/);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test("the pattern covers the dev ports and nothing else", () => {
  for (const port of [5173, 5186, 5192]) {
    assertEquals(DEV_URL.test(`http://localhost:${port}/`), true);
  }
  assertEquals(DEV_URL.test("localhost:51234"), false);
  assertEquals(DEV_URL.test("localhost:3000"), false);
});

Deno.test("startup has no dev-server fallback (CA-03)", () => {
  const src = Deno.readTextFileSync(
    new URL(
      "../browser-features/modules/modules/NoranekoStartup.sys.mts",
      import.meta.url,
    ),
  );
  assertEquals(/dev-port|launchDevPort|httpOrigin|localhost/.test(src), false);
  assertEquals(
    src.includes('AboutNewTab.newTabURL = "about:newtab"'),
    true,
  );
});
