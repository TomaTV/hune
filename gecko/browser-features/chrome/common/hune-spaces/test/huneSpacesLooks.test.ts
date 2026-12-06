// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  COLORS,
  ICONS,
  lookForPurpose,
  lookOf,
  mergeLook,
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

function testThemeKept(): void {
  const looks = parseLooks(JSON.stringify({
    a: {
      icon: "book",
      color: "violet",
      purpose: "studies",
      theme: { g1: "#E0763A", g2: "#8C7BD6", angle: 135, glow: true },
    },
    b: { icon: "book", color: "violet", theme: { "bad key": 1, ok: {} } },
    c: { icon: "book", color: "violet", theme: { long: "x".repeat(201) } },
  }));
  assertEquals(looks.a.theme?.angle, 135, "a number is kept");
  assertEquals(looks.a.theme?.glow, true, "a switch is kept");
  assertEquals(looks.a.theme?.g2, "#8C7BD6", "a colour is kept");
  assertEquals(looks.b.theme, undefined, "bad names and objects dropped");
  assertEquals(looks.c.theme, undefined, "an over-long text dropped");
}

function testMergeLook(): void {
  const base = { icon: "book", color: "violet", purpose: "studies" };
  const icon = mergeLook(base, { icon: "music" });
  assertEquals(icon.icon, "music", "the icon changes");
  assertEquals(icon.color, "violet", "the colour stays");
  assertEquals(mergeLook(base, { icon: "nope" }).icon, "book", "unknown icon");
  assertEquals(mergeLook(base, { color: "nope" }).color, "violet", "unknown");
  const themed = mergeLook(base, { theme: { angle: 90, g1: "#000000" } });
  assertEquals(themed.theme?.angle, 90, "a theme is written");
  assertEquals(mergeLook(themed, { icon: "leaf" }).theme?.angle, 90, "kept");
  assertEquals(mergeLook(themed, { theme: null }).theme, undefined, "removed");
  assertEquals(themed.purpose, "studies", "the purpose is not the caller's");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "purposes point to existing icons and colours", fn: testPurposes },
    { name: "looks are read safely", fn: testParse },
    {
      name: "CA-01 : each space keeps its icon and its look (theme)",
      fn: testThemeKept,
    },
    {
      name: "CA-01 : the space theme panel writes a look through mergeLook",
      fn: testMergeLook,
    },
  ];
  await runTests("huneSpacesLooks.test.ts", tests);
}
