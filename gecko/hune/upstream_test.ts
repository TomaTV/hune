// SPDX-License-Identifier: MPL-2.0

import { assertEquals } from "@std/assert";
import {
  classify,
  compareVersions,
  firefoxReleaseVersion,
} from "./upstream.ts";

const t = (s: string) => new TextEncoder().encode(s);

Deno.test("versions compare numerically", () => {
  assertEquals(compareVersions("161.0.1", "161.0"), 1);
  assertEquals(compareVersions("161.0", "161.0.0"), 0);
  assertEquals(compareVersions("99.0", "161.0"), -1);
  assertEquals(compareVersions("12.21.10", "12.21.4"), 1);
});

Deno.test("Firefox release tags, betas and ESR left out", () => {
  assertEquals(
    firefoxReleaseVersion("refs/tags/FIREFOX_161_0_1_RELEASE"),
    "161.0.1",
  );
  assertEquals(
    firefoxReleaseVersion("refs/tags/FIREFOX_161_0_RELEASE"),
    "161.0",
  );
  assertEquals(
    firefoxReleaseVersion("refs/tags/FIREFOX_162_0b5_RELEASE"),
    null,
  );
  assertEquals(
    firefoxReleaseVersion("refs/tags/FIREFOX_153_8_0esr_RELEASE"),
    null,
  );
});

Deno.test("three-way classification", () => {
  const a = t("a\n"), b = t("b\n"), c = t("c\n");
  assertEquals(classify(a, a, a), "unchanged");
  assertEquals(classify(a, b, a), "unchanged"); // only Hune changed it
  assertEquals(classify(a, a, b), "take"); // only upstream changed it
  assertEquals(classify(a, a, null), "delete");
  assertEquals(classify(a, b, b), "keep");
  assertEquals(classify(a, b, c), "merge");
  assertEquals(classify(null, b, c), "conflict"); // both added the path
  assertEquals(classify(a, null, c), "conflict"); // Hune deleted, upstream changed
  assertEquals(classify(t("\0x"), t("\0y"), t("\0z")), "conflict"); // binary
});
