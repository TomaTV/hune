// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  COLORS,
  ICONS,
  lookForPurpose,
  lookOf,
  parseLooks,
  PURPOSES,
} from "../looks.ts";
import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testPurposes(): void {
  for (const [key, , icon, color] of PURPOSES) {
    assert(icon in ICONS, `${key}: icon exists`);
    assert(color in COLORS, `${key}: colour exists`);
  }
  assertEquals(
    lookForPurpose("work").icon,
    "briefcase",
    "work suggests a briefcase",
  );
  assertEquals(lookForPurpose("nope").purpose, "other", "unknown purpose");
}

function testParse(): void {
  assertEquals(Object.keys(parseLooks("")).length, 0, "empty");
  assertEquals(Object.keys(parseLooks("[]")).length, 0, "array");
  assertEquals(Object.keys(parseLooks("broken")).length, 0, "broken");
  const looks = parseLooks(JSON.stringify({
    a: { icon: "book", color: "violet", purpose: "studies" },
    b: { icon: "nope", color: "violet" },
    c: { icon: "book", color: "violet", purpose: "nope" },
    d: "x",
  }));
  assertEquals(Object.keys(looks).sort().join(), "a,c", "valid looks only");
  assertEquals(looks.c.purpose, "other", "unknown purpose falls back");
  assertEquals(lookOf(looks, "a").color, "violet", "look of a space");
  assertEquals(lookOf(looks, "zz").icon, "gust", "default look");
  assertEquals(lookOf(looks, null).icon, "gust", "no space");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "purposes point to existing icons and colours", fn: testPurposes },
    { name: "looks are read safely", fn: testParse },
  ];
  await runTests("huneSpacesLooks.test.ts", tests);
}
