// SPDX-License-Identifier: MPL-2.0
//
// Unit tests of the release notes generator (hune/notes.ts).
//
//   deno test -A hune/notes_test.ts

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  ADVISORIES,
  groupEntries,
  insertSiteEntry,
  parseSubject,
  renderMarkdown,
  runtimeLine,
  runtimeOf,
  securityReasons,
  siteEntry,
} from "./notes.ts";

const SUBJECTS = [
  "import: show progress per data type (#57)",
  "ci: release workflow on v* tags",
  "i18n(ko): native review of Hune's Korean pages (#58)",
  "Merge features/repo-tidy: public repo tidied",
  "sidebar: keep the scroll position of folders",
  "Settings: a section link lands at the top",
  "docs: commit message convention in CONTRIBUTING",
  "Redesign T11: remove dead page styling",
  "upstream: Floorp v12.22.0 (#60)",
  "import: show progress per data type (#57)",
  "fixup! sidebar: typo",
  "qa: one more check",
];

Deno.test("a subject becomes an area and a line", () => {
  assertEquals(parseSubject("import: show progress (#57)"), {
    area: "import",
    text: "Show progress (#57)",
  });
  assertEquals(parseSubject("i18n(ko): native review (#58)"), {
    area: "i18n",
    text: "Ko: native review (#58)",
  });
  // Older subjects wrote the area with a capital.
  assertEquals(parseSubject("Settings: a section link")?.area, "settings");
  // No area: "other".
  assertEquals(parseSubject("Redesign T11: remove styling"), {
    area: "other",
    text: "Redesign T11: remove styling",
  });
  assertEquals(parseSubject("Point links at hune-browser/hune")?.area, "other");
  for (const s of ["", "Merge branch 'x'", "fixup! a: b", "squash! a: b"]) {
    assertEquals(parseSubject(s), null);
  }
});

Deno.test("groups: security first, people-facing areas, other, then behind the scenes", () => {
  const groups = groupEntries(SUBJECTS);
  assertEquals(groups.map(([a]) => a), [
    "upstream",
    "import",
    "settings",
    "sidebar",
    "i18n",
    "other",
    "ci",
    "docs",
    "qa",
  ]);
  // A subject twice (a cherry-pick) is listed once.
  assertEquals(groups.find(([a]) => a === "import")?.[1], [
    "Show progress per data type (#57)",
  ]);
});

Deno.test("markdown notes", () => {
  const md = renderMarkdown(SUBJECTS, "Built on Firefox 162.0.1");
  assert(
    md.startsWith("Built on Firefox 162.0.1\n\n### Engine and security\n"),
  );
  assert(md.includes("### Translations\n\n- Ko: native review"));
  assert(md.includes("### Other changes\n\n- Redesign T11"));
  assert(md.endsWith(
    "### Behind the scenes\n\n- ci: Release workflow on v* tags\n" +
      "- docs: Commit message convention in CONTRIBUTING\n" +
      "- qa: One more check\n",
  ));
  assert(!md.includes("Merge"));
  assert(!md.includes("fixup"));
  assertEquals(
    renderMarkdown(null),
    "The first public release of Hune.\n",
  );
  assertEquals(renderMarkdown([]), "No change in Hune itself.\n");
});

const LOCK = (firefox: string) =>
  JSON.stringify({
    source: { ref: "daily-1765000000" },
    artifacts: [
      { platform: "linux", architecture: "x86_64", version: "1.0" },
      { platform: "windows", architecture: "x86_64", version: firefox },
    ],
  });

Deno.test("runtime line only when Firefox changed", () => {
  const a = runtimeOf(LOCK("161.0.1"));
  assertEquals(a, { firefox: "161.0.1", ref: "daily-1765000000" });
  assertEquals(runtimeLine(a, runtimeOf(LOCK("161.0.1"))), "");
  assertEquals(
    runtimeLine(a, runtimeOf(LOCK("161.0.2"))),
    `Built on Firefox 161.0.2 (was 161.0.1), with its security fixes: ${ADVISORIES}`,
  );
  assert(runtimeLine(null, a).startsWith("Built on Firefox 161.0.1,"));
  assertThrows(() => runtimeOf("{}"));
});

