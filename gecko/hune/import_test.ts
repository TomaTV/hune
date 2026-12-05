// SPDX-License-Identifier: MPL-2.0
//
// Tests of the importer (hune/chrome/modules/HuneImportCore.mjs, the very
// file Hune loads, and pages/import.js): history limited and chunked,
// passwords never asking for a file on their own, extensions of
// Firefox-family and Chromium profiles. Every fixture is made by hand: no
// real profile is read.
//
//   deno test -A hune/import_test.ts

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import * as path from "@std/path";
import {
  amoApiUrl,
  amoPackageUrl,
  chromiumExtensionName,
  createPasswordStep,
  firefoxExtensions,
  HISTORY_DAYS_DEFAULT,
  HISTORY_PAGE_ROWS,
  importHistory,
  MAX_VISITS_PER_PAGE,
  uniqueNames,
} from "./chrome/modules/HuneImportCore.mjs";

const NOW = Date.UTC(2026, 11, 5, 12);
const DAY = 864e5;
const TRANSITIONS = { all: { LINK: 1, TYPED: 2 }, link: 1 };

interface Row {
  url: string;
  title: string;
  date: number;
  type: number;
}

/** `n` visits spread evenly over `spanDays`, newest first, hand-made. */
function visits(n: number, spanDays: number, pages = n): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) {
    const ms = NOW - (i / n) * spanDays * DAY;
    rows.push({
      url: `https://site${i % pages}.example/page`,
      title: `Page ${i % pages}`,
      date: ms * 1000,
      type: i % 2 ? 1 : 2,
    });
  }
  return rows;
}

/** The history table as a source would answer it. */
function source(rows: Row[]) {
  return (since: number, before: number, limit: number) =>
    Promise.resolve(
      rows.filter((r) => r.date > since && r.date < before).slice(0, limit),
    );
}

function sink() {
  const pages: Array<{ url: string; visits: unknown[] }> = [];
  return {
    pages,
    insertMany: (batch: typeof pages) => {
      pages.push(...batch);
      return Promise.resolve();
    },
    insert: (page: (typeof pages)[number]) => {
      pages.push(page);
      return Promise.resolve();
    },
  };
}

const noYield = () => Promise.resolve();

Deno.test("CA-01 : history is limited to 90 days by default", async () => {
  assertEquals(HISTORY_DAYS_DEFAULT, 90);
  // One visit a day for 400 days: 90 of them are recent enough.
  const rows = visits(400, 400);
  const out = sink();
  const added = await importHistory({
    now: NOW,
    fetchRows: source(rows),
    ...out,
    transitions: TRANSITIONS,
    yieldNow: noYield,
  });
  assertEquals(added, 90);
  const oldest = Math.min(
    ...out.pages.flatMap((p) =>
      (p.visits as Array<{ date: Date }>).map((v) => v.date.getTime())
    ),
  );
  assert(oldest > NOW - 90 * DAY - 1000);
});

Deno.test("CA-01 : choosing everything imports all of it", async () => {
  const rows = visits(400, 400);
  const out = sink();
  const added = await importHistory({
    days: null,
    now: NOW,
    fetchRows: source(rows),
    ...out,
    transitions: TRANSITIONS,
    yieldNow: noYield,
  });
  assertEquals(added, 400);
});

Deno.test("CA-01 : many visits of a page keep at most 20, across chunks", async () => {
  const rows = visits(HISTORY_PAGE_ROWS * 3, 80, 1);
  const out = sink();
  await importHistory({
    now: NOW,
    fetchRows: source(rows),
    ...out,
    transitions: TRANSITIONS,
    yieldNow: noYield,
  });
  const total = out.pages.reduce((n, p) => n + p.visits.length, 0);
  assertEquals(total, MAX_VISITS_PER_PAGE);
});

