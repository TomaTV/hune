// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { addSnapshot, isRestorable, parseStore } from "../snapshots.ts";
import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testParseStore(): void {
  assertEquals(Object.keys(parseStore("")).length, 0, "empty");
  assertEquals(Object.keys(parseStore("not json")).length, 0, "broken");
  assertEquals(Object.keys(parseStore("[1]")).length, 0, "array");
  const store = parseStore(JSON.stringify({
    a: [
      {
        at: 1,
        tabs: [{ url: "https://a.example/", title: "A" }, {
          url: "about:newtab",
        }],
      },
      { at: "x", tabs: [] },
    ],
    b: "nope",
  }));
  assertEquals(Object.keys(store).join(), "a", "only valid spaces");
  assertEquals(store.a.length, 1, "only valid snapshots");
  assertEquals(store.a[0].tabs.length, 1, "internal pages dropped");
}

function testAddSnapshot(): void {
  let store = {};
  for (let i = 0; i < 7; i++) {
    store = addSnapshot(store, "s", {
      at: i,
      tabs: [{ url: "https://x.example/", title: "x" }],
    });
  }
  const list = (store as Record<string, { at: number }[]>).s;
  assertEquals(list.length, 5, "at most five");
  assertEquals(list[0].at, 6, "newest first");
  const same = addSnapshot(store, "s", {
    at: 9,
    tabs: [{ url: "about:blank", title: "" }],
  });
  assert(same === store, "nothing to keep, nothing changes");
}

function testIsRestorable(): void {
  assert(isRestorable("https://a.example/"), "https");
  assert(!isRestorable("about:newtab"), "about");
  assert(!isRestorable("javascript:alert(1)"), "javascript");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "parse store", fn: testParseStore },
    { name: "add snapshot", fn: testAddSnapshot },
    { name: "restorable", fn: testIsRestorable },
  ];
  await runTests("huneSpaces.test.ts", tests);
}
