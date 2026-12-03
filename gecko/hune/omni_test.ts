// SPDX-License-Identifier: MPL-2.0
import { assertEquals, assertThrows } from "@std/assert";
import * as path from "@std/path";
import { packOmni, rootManifest } from "./omni.ts";

Deno.test("rootManifest lists every manifest", () => {
  assertEquals(
    rootManifest(["chrome/chrome.manifest", "hune/hune.manifest"]),
    "manifest chrome/chrome.manifest\nmanifest hune/hune.manifest\n",
  );
});

Deno.test("packOmni refuses a folder that is already packed", () => {
  const dir = Deno.makeTempDirSync({ prefix: "omni-test-" });
  try {
    const ja = path.join(dir, "omni.ja");
    Deno.writeTextFileSync(ja, "x");
    Deno.mkdirSync(path.join(dir, "chrome"));
    assertThrows(() => packOmni(dir), Error, "already packed");
    assertEquals(Deno.readTextFileSync(ja), "x");
    assertEquals(Deno.statSync(path.join(dir, "chrome")).isDirectory, true);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});
