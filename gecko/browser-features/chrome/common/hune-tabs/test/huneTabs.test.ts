// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { tabsToSleep } from "../sleep.ts";
import { folderTarget } from "../folders.ts";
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

function testFolderTarget(): void {
  const t = (group: string | null, pinned = false, hidden = false) => ({
    group,
    pinned,
    hidden,
  });
  // pinned, loose, loose, new folder (2 tabs)
  const tabs = [t(null, true), t(null), t(null), t("f"), t("f")];
  assertEquals(folderTarget(tabs, "f"), 1, "before the first loose tab");
  const above = [t("g"), t("f"), t(null)];
  assertEquals(folderTarget(above, "f"), -1, "already above the tabs");
  const hidden = [t(null, false, true), t("f"), t(null)];
  assertEquals(folderTarget(hidden, "f"), -1, "another space's tab is not");
  assertEquals(folderTarget([t("f")], "f"), -1, "no loose tab");
  const after = [t("g"), t(null), t("f")];
  assertEquals(folderTarget(after, "f"), 1, "after the other folders");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "tabs to sleep", fn: testTabsToSleep },
    {
      name: "CA-01 : a new folder moves above the loose tabs",
      fn: testFolderTarget,
    },
  ];
  await runTests("huneTabs.test.ts", tests);
}
