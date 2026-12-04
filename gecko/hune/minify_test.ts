// SPDX-License-Identifier: MPL-2.0
import { assert, assertEquals } from "@std/assert";
import { minifyCode, shouldMinify } from "./minify.ts";
import * as esbuild from "esbuild";

Deno.test("minify: which files", () => {
  assert(shouldMinify("modules/Foo.sys.mjs"));
  assert(shouldMinify("browser/chrome/browser/content/browser/browser.js"));
  assertEquals(shouldMinify("browser/defaults/preferences/hune.js"), false);
  assertEquals(shouldMinify("defaults/pref/channel-prefs.js"), false);
  assertEquals(shouldMinify("greprefs.js"), false);
  assertEquals(shouldMinify("noraneko/content/core.js"), false);
  assertEquals(shouldMinify("hune/pages/newtab.js"), false);
  assertEquals(shouldMinify("modules/ServiceRequest.sys.mjs"), false);
  assertEquals(shouldMinify("chrome/foo.css"), false);
});

Deno.test("minify: same code, no renaming, legal comments kept", async () => {
  const src = [
    "/* This Source Code Form is subject to the terms of the MPL. */",
    "/*! @license kept */",
    '"use strict";',
    "// a comment",
    "export function addOne( value ) {",
    "  const text = `a  b\n  c`; // spaces in literals stay",
    "  return value + 1 + text.length + 'é';",
    "}",
    "class Thing { #secret = 1; get secret() { return this.#secret; } }",
    "export { Thing };",
  ].join("\n");
  const out = await minifyCode(src);
  await esbuild.stop();
  assert(out);
  assert(!out.includes("a comment"));
  assert(!out.includes("Source Code Form"));
  assert(out.includes("@license kept"));
  assert(out.includes('"use strict"'));
  assert(out.includes("function addOne(value)"));
  assert(out.includes("`a  b\n  c`"));
  assert(out.includes("é"));
  assert(out.length < src.length);
});

Deno.test("minify: code that does not parse is left alone", async () => {
  assertEquals(await minifyCode("function ("), null);
  await esbuild.stop();
});
