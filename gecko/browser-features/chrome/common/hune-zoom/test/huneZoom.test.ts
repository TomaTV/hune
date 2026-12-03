// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  anchoredOffset,
  clampScale,
  MAX_SCALE,
  wheelScale,
} from "../../../../../hune/chrome/actors/HuneZoomMath.sys.mjs";
import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testScale(): void {
  assertEquals(clampScale(99), MAX_SCALE, "capped");
  assertEquals(clampScale(0.3), 1, "never below 100 %");
  assert(wheelScale(1, -100) > 1.2, "a notch up zooms in");
  assert(wheelScale(2, 100) < 2, "a notch down zooms out");
  assertEquals(wheelScale(1.05, 30), 1, "snaps back to 100 %");
  assert(wheelScale(1, -3, 1) > 1.2, "line deltas count like pixels");
}

function testAnchor(): void {
  // The page point (500, 300) is at (200, 100) in the box; at 2x the
  // visual viewport starts 100, 50 before it.
  const at = anchoredOffset(500, 300, 200, 100, 2);
  assertEquals([at.x, at.y].join(), "400,250", "point stays under pointer");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "zoom levels", fn: testScale },
    { name: "anchored offset", fn: testAnchor },
  ];
  await runTests("huneZoom.test.ts", tests);
}
