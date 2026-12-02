// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  dayGroups,
  isCompactShortcut,
  isPaletteShortcut,
  nextMode,
  parseMode,
  resolveTheme,
} from "../controller.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testParseMode(): void {
  assertEquals(parseMode("day"), "day", "day stays day");
  assertEquals(parseMode("night"), "night", "night stays night");
  assertEquals(parseMode("system"), "system", "system stays system");
  assertEquals(parseMode("purple"), "system", "unknown falls back");
  assertEquals(parseMode(undefined), "system", "missing falls back");
}

function testResolveTheme(): void {
  assertEquals(resolveTheme("system", true), "night", "dark system");
  assertEquals(resolveTheme("system", false), "day", "light system");
  assertEquals(resolveTheme("day", true), "day", "manual day wins");
  assertEquals(resolveTheme("night", false), "night", "manual night wins");
}

function testNextMode(): void {
  assertEquals(nextMode("system"), "day", "system -> day");
  assertEquals(nextMode("day"), "night", "day -> night");
  assertEquals(nextMode("night"), "system", "night -> system");
}

function testCompactShortcut(): void {
  const key = (k: string, ctrl: boolean, shift: boolean, alt = false) => ({
    key: k,
    ctrlKey: ctrl,
    metaKey: false,
    shiftKey: shift,
    altKey: alt,
  });
  assertEquals(isCompactShortcut(key("S", true, true)), true, "Ctrl+Shift+S");
  assertEquals(isCompactShortcut(key("s", true, false)), false, "Ctrl+S");
  assertEquals(isCompactShortcut(key("S", true, true, true)), false, "+Alt");
  assertEquals(isCompactShortcut(key("D", true, true)), false, "other key");
  assertEquals(isPaletteShortcut(key("k", true, false)), true, "Ctrl+K");
  assertEquals(isPaletteShortcut(key("K", true, true)), false, "Ctrl+Shift+K");
}

function testDayGroups(): void {
  const now = new Date(2026, 11, 2, 21, 0).getTime();
  const today = new Date(2026, 11, 2, 9, 0).getTime();
  const yesterday = new Date(2026, 11, 1, 23, 0).getTime();
  assertEquals(
    dayGroups([today, today, yesterday, yesterday], now).join(","),
    "Today,,Earlier,",
    "one heading per group",
  );
  assertEquals(
    dayGroups([yesterday, today], now).join(","),
    "Earlier,Today",
    "older tab first",
  );
  assertEquals(dayGroups([], now).length, 0, "no tabs");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "parseMode", fn: testParseMode },
    { name: "resolveTheme", fn: testResolveTheme },
    { name: "nextMode", fn: testNextMode },
    { name: "compact shortcut", fn: testCompactShortcut },
    { name: "day groups", fn: testDayGroups },
  ];
  await runTests("huneTheme.test.ts", tests);
}
