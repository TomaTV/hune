// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { remainingPanes } from "../panes.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testRemainingPanes(): void {
  assertEquals(
    remainingPanes(["a", "b", "c", "d"], "b").join(),
    "a,c,d",
    "4 to 3",
  );
  assertEquals(remainingPanes(["a", "b", "c"], "c").join(), "a,b", "3 to 2");
  assertEquals(remainingPanes(["a", "b"], "a").length, 0, "2 to none");
  assertEquals(remainingPanes(["a", "b"], "z").join(), "a,b", "not in split");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [{
    name: "remaining panes",
    fn: testRemainingPanes,
  }];
  await runTests("huneSplit.test.ts", tests);
}
