// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { cleanerVersion, isCopyable } from "../link.ts";
import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testCopyable(): void {
  assert(isCopyable("https://example.com/a?b=1"), "web page");
  assert(!isCopyable("about:newtab"), "new tab");
  assert(!isCopyable("about:blank"), "blank");
  assert(!isCopyable(""), "nothing");
  assert(!isCopyable("javascript:alert(1)"), "script");
}

function testCleaner(): void {
  assertEquals(
    cleanerVersion("https://a.b/?x=1", null),
    null,
    "nothing stripped",
  );
  assertEquals(cleanerVersion("https://a.b/", "https://a.b/"), null, "same");
  assertEquals(
    cleanerVersion("https://a.b/?utm_source=x", "https://a.b/"),
    "https://a.b/",
    "offered",
  );
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "copyable addresses", fn: testCopyable },
    { name: "cleaner version", fn: testCleaner },
  ];
  await runTests("huneCopy.test.ts", tests);
}