Deno.test("CA-01 : bad addresses and unknown visit types are handled", async () => {
  const rows: Row[] = [
    { url: "javascript:alert(1)", title: "x", date: NOW * 1000 - 5, type: 1 },
    { url: "https://ok.example/", title: "ok", date: NOW * 1000 - 4, type: 99 },
    { url: "not a url", title: "x", date: NOW * 1000 - 3, type: 1 },
  ];
  const out = sink();
  const added = await importHistory({
    now: NOW,
    fetchRows: source(rows),
    ...out,
    transitions: TRANSITIONS,
    yieldNow: noYield,
  });
  assertEquals(added, 1);
  assertEquals(
    (out.pages[0].visits[0] as { transition: number }).transition,
    1,
  );
});

Deno.test("CA-01 : a rejected batch falls back to one page at a time", async () => {
  const rows = visits(10, 10);
  const kept: string[] = [];
  const added = await importHistory({
    now: NOW,
    fetchRows: source(rows),
    transitions: TRANSITIONS,
    yieldNow: noYield,
    insertMany: () => Promise.reject(new Error("one bad page")),
    insert: (page: { url: string }) => {
      if (page.url.includes("site3.")) return Promise.reject(new Error("bad"));
      kept.push(page.url);
      return Promise.resolve();
    },
  });
  assertEquals(added, 9);
  assertEquals(kept.length, 9);
});

Deno.test("CA-01 : the import runs in chunks and gives the thread back", async () => {
  const rows = visits(100_000, 80, 20_000);
  const out = sink();
  let yields = 0;
  let longest = 0;
  let last = performance.now();
  const progress: number[] = [];
  await importHistory({
    now: NOW,
    fetchRows: source(rows),
    ...out,
    transitions: TRANSITIONS,
    yieldNow: () => {
      const n = performance.now();
      longest = Math.max(longest, n - last);
      yields++;
      return new Promise((r) =>
        setTimeout(() => {
          last = performance.now();
          r(undefined);
        }, 0)
      );
    },
    onProgress: (n: number) => progress.push(n),
  });
  // A step is a batch of 500 pages or a page of 4,000 rows: never one block.
  assert(yields >= 40, `only ${yields} hand-backs`);
  assert(longest < 250, `a step blocked for ${longest.toFixed(0)} ms`);
  assertEquals(progress.at(-1), 20_000);
  assert(progress.every((n, i) => i === 0 || n >= progress[i - 1]));
  console.log(
    `[import] 100,000 entries: ${yields} hand-backs, longest step ${
      longest.toFixed(1)
    } ms (JS side only)`,
  );
});

/**
 * The importer before this change, as it was: 180 days, up to 200,000 rows
 * read at once, one single pass, every row of the source held in memory,
 * no hand-back.
 */
async function importHistoryBefore(rows: Row[]) {
  const since = (NOW - 180 * DAY) * 1000;
  const all = rows.filter((r) => r.date > since).slice(0, 200_000);
  const pages = new Map<string, { url: string; visits: unknown[] }>();
  for (const r of all) {
    let page = pages.get(r.url);
    if (!page) {
      page = { url: r.url, visits: [] };
      pages.set(r.url, page);
    }
    if (page.visits.length >= 20) continue;
    page.visits.push({
      date: new Date(Math.floor(r.date / 1000)),
      transition: 1,
    });
  }
  const list = [...pages.values()];
  const out = sink();
  for (let i = 0; i < list.length; i += 500) {
    await out.insertMany(list.slice(i, i + 500));
  }
  return out.pages.length;
}

Deno.test("CA-01 : measured, 100,000 hand-made entries, before and after", async () => {
  // 100,000 visits over 400 days, 30,000 different pages.
  const rows = visits(100_000, 400, 30_000);
  let t = performance.now();
  const before = await importHistoryBefore(rows);
  const beforeMs = performance.now() - t;
  t = performance.now();
  const out = sink();
  const after = await importHistory({
    now: NOW,
    fetchRows: source(rows),
    ...out,
    transitions: TRANSITIONS,
    yieldNow: noYield,
  });
  const afterMs = performance.now() - t;
  const everything = await importHistory({
    days: null,
    now: NOW,
    fetchRows: source(rows),
    ...sink(),
    transitions: TRANSITIONS,
    yieldNow: noYield,
  });
  assertNotEquals(before, 0);
  assert(after < before, "90 days brings fewer pages than 180 days");
  assert(everything >= before);
  console.log(
    `[import] 100,000 hand-made entries (400 days), JS side with an instant fake store: before ${
      beforeMs.toFixed(0)
    } ms for ${before} pages (180 days, one block); after ${
      afterMs.toFixed(0)
    } ms for ${after} pages (90 days, chunks); everything ${everything} pages`,
  );
});

