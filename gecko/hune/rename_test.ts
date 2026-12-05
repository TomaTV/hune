// SPDX-License-Identifier: MPL-2.0
//
// Tests of hune/rename.ts and of the sources it guards.
//
//   deno test -A hune/rename_test.ts

import * as path from "@std/path";
import { assert, assertEquals } from "@std/assert";
import {
  loadTable,
  patchedFiles,
  problems,
  rewrite,
  rewriteRuntime,
  sources,
} from "./rename.ts";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const table = loadTable();

Deno.test("CA-03 : a floorp.* pref added to a copy of a file fails the check", () => {
  const file = "browser-features/chrome/common/command-palette/config.ts";
  const text = Deno.readTextFileSync(path.join(ROOT, file));
  assertEquals(problems(text, table), []);

  const newPref = text + '\nconst NEW_PREF = "floorp.brandNew.enabled";\n';
  const found = problems(newPref, table);
  assertEquals(found.length, 1);
  assert(found[0].message.includes("floorp.brandNew.enabled"));

  const oldPref = text + '\nconst BACK = "floorp.workspaces.enabled";\n';
  const back = problems(oldPref, table);
  assertEquals(back.length, 1);
  assert(back[0].message.includes("hune.workspaces.enabled"));
});

Deno.test("CA-03 : the check fails on a console message with Floorp's name", () => {
  const withPrefix = {
    ...table,
    logPrefixes: { "[Floorp": "[Hune" },
  };
  assertEquals(problems('console.log("[Hune] ok");', withPrefix), []);
  assertEquals(
    problems('console.error("[FloorpSomething] bad", e);', withPrefix).length,
    1,
  );
});

Deno.test("CA-03 : the check fails on a built name", () => {
  const built = [
    'const p = "floorp.newFeature." + id;',
    "const q = `floorp.newFeature.${id}`;",
    'const r = "noraneko.things." + id;',
  ];
  for (const line of built) assert(problems(line, table).length > 0, line);
  assertEquals(
    problems("const t = `floorp.workspaces.tab.target.${id}`;", table),
    [],
  );
});

Deno.test("CA-03 : the sources of the repository pass the check", () => {
  const found: string[] = [];
  for (const rel of sources(false)) {
    const text = Deno.readTextFileSync(path.join(ROOT, rel));
    for (const p of problems(text, table)) {
      found.push(`${rel}:${p.line} ${p.message}`);
    }
  }
  assertEquals(found, []);
});

Deno.test("rewrite renames the pref, its prefixes and synced copy, nothing else", () => {
  assertEquals(
    rewrite('get("floorp.workspaces.enabled"); // blog.floorp.app', table),
    'get("hune.workspaces.enabled"); // blog.floorp.app',
  );
  assertEquals(
    rewrite("services.sync.prefs.sync.floorp.browser.note.memos", table),
    "services.sync.prefs.sync.hune.browser.note.memos",
  );
  assertEquals(
    rewrite('"floorp.releaseNotes." + "floorp.workspaces.initialize"', table),
    '"hune.releaseNotes." + "floorp.workspaces.initialize"',
  );
  assertEquals(
    rewrite('"extensions.floorp.debug"', table),
    '"extensions.hune.debug"',
  );
  const once = rewrite('"floorp.os.enabled"', table);
  assertEquals(rewrite(once, table), once);
});

Deno.test("no table entry renames to a name another entry owns", () => {
  const targets = Object.values(table.prefs);
  assertEquals(new Set(targets).size, targets.length);
  for (const from of Object.keys(table.prefs)) {
    assert(/^(floorp|noraneko|nora)\./.test(from), from);
    assert(table.prefs[from].startsWith("hune."), from);
  }
});

Deno.test("rewriteRuntime renames the prefs in the files the patches touch", () => {
  const patch = [
    "diff --git a/browser/modules/X.sys.mjs b/browser/modules/X.sys.mjs",
    "--- a/browser/modules/X.sys.mjs",
    "+++ b/browser/modules/X.sys.mjs",
    "@@ -1 +1 @@",
    '+Services.prefs.getBoolPref("floorp.workspaces.enabled");',
  ].join("\n");
  assertEquals(patchedFiles(patch), ["browser/modules/X.sys.mjs"]);

  const dir = Deno.makeTempDirSync();
  try {
    const patches = path.join(dir, "patches");
    const bin = path.join(dir, "bin");
    Deno.mkdirSync(patches);
    Deno.mkdirSync(path.join(bin, "browser/modules"), { recursive: true });
    Deno.writeTextFileSync(path.join(patches, "x.patch"), patch);
    const file = path.join(bin, "browser/modules/X.sys.mjs");
    Deno.writeTextFileSync(
      file,
      'Services.prefs.getBoolPref("floorp.workspaces.enabled");\n',
    );
    assertEquals(rewriteRuntime(bin, patches, table), [
      "browser/modules/X.sys.mjs",
    ]);
    assertEquals(
      Deno.readTextFileSync(file),
      'Services.prefs.getBoolPref("hune.workspaces.enabled");\n',
    );
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});
