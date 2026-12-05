// SPDX-License-Identifier: MPL-2.0
//
// Tests of the pref migration (hune/chrome/modules/HunePrefMigrationCore.mjs,
// the very file Hune loads).
//
//   deno test -A hune/pref_migration_test.ts

import { assertEquals } from "@std/assert";
import {
  migratePrefs,
  migrateProfileFiles,
} from "./chrome/modules/HunePrefMigrationCore.mjs";
import { loadTable } from "./rename.ts";

type Value = string | number | boolean;

/** A pref branch with the part of nsIPrefBranch the migration uses. */
function fakePrefs(user: Record<string, Value>, defaults: string[] = []) {
  const values = new Map(Object.entries(user));
  const typeOf = (v: Value) =>
    typeof v === "string" ? 32 : typeof v === "number" ? 64 : 128;
  return {
    values,
    getChildList: (prefix: string) =>
      [...new Set([...values.keys(), ...defaults])].filter((n) =>
        n.startsWith(prefix)
      ),
    prefHasUserValue: (n: string) => values.has(n),
    getPrefType: (n: string): number => typeOf(values.get(n) as Value),
    getStringPref: (n: string) => values.get(n) as string,
    getIntPref: (n: string) => values.get(n) as number,
    getBoolPref: (n: string) => values.get(n) as boolean,
    setStringPref: (n: string, v: string) => values.set(n, v),
    setIntPref: (n: string, v: number) => values.set(n, v),
    setBoolPref: (n: string, v: boolean) => values.set(n, v),
    clearUserPref: (n: string) => values.delete(n),
  };
}

Deno.test("CA-02 : a user value of floorp.x is copied to hune.x and the old pref is cleared", () => {
  const prefs = fakePrefs({
    "floorp.workspaces.enabled": true,
    "floorp.splitView.paneSizes": '{"flexRatios":[0.3,0.7]}',
    "floorp.commandPalette.width": 640,
    "services.sync.prefs.sync.floorp.browser.note.memos": true,
    "browser.startup.homepage": "about:home",
  });
  const moved = migratePrefs(prefs);
  assertEquals(moved, 4);
  assertEquals(Object.fromEntries(prefs.values), {
    "hune.workspaces.enabled": true,
    "hune.splitView.paneSizes": '{"flexRatios":[0.3,0.7]}',
    "hune.commandPalette.width": 640,
    "services.sync.prefs.sync.hune.browser.note.memos": true,
    "browser.startup.homepage": "about:home",
  });
});

Deno.test("CA-02 : a value already set under the new name wins, and the old pref goes", () => {
  const prefs = fakePrefs({
    "floorp.os.enabled": true,
    "hune.os.enabled": false,
  });
  assertEquals(migratePrefs(prefs), 0);
  assertEquals(Object.fromEntries(prefs.values), { "hune.os.enabled": false });
});

Deno.test("CA-02 : a default value is not a user value, nothing moves", () => {
  const prefs = fakePrefs({}, ["floorp.workspaces.enabled"]);
  assertEquals(migratePrefs(prefs), 0);
  assertEquals(prefs.values.size, 0);
});

Deno.test("CA-02 : running it again changes nothing", () => {
  const prefs = fakePrefs({ "floorp.tabs.autoUnload": '{"enabled":false}' });
  assertEquals(migratePrefs(prefs), 1);
  const after = Object.fromEntries(prefs.values);
  assertEquals(migratePrefs(prefs), 0);
  assertEquals(Object.fromEntries(prefs.values), after);
});

Deno.test("CA-02 : every renamed pref of rename.json is moved to its table name", () => {
  const table = loadTable();
  const old = Object.keys(table.prefs).filter((n) =>
    !n.startsWith("floorp.test.")
  );
  const prefs = fakePrefs(Object.fromEntries(old.map((n) => [n, true])));
  migratePrefs(prefs);
  assertEquals(
    [...prefs.values.keys()].sort(),
    old.map((n) => table.prefs[n]).sort(),
  );
});

Deno.test("CA-02 : a profile file with Floorp's name is renamed, unless Hune's already exists", () => {
  const files = new Set([
    "floorp-workspaces-sync-v2.json",
    "floorp-os",
    "floorp-workspaces-migration.json",
    "hune-workspaces-migration.json",
  ]);
  const moved = migrateProfileFiles({
    exists: (name: string) => files.has(name),
    move: (from: string, to: string) => {
      files.delete(from);
      files.add(to);
    },
  });
  assertEquals(moved.sort(), ["floorp-os", "floorp-workspaces-sync-v2.json"]);
  assertEquals([...files].sort(), [
    "floorp-workspaces-migration.json",
    "hune-os",
    "hune-workspaces-migration.json",
    "hune-workspaces-sync-v2.json",
  ]);
});

Deno.test("CA-02 : a file that cannot be renamed is logged and the others still move", () => {
  const files = new Set(["floorp-os", "floorp-workspaces-sync-v2.json"]);
  const lines: string[] = [];
  const moved = migrateProfileFiles(
    {
      exists: (name: string) => files.has(name),
      move: (from: string, to: string) => {
        if (from === "floorp-workspaces-sync-v2.json") {
          throw new Error("in use");
        }
        files.delete(from);
        files.add(to);
      },
    },
    undefined,
    (line: string) => lines.push(line),
  );
  assertEquals(moved, ["floorp-os"]);
  assertEquals(lines.length, 1);
  assertEquals(lines[0].includes("floorp-workspaces-sync-v2.json"), true);
});

Deno.test("CA-02 : a pref that cannot be moved is logged, kept, and the others still move", () => {
  const prefs = fakePrefs({
    "floorp.os.enabled": true,
    "floorp.tabs.autoUnload": "x",
    "floorp.commandPalette.width": 640,
  });
  const base = prefs.getPrefType;
  prefs.getPrefType = (n: string) => n === "floorp.os.enabled" ? 0 : base(n);
  const locked = Object.assign(prefs, {
    prefIsLocked: (n: string) => n === "hune.tabs.autoUnload",
  });
  const lines: string[] = [];
  const moved = migratePrefs(
    locked,
    undefined,
    (line: string) => lines.push(line),
  );
  assertEquals(moved, 1);
  assertEquals(Object.fromEntries(prefs.values), {
    "floorp.os.enabled": true,
    "floorp.tabs.autoUnload": "x",
    "hune.commandPalette.width": 640,
  });
  assertEquals(lines.length, 2);
});
