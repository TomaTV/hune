// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { huneToAbout, libraryShortcut } from "../url.ts";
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
  assertEquals(huneToAbout("hune://passwords"), "about:logins", "passwords");
  assertEquals(huneToAbout("https://hune.example"), null, "not hune://");
  assertEquals(huneToAbout("hune settings"), null, "a search");
}

function testLibraryShortcut(): void {
  const k = (key: string, mods: Partial<Record<string, boolean>> = {}) => ({
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });
  assertEquals(
    libraryShortcut(k("h", { ctrlKey: true })),
    "about:history",
    "Ctrl+H",
  );
  assertEquals(
    libraryShortcut(k("H", { ctrlKey: true, shiftKey: true })),
    "about:history",
    "Ctrl+Shift+H",
  );
  assertEquals(
    libraryShortcut(k("b", { metaKey: true })),
    null,
    "Cmd+B is compact mode",
  );
  assertEquals(
    libraryShortcut(k("O", { ctrlKey: true, shiftKey: true })),
    "about:bookmarks",
    "Ctrl+Shift+O",
  );
  assertEquals(
    libraryShortcut(k("o", { ctrlKey: true })),
    null,
    "Ctrl+O stays open file",
  );
  assertEquals(
    libraryShortcut(k("B", { ctrlKey: true, shiftKey: true })),
    null,
    "Ctrl+Shift+B stays",
  );
  assertEquals(libraryShortcut(k("h")), null, "plain h");
  assertEquals(
    libraryShortcut(k("h", { ctrlKey: true, altKey: true })),
    null,
    "AltGr",
  );
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "huneToAbout", fn: testHuneToAbout },
    { name: "libraryShortcut", fn: testLibraryShortcut },
  ];
  await runTests("hunePages.test.ts", tests);
}
