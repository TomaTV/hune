// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { fixAccessKey, hiddenIds, hidingRules } from "../rules.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testHiddenIds(): void {
  assertEquals(hiddenIds("").length, 0, "empty");
  assertEquals(
    hiddenIds(" context-savepage, context_pinTab ,context-savepage").join(),
    "context-savepage,context_pinTab",
    "trimmed, no repeats",
  );
  assertEquals(hiddenIds("a}b, *, #x, ok-1").join(), "ok-1", "only ids");
}

function testHidingRules(): void {
  assertEquals(hidingRules([]), "", "nothing hidden");
  assertEquals(
    hidingRules(["a", "b"]),
    "#a,\n#b {\n  display: none !important;\n}\n",
    "one rule",
  );
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "hidden ids", fn: testHiddenIds },
    { name: "hiding rules", fn: testHidingRules },
  ];
  tests.push({
    name: "fixAccessKey",
    fn: () => {
      assertEquals(fixAccessKey("Inspect", "I", new Set()), "I", "kept");
      assertEquals(
        fixAccessKey("Open Link in Split View", "M", new Set(["o", "l"])),
        "i",
        "first free initial",
      );
      assertEquals(fixAccessKey("Ab", "z", new Set(["a", "b"])), "", "none");
    },
  });
  await runTests("huneMenus.test.ts", tests);
}
