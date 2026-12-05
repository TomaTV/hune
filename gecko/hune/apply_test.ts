// SPDX-License-Identifier: MPL-2.0
//
// The pref files of the redesign (design/refonte/PLAN.md, T0): apply.ts
// appends hune/prefs/*.js to the runtime's defaults in one fixed order.
//
//   deno test -A hune/apply_test.ts

import * as path from "@std/path";
import { assert, assertEquals } from "@std/assert";
import { applyPrefs, huneprefs, PREF_FILES } from "./apply.ts";

const HUNE_DIR = path.dirname(path.fromFileUrl(import.meta.url));

Deno.test("CA-01 : the pref files are appended in a fixed order", () => {
  assertEquals(PREF_FILES, [
    "hune.js",
    "topbar.js",
    "sidebar.js",
    "pages.js",
    "firstrun.js",
    "space-theme.js",
  ]);
  const onDisk = [...Deno.readDirSync(path.join(HUNE_DIR, "prefs"))]
    .filter((e) => e.isFile && e.name.endsWith(".js"))
    .map((e) => e.name).sort();
  assertEquals(onDisk, [...PREF_FILES].sort(), "every file is listed");

  const text = huneprefs();
  const at = PREF_FILES.map((f) => text.indexOf(`// --- prefs/${f} ---`));
  assert(at.every((i) => i >= 0), "each file is marked");
  assertEquals([...at].sort((a, b) => a - b), at, "in PREF_FILES order");
});

Deno.test("CA-01 : a later pref file wins, and applying twice changes nothing", () => {
  const tmp = Deno.makeTempDirSync({ prefix: "hune-apply-test-" });
  try {
    const prefs = path.join(tmp, "prefs");
    Deno.mkdirSync(prefs);
    for (const f of PREF_FILES) {
      Deno.writeTextFileSync(
        path.join(prefs, f),
        `// ${f}\r\npref("hune.test.from", "${f}");\r\n`,
      );
    }
    const text = huneprefs(prefs);
    const values = [...text.matchAll(/pref\("hune\.test\.from", "([^"]+)"\)/g)]
      .map((m) => m[1]);
    assertEquals(values, PREF_FILES, "one block per file, in order");
    assert(!text.includes("\r"), "line ends normalised");

    const defaults = path.join(tmp, "bin", "browser/defaults/preferences");
    Deno.mkdirSync(defaults, { recursive: true });
    const huneJs = path.join(defaults, "hune.js");
    Deno.writeTextFileSync(
      huneJs,
      'pref("firefox.own", 1);\n\n' +
        "// --- Hune prefs begin (hune/prefs/hune.js) ---\n" +
        'pref("left.from.an.old.build", 1);\n' +
        "// --- Hune prefs end ---\n",
    );
    const apply = () => {
      applyPrefs(path.join(tmp, "bin"), {
        target: "linux",
        rebrandLauncher: false,
        prefsDir: prefs,
        log: () => {},
      });
      return Deno.readTextFileSync(huneJs);
    };
    const once = apply();
    assert(!once.includes("left.from.an.old.build"), "old block replaced");
    assert(once.startsWith('pref("firefox.own", 1);'), "runtime's own kept");
    const last = [...once.matchAll(/pref\("hune\.test\.from", "([^"]+)"\)/g)]
      .map((m) => m[1]).at(-1);
    assertEquals(last, "space-theme.js", "the last file is read last");
    assertEquals(apply(), once, "idempotent");
  } finally {
    Deno.removeSync(tmp, { recursive: true });
  }
});