Deno.test("CA-02 : the passwords step opens no file picker on its own", async () => {
  let picked = 0;
  const events: Array<[string, unknown, unknown]> = [];
  const step = createPasswordStep({
    pick: () => {
      picked++;
      return Promise.resolve(null);
    },
    importCsv: () => Promise.resolve({ added: 0, updated: 0 }),
    report: (k: string, s: unknown, d: unknown) => events.push([k, s, d]),
    text: { skipped: "Skipped", unreadable: "Unreadable" },
  });
  assertEquals(picked, 0);
  assertEquals(events, [["passwords", "skipped", "Skipped"]]);
  // Nothing is chosen when the user clicks: still skipped, not an error.
  assertEquals(await step.choose(), null);
  assertEquals(picked, 1);
  assertEquals(events.at(-1), ["passwords", "skipped", "Skipped"]);
  assert(events.every(([, state]) => state !== false));
});

Deno.test("CA-02 : a chosen file is imported; an unreadable one is an error", async () => {
  const events: Array<[string, unknown, unknown]> = [];
  const ok = createPasswordStep({
    pick: () => Promise.resolve("C:\\fixture\\pw.csv"),
    importCsv: () => Promise.resolve({ added: 3, updated: 1 }),
    report: (k: string, s: unknown, d: unknown) => events.push([k, s, d]),
    text: { skipped: "Skipped", unreadable: "Unreadable" },
  });
  const r = await ok.choose();
  assertEquals(r, { path: "C:\\fixture\\pw.csv", added: 3, updated: 1 });
  assertEquals(events.at(-1), ["passwords", true, 4]);

  const bad = createPasswordStep({
    pick: () => Promise.resolve("C:\\fixture\\bad.csv"),
    importCsv: () => Promise.reject(new Error("no")),
    report: (k: string, s: unknown, d: unknown) => events.push([k, s, d]),
    text: { skipped: "Skipped", unreadable: "Unreadable" },
  });
  assertEquals(await bad.choose(), null);
  assertEquals(events.at(-1), ["passwords", false, "Unreadable"]);
});

