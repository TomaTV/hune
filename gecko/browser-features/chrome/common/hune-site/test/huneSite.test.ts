// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { zoomPercent } from "../types.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testZoomPercent(): void {
  assertEquals(zoomPercent(1), 100, "100 %");
  assertEquals(zoomPercent(1.1), 110, "110 %");
  assertEquals(zoomPercent(0.333), 33, "rounded");
  assertEquals(zoomPercent(0), 100, "nonsense is 100 %");
  assertEquals(zoomPercent(Number.NaN), 100, "NaN is 100 %");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [{ name: "zoom percent", fn: testZoomPercent }];
  await runTests("huneSite.test.ts", tests);
}
