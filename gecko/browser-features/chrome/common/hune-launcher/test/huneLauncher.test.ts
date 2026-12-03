/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// @colocated-env browser
import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";
import { isNewTabKey, isUntouched } from "../keys.ts";

function testKey(): void {
  assert(isNewTabKey({ key: "t", ctrlKey: true }), "Ctrl+T");
  assert(isNewTabKey({ key: "T", ctrlKey: true }), "Caps lock");
  assert(!isNewTabKey({ key: "t", ctrlKey: true, shiftKey: true }), "reopen");
  assert(!isNewTabKey({ key: "t", ctrlKey: true, altKey: true }), "Alt");
  assert(!isNewTabKey({ key: "t" }), "plain t");
  assert(isNewTabKey({ key: "t", metaKey: true }, true), "Cmd+T");
  assert(!isNewTabKey({ key: "t", ctrlKey: true }, true), "Ctrl on mac");
}

function testUntouched(): void {
  assertEquals(isUntouched("about:newtab"), true, "new tab");
  assertEquals(isUntouched(undefined), true, "nothing yet");
  assertEquals(isUntouched("https://example.com/"), false, "a site");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "new tab key", fn: testKey },
    { name: "untouched", fn: testUntouched },
  ];
  await runTests("huneLauncher.test.ts", tests);
}
