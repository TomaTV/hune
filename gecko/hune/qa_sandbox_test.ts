// SPDX-License-Identifier: MPL-2.0
//
// Tests of v0.9 phase 0: QA and the bench never touch real folders, the
// report reads one run only, and the new tab address is judged by its URL.
//
//   deno test -A hune/qa_sandbox_test.ts

import { assert, assertEquals } from "@std/assert";
import * as path from "@std/path";
import { mergeReport } from "./qa.ts";
import { badNewTabUrl } from "./qa-startup.ts";
import {
  changedPaths,
  fingerprint,
  isolatedEnv,
  realFolders,
} from "./qa-sandbox.ts";

Deno.test("report ignores files an earlier run left in the folder (N7)", () => {
  const dir = Deno.makeTempDirSync();
  try {
    const result = (check: string) =>
      JSON.stringify({
        check,
        ok: false,
        seconds: 1,
        details: {},
        findings: [{ check, what: "x", error: "x", severity: "cosmetic" }],
      });
    Deno.writeTextFileSync(path.join(dir, "step-old.json"), result("old"));
    Deno.writeTextFileSync(path.join(dir, "qa-new.json"), result("new"));
    const old = new Date(Date.now() - 24 * 3600_000);
    Deno.utimeSync(path.join(dir, "step-old.json"), old, old);
    assertEquals(mergeReport(dir).checks.map((c) => c.check), ["new"]);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test("a new tab address is Hune's page or a reason why not (CA-01)", () => {
  assertEquals(badNewTabUrl("about:newtab"), "");
  assertEquals(badNewTabUrl("chrome://hune-pages/content/newtab.html"), "");
  assert(badNewTabUrl("http://localhost:5186/"));
  assert(badNewTabUrl("about:neterror?e=connectionFailure"));
  assert(badNewTabUrl("about:blank"));
});

Deno.test("a launched process gets its own temporary profile folders", () => {
  const env = isolatedEnv();
  try {
    const tmp = path.resolve(Deno.makeTempDirSync());
    const tmpRoot = path.dirname(tmp);
    Deno.removeSync(tmp);
    for (const key of ["APPDATA", "LOCALAPPDATA", "HOME"]) {
      assert(
        path.resolve(env[key]).startsWith(tmpRoot),
        `${key} is outside the temp folder`,
      );
    }
    assert(env.APPDATA !== Deno.env.get("APPDATA"));
    assert(Deno.statSync(env.APPDATA).isDirectory);
  } finally {
    Deno.removeSync(env.HOME, { recursive: true });
  }
});

Deno.test("a run that writes a real profile list is caught", () => {
  const roaming = Deno.makeTempDirSync();
  try {
    const watched = realFolders((n) => n === "APPDATA" ? roaming : undefined);
    assert(watched.some((p) => p.endsWith(path.join("zen", "profiles.ini"))));
    const before = fingerprint(watched);
    assertEquals(changedPaths(before, fingerprint(watched)), []);
    const zen = path.join(roaming, "zen");
    Deno.mkdirSync(zen);
    Deno.writeTextFileSync(path.join(zen, "profiles.ini"), "[Profile0]");
    const changed = changedPaths(before, fingerprint(watched));
    assert(changed.includes(path.join(zen, "profiles.ini")));
    assert(changed.includes(zen));
  } finally {
    Deno.removeSync(roaming, { recursive: true });
  }
});

Deno.test("every process the harness launches gets the isolated environment", () => {
  for (
    const file of [
      "qa-core.ts",
      "qa-system.ts",
      "qa-packs.ts",
      "session-smoke.ts",
      "measure.ts",
      "netlog.ts",
    ]
  ) {
    const src = Deno.readTextFileSync(new URL(`./${file}`, import.meta.url));
    assert(/isolatedEnv\(\)/.test(src), `${file} launches Hune without it`);
  }
  const visual = Deno.readTextFileSync(new URL("./visual.ts", import.meta.url));
  assert(
    !/dirsvc\.get\("AppData"/.test(visual),
    "visual.ts must not read the real AppData",
  );
});
