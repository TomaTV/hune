// SPDX-License-Identifier: MPL-2.0
//
// Regression test 4 of the v0.9 plan: a bench screen can say what it must
// show, and a wrong screen fails (EXPECT_SCRIPT, run here against a fake page).
//
//   deno test -A hune/visual_expect_test.ts

import { assertEquals, assertStringIncludes } from "@std/assert";
import { type Expect, EXPECT_SCRIPT } from "./visual.ts";

interface FakeElement {
  textContent: string;
  getBoundingClientRect(): { width: number; height: number };
}

function run(
  href: string,
  e: Expect,
  page: { children?: number; elements?: Record<string, FakeElement> } = {},
): string {
  const doc = {
    body: { childElementCount: page.children ?? 3 },
    documentElement: { childElementCount: 1 },
    querySelector: (s: string) => page.elements?.[s] ?? null,
  };
  const make = new Function(
    "location",
    "document",
    `return function () {${EXPECT_SCRIPT}};`,
  );
  return make({ href }, doc).call(null, e);
}

const sized = (text = ""): FakeElement => ({
  textContent: text,
  getBoundingClientRect: () => ({ width: 100, height: 40 }),
});

Deno.test("expect: a right page passes", () => {
  assertEquals(
    run("about:newtab", { selector: "main", url: "^about:newtab" }, {
      elements: { main: sized("hello") },
    }),
    "",
  );
});

Deno.test("expect: an error page, a dev address and an empty page fail", () => {
  assertStringIncludes(run("about:neterror?e=x", {}), "an error page");
  assertEquals(run("about:certerror?e=x", { errorPage: true }), "");
  assertStringIncludes(run("http://localhost:5186/", {}), "dev-server");
  assertStringIncludes(run("about:newtab", {}, { children: 0 }), "empty");
});

Deno.test("expect: a missing or invisible element, a wrong text, a wrong address", () => {
  assertStringIncludes(
    run("about:newtab", { selector: "main" }),
    "nothing matches main",
  );
  assertStringIncludes(
    run("about:newtab", { selector: "main" }, {
      elements: {
        main: {
          textContent: "",
          getBoundingClientRect: () => ({ width: 0, height: 0 }),
        },
      },
    }),
    "no size",
  );
  assertStringIncludes(
    run("about:newtab", { selector: "main", text: "^Hune" }, {
      elements: { main: sized("Firefox") },
    }),
    "text does not match",
  );
  assertStringIncludes(
    run("about:blank", { url: "^about:newtab" }),
    "does not match",
  );
  assertStringIncludes(
    run("about:newtab", { absent: ".bad" }, {
      elements: { ".bad": sized() },
    }),
    "found .bad",
  );
});
