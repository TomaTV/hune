// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { tabsToSleep } from "../sleep.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function tab(name: string, attrs: string[] = [], extra = {}) {
  return {
    name,
    ...extra,
    hasAttribute: (a: string) => attrs.includes(a),
  };
}

function testTabsToSleep(): void {
  const tabs = [
    tab("plain"),
    tab("selected", [], { selected: true }),
    tab("pinned", [], { pinned: true }),
    tab("asleep", ["pending"]),
    tab("music", ["soundplaying"]),
    tab("call", ["sharing"]),
    tab("other"),
  ];
  assertEquals(
    tabsToSleep(tabs).map((t) => t.name).join(","),
    "plain,other",
    "only loaded, idle, unpinned tabs",
  );
  assertEquals(tabsToSleep([]).length, 0, "empty folder");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [{ name: "tabs to sleep", fn: testTabsToSleep }];
  await runTests("huneTabs.test.ts", tests);
}