Deno.test("CA-02 : the importer asks for the file only from a button click", () => {
  const src = Deno.readTextFileSync(
    path.join(
      path.dirname(path.fromFileUrl(import.meta.url)),
      "chrome",
      "pages",
      "import.js",
    ),
  );
  // The "Import" button handler, up to the end of the detail drawing.
  const start = src.indexOf('go.addEventListener("click"');
  const goHandler = src.slice(start, src.indexOf("if (sources.length === 1)"));
  // The picker is only reached through `step.choose()`, called by the
  // "Choose the passwords file" button.
  const calls = [
    ...goHandler.matchAll(
      /pickPasswordFile\(|importPasswordFile\(|pickFile\(/g,
    ),
  ];
  assertEquals(calls.length, 1, "one reference: the step's pick option");
  assert(
    /pick: \(\) => pickPasswordFile\(win\)/.test(goHandler),
    "the picker is only the step's option",
  );
  assert(/choose\.addEventListener\("click"/.test(goHandler));
  assert(!goHandler.includes('"No file chosen"'));
  // The "skipped" state has a style of its own, not the red of a failure.
  const css = Deno.readTextFileSync(
    path.join(
      path.dirname(path.fromFileUrl(import.meta.url)),
      "chrome",
      "pages",
      "import.css",
    ),
  );
  assert(/\[data-state="skipped"\]/.test(css));
});

Deno.test("CA-03 : lists the extensions of a hand-made Firefox-family profile", () => {
  const profile = JSON.stringify({
    schemaVersion: 36,
    addons: [
      {
        id: "uBlock0@raymondhill.net",
        type: "extension",
        location: "app-profile",
        defaultLocale: { name: "uBlock Origin" },
      },
      {
        id: "{446900e4-71c2-419f-a6a7-df9c091e268b}",
        type: "extension",
        location: "app-profile",
        defaultLocale: { name: "Bitwarden" },
      },
      {
        id: "dark@theme",
        type: "theme",
        location: "app-profile",
        defaultLocale: { name: "Dark" },
      },
      {
        id: "pip@mozilla.org",
        type: "extension",
        location: "app-builtin",
        defaultLocale: { name: "Picture" },
      },
      {
        id: "off@x",
        type: "extension",
        location: "app-profile",
        userDisabled: true,
        defaultLocale: { name: "Off" },
      },
      {
        id: "hidden@x",
        type: "extension",
        location: "app-profile",
        hidden: true,
        defaultLocale: { name: "Hidden" },
      },
      {
        id: "dup@x",
        type: "extension",
        location: "app-profile",
        defaultLocale: { name: "Dup" },
      },
      {
        id: "dup@x",
        type: "extension",
        location: "app-profile",
        defaultLocale: { name: "Dup" },
      },
    ],
  });
  assertEquals(firefoxExtensions(profile), [
    { id: "{446900e4-71c2-419f-a6a7-df9c091e268b}", name: "Bitwarden" },
    { id: "dup@x", name: "Dup" },
    { id: "uBlock0@raymondhill.net", name: "uBlock Origin" },
  ]);
  assertEquals(firefoxExtensions("not json"), []);
  assertEquals(firefoxExtensions("{}"), []);
});

Deno.test("CA-03 : an install comes only from addons.mozilla.org", () => {
  assertEquals(
    amoApiUrl("uBlock0@raymondhill.net"),
    "https://addons.mozilla.org/api/v5/addons/addon/uBlock0%40raymondhill.net/",
  );
  const good = {
    current_version: {
      file: {
        url: "https://addons.mozilla.org/firefox/downloads/file/1/x.xpi",
      },
    },
  };
  assertEquals(
    amoPackageUrl(good),
    "https://addons.mozilla.org/firefox/downloads/file/1/x.xpi",
  );
  for (
    const url of [
      "http://addons.mozilla.org/x.xpi",
      "https://evil.example/x.xpi",
      "https://addons.mozilla.org.evil.example/x.xpi",
      "file:///C:/x.xpi",
    ]
  ) {
    assertEquals(amoPackageUrl({ current_version: { file: { url } } }), null);
  }
  assertEquals(amoPackageUrl({}), null);
});

Deno.test("CA-03 : Chromium extensions are listed by name only", () => {
  assertEquals(
    chromiumExtensionName({ name: "Dark Reader" }, null),
    "Dark Reader",
  );
  assertEquals(
    chromiumExtensionName(
      { name: "__MSG_appName__" },
      { appname: { message: "Grammar helper" } },
    ),
    "Grammar helper",
  );
  assertEquals(chromiumExtensionName({ name: "__MSG_appName__" }, null), null);
  assertEquals(chromiumExtensionName({ name: "T", theme: {} }, null), null);
  assertEquals(chromiumExtensionName(null, null), null);
  assertEquals(uniqueNames(["b", "a", null, "b"]), ["a", "b"]);
});

Deno.test("CA-03 : the install offer, the history choice and the extension names have their styles", () => {
  const dir = path.join(
    path.dirname(path.fromFileUrl(import.meta.url)),
    "chrome",
    "pages",
  );
  const css = Deno.readTextFileSync(path.join(dir, "import.css"));
  const js = Deno.readTextFileSync(path.join(dir, "import.js"));
  for (
    const cls of [
      "imp-ext",
      "imp-ext-list",
      "imp-ext-item",
      "imp-ext-name",
      "imp-history",
      "imp-password",
    ]
  ) {
    assert(css.includes("." + cls), `${cls} has no style`);
    assert(js.includes(`"${cls}"`), `${cls} is not drawn`);
  }
  // No colour of its own: the importer uses the page's tokens.
  assert(js.includes("HuneImportExtensions"));
  // A system module has no setTimeout: the page gives the timer.
  assert(js.includes("yieldNow: () => new Promise((r) => setTimeout(r, 0))"));
});
