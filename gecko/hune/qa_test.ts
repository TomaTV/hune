// SPDX-License-Identifier: MPL-2.0
import { assert, assertEquals } from "@std/assert";
import * as path from "@std/path";
import { explainHost, huneErrors, mergeReport, tinyPdf } from "./qa.ts";

Deno.test("qa: hosts of docs/connections.md are explained, others not", () => {
  assert(explainHost("firefox.settings.services.mozilla.com"));
  assert(explainHost("push.services.mozilla.com"));
  assertEquals(explainHost("www.google-analytics.com"), null);
  assertEquals(explainHost("updates.floorp.app"), null);
});

Deno.test("qa: uBlock Origin's download and lists are not idle hosts any more", () => {
  assert(explainHost("versioncheck.addons.mozilla.org"));
  for (
    const host of [
      "addons.cdn.mozilla.net",
      "ublockorigin.github.io",
      "cdn.jsdelivr.net",
      "easylist.to",
    ]
  ) {
    assertEquals(explainHost(host), null, host);
  }
});

Deno.test("qa: Hune's console errors are told apart", () => {
  const e = huneErrors([
    {
      source: "chrome://hune-pages/content/newtab.js:3",
      message: "x",
      time: 0,
    },
    { source: "resource://gre/modules/Log.sys.mjs", message: "GMP", time: 0 },
    { source: "", message: "[hune-default-reminder] could not", time: 0 },
  ]);
  assertEquals(e.length, 2);
});

Deno.test("qa: the hand-made PDF has a valid cross-reference table", () => {
  const pdf = tinyPdf("Hune QA");
  assert(pdf.startsWith("%PDF-1.4"));
  const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
  assertEquals(pdf.slice(xref, xref + 4), "xref");
  const first = Number(/0000000000 65535 f \n(\d{10})/.exec(pdf)![1]);
  assertEquals(pdf.slice(first, first + 7), "1 0 obj");
});

Deno.test("qa: report merges check files and keeps unreadable ones", () => {
  const dir = Deno.makeTempDirSync({ prefix: "qa-test-" });
  try {
    Deno.writeTextFileSync(
      path.join(dir, "qa-a.json"),
      JSON.stringify({
        check: "a",
        ok: true,
        seconds: 1,
        details: {},
        findings: [],
      }),
    );
    Deno.writeTextFileSync(path.join(dir, "step-b.json"), "{oops");
    Deno.writeTextFileSync(path.join(dir, "other.json"), "{}");
    const r = mergeReport(dir);
    assertEquals(r.checks.length, 2);
    assertEquals(r.ok, false);
    assertEquals(r.findings[0].check, "step-b.json");
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});