const ROADMAP = `import { repo } from '../components/links';

export const releases = [
  {
    milestone: 'Gecko',
    date: '2026-12-04',
    title: 'A Windows installer',
    summary: 'Hune now has a Windows installer.',
    points: ['One'],
    sha: 'f37c07f',
  },
];
`;

Deno.test("site entry: people-facing lines, first in the list", () => {
  const entry = siteEntry(
    "1.1.0",
    "2026-12-20",
    "0123456789abcdef0123456789abcdef01234567",
    SUBJECTS,
  );
  assert(entry.includes("milestone: 'Hune 1.1',"));
  assert(entry.includes("title: 'Hune 1.1.0',"));
  assert(entry.includes("'Import: Show progress per data type'"));
  assert(
    entry.includes(
      "'Translations: Ko: native review of Hune\\'s Korean pages'",
    ),
  );
  assert(entry.includes("'Redesign T11: remove dead page styling'"));
  assert(
    !entry.includes("Release workflow") && !entry.includes("One more check"),
    "behind the scenes stays out of the site",
  );
  assert(!entry.includes("(#"));
  const out = insertSiteEntry(ROADMAP, entry, "1.1.0");
  assert(out.indexOf("Hune 1.1.0") < out.indexOf("A Windows installer"));
  // What was inserted is a valid JavaScript array element.
  const list = out.slice(out.indexOf("["));
  const parsed = new Function(`return ${list}`)();
  assertEquals(parsed.length, 2);
  assertEquals(parsed[0].title, "Hune 1.1.0");
  assertEquals(parsed[0].points.length, 6);
  assertThrows(() => insertSiteEntry(out, entry, "1.1.0"), Error, "already");
  assertThrows(() => insertSiteEntry("const x = 1;", entry, "1.1.0"));
  assertThrows(() => siteEntry("v1.1.0", "2026-12-20", "abcdef1", []));
  assertThrows(() => siteEntry("1.1.0", "20 Dec", "abcdef1", []));
  assertEquals(
    new Function(
      `return [${siteEntry("1.0.0", "2026-12-20", "abcdef1", null)}]`,
    )()[0].summary,
    "The first public release of Hune.",
  );
});

Deno.test("site entry: a carriage return or line break becomes one space", () => {
  const entry = siteEntry(
    "1.0.1",
    "2026-12-20",
    "abcdef1",
    ["import: first line\r\nsecond line", "sidebar: one\rtwo"],
    "Built on Firefox 162.0\r\n\r\n with its security fixes",
  );
  assert(!entry.includes("\r"), "a CR ends a line inside a JS string");
  const parsed = new Function(`return [${entry}]`)()[0];
  assertEquals(
    parsed.summary,
    "Built on Firefox 162.0  with its security fixes",
  );
  assertEquals(parsed.points, [
    "Import: first line second line",
    "Sidebar: one two",
  ]);
});

Deno.test("security release: a security commit, the tag message or a new Firefox", () => {
  const plain = { subjects: SUBJECTS, runtime: "", firefoxChanged: false };
  assertEquals(securityReasons(plain), []);
  assertEquals(securityReasons(plain, "Hune 1.1.0\n\nsecurity: false\n"), []);
  assertEquals(securityReasons(plain, "a security: true in a sentence"), []);
  assertEquals(securityReasons(plain, "Hune 1.0.1\n\nSecurity: true\n"), [
    "tag message says security: true",
  ]);
  assertEquals(
    securityReasons({
      ...plain,
      subjects: [...SUBJECTS, "security: refuse a replayed manifest (#61)"],
    }),
    ["security commit: security: refuse a replayed manifest (#61)"],
  );
  const runtime = runtimeLine(
    runtimeOf(LOCK("161.0.1")),
    runtimeOf(LOCK("161.0.2")),
  );
  assertEquals(
    securityReasons({ ...plain, runtime, firefoxChanged: true }),
    [runtime],
  );
  // The first release: no commit list, its runtime is not a bump.
  assertEquals(
    securityReasons({ subjects: null, runtime, firefoxChanged: false }),
    [],
  );
});
