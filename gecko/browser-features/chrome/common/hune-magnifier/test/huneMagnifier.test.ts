// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { clampZoom, sourceRect, wheelZoom } from "../lens.ts";
import { MAX_ZOOM, MIN_ZOOM } from "../types.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testZoom(): void {
  assertEquals(clampZoom(100), MAX_ZOOM, "too much");
  assertEquals(clampZoom(0), MIN_ZOOM, "too little");
  assertEquals(clampZoom(Number.NaN), MIN_ZOOM, "not a number");
  assertEquals(wheelZoom(2, -100), 2.5, "wheel up zooms in");
  assertEquals(wheelZoom(2.5, 100), 2, "wheel down zooms out");
  assertEquals(wheelZoom(MAX_ZOOM, -100), MAX_ZOOM, "stops at the top");
  assertEquals(wheelZoom(MIN_ZOOM, 100), MIN_ZOOM, "stops at the bottom");
  assertEquals(wheelZoom(3.9, -1), 4, "an old value joins the steps");
}

function testSourceRect(): void {
  const view = { width: 1000, height: 800 };
  const mid = sourceRect(500, 400, 280, 2, view);
  assertEquals([mid.x, mid.y, mid.width].join(), "430,330,140", "centred");
  const corner = sourceRect(5, 5, 280, 2, view);
  assertEquals([corner.x, corner.y].join(), "0,0", "kept inside, top left");
  const edge = sourceRect(995, 795, 280, 2, view);
  assertEquals([edge.x, edge.y].join(), "860,660", "kept inside, bottom right");
  const tiny = sourceRect(10, 10, 280, 2, { width: 100, height: 50 });
  assertEquals([tiny.width, tiny.height].join(), "100,50", "small page");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "zoom steps", fn: testZoom },
    { name: "source rectangle", fn: testSourceRect },
  ];
  await runTests("huneMagnifier.test.ts", tests);
}
