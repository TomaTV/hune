// SPDX-License-Identifier: MPL-2.0
//
// Tests of the memory page's logic (hune/chrome/modules/HuneMemoryCore.mjs):
// spaces read from the prefs, a process's memory shared between its tabs,
// and the report grouped by space. Fixtures are hand-made.
//
//   deno test -A hune/memory_test.ts

import { assert, assertEquals } from "@std/assert";
import {
  buildReport,
  readSpaces,
  shareMemory,
  SPACES_LOOKS_PREF,
  SPACES_STORE_PREF,
} from "./chrome/modules/HuneMemoryCore.mjs";

const prefs = (values: Record<string, string>) => ({
  getStringPref: (name: string, fallback: string) => values[name] ?? fallback,
});

const STORE = JSON.stringify({
  defaultID: "b",
  order: ["b", "a", "gone"],
  data: [["a", { name: "Work" }], ["b", { name: "Personal" }]],
});

Deno.test("CA-01 : spaces are read in order, with their colour, from the prefs", () => {
  const { spaces, defaultId } = readSpaces(prefs({
    [SPACES_STORE_PREF]: STORE,
    [SPACES_LOOKS_PREF]: JSON.stringify({ a: { color: "sage" } }),
  }));
  assertEquals(defaultId, "b");
  assertEquals(spaces, [
    { id: "b", name: "Personal", color: null },
    { id: "a", name: "Work", color: "#6F9A6B" },
  ]);
});

Deno.test("CA-01 : a missing or broken space pref gives no space", () => {
  assertEquals(readSpaces(prefs({})).spaces, []);
  assertEquals(readSpaces(prefs({ [SPACES_STORE_PREF]: "{nope" })).spaces, []);
  assertEquals(
    readSpaces(prefs({ [SPACES_STORE_PREF]: '{"order":["x"],"data":3}' }))
      .spaces,
    [],
  );
});

Deno.test("CA-01 : a process's memory is shared by the tabs it holds", () => {
  const procs = new Map([[10, 300], [20, 50]]);
  const got = shareMemory(
    [{ pid: 10 }, { pid: 10 }, { pid: 20 }, { pid: null }, { pid: 99 }],
    procs,
  );
  assertEquals(got, [150, 150, 50, 0, 0]);
});

Deno.test("CA-01 : the report groups tabs by space, awake and heaviest first", () => {
  const tab = (spaceId: string, memory: number, asleep = false) => ({
    spaceId,
    memory,
    asleep,
  });
  const r = buildReport({
    total: 1000,
    defaultId: "b",
    spaces: [
      { id: "b", name: "Personal", color: null },
      { id: "a", name: "Work", color: null },
    ],
    tabs: [
      tab("a", 100),
      tab("b", 5, true),
      tab("b", 200),
      tab("", 50), // no space: the default one
      tab("zzz", 10), // unknown space: the default one
    ],
  });
  assertEquals(r.groups.map((g: { name: string }) => g.name), [
    "Personal",
    "Work",
  ]);
  assertEquals(r.groups[0].tabs.map((t: { memory: number }) => t.memory), [
    200,
    50,
    10,
    5,
  ]);
  assertEquals(r.groups[0].memory, 265);
  assertEquals(r.groups[0].awake, 3);
  assertEquals(r.groups[1].memory, 100);
  assertEquals(r.tabCount, 5);
  assertEquals(r.other, 635);
});

Deno.test("CA-01 : with no space there is one nameless group; other is never negative", () => {
  const r = buildReport({
    total: 10,
    defaultId: "",
    spaces: [],
    tabs: [{ spaceId: "x", memory: 40, asleep: false }],
  });
  assertEquals(r.groups.length, 1);
  assertEquals(r.groups[0].name, "");
  assertEquals(r.groups[0].tabs.length, 1);
  assert(r.other === 0);
});
