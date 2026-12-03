// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { siteToForget } from "../site.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

// A tiny stand-in for Services.eTLD: two-part suffixes for .co.uk only.
function base(host: string): string {
  if (/^\d+(\.\d+){3}$/.test(host) || !host.includes(".")) {
    throw new Error("no base domain");
  }
  const parts = host.split(".");
  const n = host.endsWith(".co.uk") ? 3 : 2;
  return parts.slice(-n).join(".");
}

function testSiteToForget(): void {
  assertEquals(
    siteToForget("https://www.example.com/a", base),
    "example.com",
    "www",
  );
  assertEquals(
    siteToForget("https://shop.example.co.uk/", base),
    "example.co.uk",
    "two-part suffix",
  );
  assertEquals(siteToForget("http://127.0.0.1:8080/", base), "127.0.0.1", "IP");
  assertEquals(siteToForget("about:newtab", base), null, "about page");
  assertEquals(siteToForget("file:///tmp/a.html", base), null, "file");
  assertEquals(siteToForget("not a url", base), null, "garbage");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [{ name: "site to forget", fn: testSiteToForget }];
  await runTests("hunePrivacy.test.ts", tests);
}
