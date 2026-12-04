// SPDX-License-Identifier: MPL-2.0
import { assertEquals } from "@std/assert";
import * as path from "@std/path";
import {
  extensionOf,
  findDupes,
  folderSizes,
  listFiles,
  measure,
} from "./sizes.ts";

Deno.test("sizes: files, folders, extensions and duplicates", async () => {
  const dir = Deno.makeTempDirSync({ prefix: "sizes-test-" });
  try {
    Deno.mkdirSync(path.join(dir, "a", "b"), { recursive: true });
    Deno.writeTextFileSync(path.join(dir, "a", "b", "x.js"), "same");
    Deno.writeTextFileSync(path.join(dir, "a", "y.js"), "same");
    Deno.writeTextFileSync(path.join(dir, "big.dll"), "0123456789");
    Deno.writeTextFileSync(path.join(dir, "LICENSE"), "");
    const files = listFiles(dir);
    assertEquals(files.map((f) => f.rel), [
      "a/b/x.js",
      "a/y.js",
      "big.dll",
      "LICENSE",
    ]);
    assertEquals(folderSizes(files, 2).get("a/"), { size: 8, files: 2 });
    assertEquals(folderSizes(files, 2).get("a/b/"), { size: 4, files: 1 });
    const dupes = await findDupes(dir, files);
    assertEquals(dupes.length, 1);
    assertEquals(dupes[0].paths, ["a/b/x.js", "a/y.js"]);
    const r = await measure(dir, {
      top: 2,
      depth: 1,
      dupes: false,
      deflate: true,
    });
    assertEquals(r.files, 4);
    assertEquals(r.bytes, 18);
    assertEquals(r.topFiles[0].rel, "big.dll");
    assertEquals(r.byExtension[0], { ext: ".dll", size: 10, files: 1 });
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test("sizes: extension of names without one", () => {
  assertEquals(extensionOf("a/LICENSE"), "(none)");
  assertEquals(extensionOf("a/.hidden"), "(none)");
  assertEquals(extensionOf("x/Y.DLL"), ".dll");
});
