// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { huneToAbout } from "../url.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testHuneToAbout(): void {
  assertEquals(huneToAbout("hune://settings"), "about:settings", "settings");
  assertEquals(huneToAbout("hune://config"), "about:config", "config");
  assertEquals(huneToAbout(" HUNE://Config/ "), "about:config", "case, slash");
  assertEquals(huneToAbout("hune://memory"), "about:usage", "memory");
  assertEquals(huneToAbout("hune:settings"), "about:settings", "no slashes");
  assertEquals(
    huneToAbout("hune://settings#privacy"),
    "about:settings#privacy",
    "keeps the anchor",
  );
  assertEquals(
    huneToAbout("hune://welcome?step=import"),
    "about:welcome?step=import",
    "keeps the query",
  );
  assertEquals(huneToAbout("hune://nope"), null, "unknown page");
  assertEquals(huneToAbout("hune://constructor"), null, "not a prototype key");
  assertEquals(huneToAbout("hune://history"), "about:history", "history");
  assertEquals(
    huneToAbout("hune://passwords"),
    "about:hune-passwords",
    "passwords",
  );
  assertEquals(huneToAbout("https://hune.example"), null, "not hune://");
  assertEquals(huneToAbout("hune settings"), null, "a search");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "huneToAbout", fn: testHuneToAbout },
  ];
  await runTests("hunePages.test.ts", tests);
}
