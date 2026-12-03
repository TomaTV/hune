// SPDX-License-Identifier: MPL-2.0
//
// Tests of the wallpaper logic (hune/chrome/modules/HuneWallpaper.sys.mjs):
// photos.json, the rotation, colours and the weekly pack fetch. Fixtures are
// hand-made.
//
//   deno test -A hune/wallpaper_test.ts

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import {
  inkFor,
  packCheck,
  parsePhotos,
  pickPhoto,
  readColour,
  readGradient,
  refreshPack,
  sessionPhoto,
  WEEK_MS,
} from "./chrome/modules/HuneWallpaper.sys.mjs";

const entry = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  file: `${id}.webp`,
  photographer: "Test Person",
  source: "Test source",
  license: "CC0 1.0",
  creditUrl: `https://example.org/${id}`,
  ...extra,
});
const list = (...ids: string[]) =>
  JSON.stringify({ version: 1, photos: ids.map((id) => entry(id)) });

Deno.test("photos.json: a valid pack is read, trimmed", () => {
  const photos = parsePhotos(
    JSON.stringify({
      version: 1,
      photos: [entry("a", { photographer: "  Ada  " })],
    }),
  );
  assertEquals(photos.length, 1);
  assertEquals(photos[0].photographer, "Ada");
  assertEquals(photos[0].file, "a.webp");
});

Deno.test("photos.json: an empty list is a valid, empty pack", () => {
  assertEquals(parsePhotos('{"version":1,"photos":[]}'), []);
});

Deno.test("photos.json: what is not a pack is refused with a reason", () => {
  assertThrows(() => parsePhotos("{"), Error, "not valid JSON");
  assertThrows(() => parsePhotos("[]"), Error, '"version": 1');
  assertThrows(
    () => parsePhotos('{"version":2,"photos":[]}'),
    Error,
    '"version": 1',
  );
  const one = (extra: Record<string, unknown>) =>
    JSON.stringify({ version: 1, photos: [entry("a", extra)] });
  assertThrows(
    () => parsePhotos(one({ photographer: "" })),
    Error,
    "photographer",
  );
  assertThrows(
    () => parsePhotos(one({ license: undefined })),
    Error,
    "license",
  );
  assertThrows(() => parsePhotos(one({ file: "../a.webp" })), Error, "file");
  assertThrows(() => parsePhotos(one({ file: "sub/a.webp" })), Error, "file");
  assertThrows(() => parsePhotos(one({ file: "a.svg" })), Error, "file");
  assertThrows(() => parsePhotos(one({ file: "photos.json" })), Error, "file");
  assertThrows(
    () => parsePhotos(one({ creditUrl: "http://example.org/a" })),
    Error,
    "https",
  );
  assertThrows(
    () => parsePhotos(one({ creditUrl: "javascript:alert(1)" })),
    Error,
    "https",
  );
  assertThrows(() => parsePhotos(list("a", "a")), Error, "repeated");
});

Deno.test("rotation: never the same photo twice in a row", () => {
  const photos = parsePhotos(list("a", "b", "c"));
  for (const last of ["a", "b", "c"]) {
    for (let r = 0; r < 1; r += 0.05) {
      assert(pickPhoto(photos, last, () => r)?.id !== last);
    }
  }
  // Every other photo can come up.
  const seen = new Set<string>();
  for (let r = 0; r < 1; r += 0.05) {
    seen.add(pickPhoto(photos, "a", () => r)!.id);
  }
  assertEquals([...seen].sort(), ["b", "c"]);
});

Deno.test("rotation: one photo, or none", () => {
  assertEquals(pickPhoto(parsePhotos(list("a")), "a")?.id, "a");
  assertEquals(pickPhoto([], "a"), null);
});

Deno.test("rotation: kept for the session, new at the next launch", () => {
  const photos = parsePhotos(list("a", "b", "c"));
  const first = sessionPhoto(
    photos,
    { session: "", current: "" },
    "s1",
    () => 0,
  );
  assertEquals(first.photo?.id, "a");
  assertEquals(first.state, { session: "s1", current: "a" });
  // Same session, whatever the dice say: same photo.
  const again = sessionPhoto(photos, first.state, "s1", () => 0.99);
  assertEquals(again.photo?.id, "a");
  // Next launch: another photo than the last.
  const next = sessionPhoto(photos, first.state, "s2", () => 0);
  assertEquals(next.photo?.id, "b");
  assertEquals(next.state, { session: "s2", current: "b" });
  // The kept photo left the pack: a new one is picked in the same session.
  const gone = sessionPhoto(
    parsePhotos(list("b", "c")),
    { session: "s1", current: "a" },
    "s1",
    () => 0,
  );
  assertEquals(gone.photo?.id, "b");
  // Empty pack: no photo, state untouched.
  const none = sessionPhoto([], { session: "s1", current: "a" }, "s2");
  assertEquals(none.photo, null);
  assertEquals(none.state, { session: "s1", current: "a" });
});

Deno.test("pack check: off without an https address, then weekly", () => {
  const now = 1_800_000_000_000;
  assertEquals(packCheck({ url: "", lastChecked: 0, now }), "off");
  assertEquals(packCheck({ url: "   ", lastChecked: 0, now }), "off");
  assertEquals(packCheck({ url: "not a url", lastChecked: 0, now }), "off");
  assertEquals(
    packCheck({ url: "http://example.org/photos.json", lastChecked: 0, now }),
    "off",
  );
  const url = "https://example.org/photos.json";
  assertEquals(packCheck({ url, lastChecked: 0, now }), "due");
  assertEquals(
    packCheck({ url, lastChecked: now - WEEK_MS + 1000, now }),
    "fresh",
  );
  assertEquals(packCheck({ url, lastChecked: now - WEEK_MS, now }), "due");
  // A clock set back does not freeze the pack for good.
  assertEquals(packCheck({ url, lastChecked: now + WEEK_MS, now }), "due");
});

type Calls = {
  fetched: string[];
  files: Map<string, Uint8Array>;
  removed: string[];
  checked: number[];
};

function fakePack(
  served: Record<string, string | number>,
  over: Record<string, unknown> = {},
) {
  const calls: Calls = {
    fetched: [],
    files: new Map(),
    removed: [],
    checked: [],
  };
  const deps = {
    url: "https://pack.example.org/v1/photos.json",
    now: 1_800_000_000_000,
    lastChecked: 0,
    fetchFn: (u: string) => {
      calls.fetched.push(u);
      const body = served[u];
      if (body === undefined) {
        return Promise.resolve(new Response("", { status: 404 }));
      }
      if (typeof body === "number") {
        return Promise.resolve(new Response("", { status: body }));
      }
      return Promise.resolve(new Response(body));
    },
    listLocal: () => Promise.resolve([...calls.files.keys()]),
    writeFile: (name: string, bytes: Uint8Array) => {
      calls.files.set(name, bytes);
      return Promise.resolve();
    },
    removeFile: (name: string) => {
      calls.files.delete(name);
      calls.removed.push(name);
      return Promise.resolve();
    },
    setChecked: (ms: number) => calls.checked.push(ms),
    ...over,
  };
  return { calls, deps };
}

Deno.test("pack fetch: an empty address makes no request at all", async () => {
  for (const url of ["", "  ", undefined]) {
    const { calls, deps } = fakePack({}, { url });
    const result = await refreshPack(deps);
    assertEquals(result.status, "off");
    assertEquals(calls.fetched, []);
    assertEquals(calls.checked, []);
    assertEquals(calls.files.size, 0);
  }
});

Deno.test("pack fetch: pictures first, then the list; once a week", async () => {
  const base = "https://pack.example.org/v1/";
  const { calls, deps } = fakePack({
    [`${base}photos.json`]: list("a", "b"),
    [`${base}a.webp`]: "AAA",
    [`${base}b.webp`]: "BBB",
  });
  const result = await refreshPack(deps);
  assertEquals(result, { status: "updated", added: 2, removed: 0 });
  assertEquals(calls.fetched, [
    `${base}photos.json`,
    `${base}a.webp`,
    `${base}b.webp`,
  ]);
  assertEquals([...calls.files.keys()], ["a.webp", "b.webp", "photos.json"]);
  assertEquals(calls.checked, [deps.now]);
  // Asked again the same day: nothing is requested.
  const before = calls.fetched.length;
  const again = await refreshPack({ ...deps, lastChecked: deps.now });
  assertEquals(again.status, "fresh");
  assertEquals(calls.fetched.length, before);
});

Deno.test("pack fetch: kept pictures are not fetched again, dropped ones go", async () => {
  const base = "https://pack.example.org/v1/";
  const { calls, deps } = fakePack({
    [`${base}photos.json`]: list("b", "c"),
    [`${base}b.webp`]: "BBB",
    [`${base}c.webp`]: "CCC",
  });
  calls.files.set("a.webp", new Uint8Array([1]));
  calls.files.set("b.webp", new Uint8Array([2]));
  calls.files.set("photos.json", new Uint8Array([3]));
  const result = await refreshPack(deps);
  assertEquals(result, { status: "updated", added: 1, removed: 1 });
  assertEquals(calls.fetched, [`${base}photos.json`, `${base}c.webp`]);
  assertEquals(calls.removed, ["a.webp"]);
});

Deno.test("pack fetch: a failure is an error and leaves the old pack", async () => {
  const base = "https://pack.example.org/v1/";
  const old = new Uint8Array([9]);
  // The list answers, a picture is missing: photos.json is not replaced.
  const missing = fakePack({
    [`${base}photos.json`]: list("a", "b"),
    [`${base}a.webp`]: "AAA",
  });
  missing.calls.files.set("photos.json", old);
  await assertRejects(() => refreshPack(missing.deps), Error, "404");
  assertEquals(missing.calls.files.get("photos.json"), old);
  assertEquals(missing.calls.removed, []);
  // The address itself fails.
  const down = fakePack({ "https://pack.example.org/v1/photos.json": 503 });
  await assertRejects(() => refreshPack(down.deps), Error, "503");
  // The list is not a pack.
  const junk = fakePack({
    "https://pack.example.org/v1/photos.json": "<html>",
  });
  await assertRejects(() => refreshPack(junk.deps), Error, "not valid JSON");
  // The failed attempt still counts, so it is not retried at each launch.
  assertEquals(down.calls.checked, [down.deps.now]);
});

Deno.test("pack fetch: an empty picture is refused", async () => {
  const base = "https://pack.example.org/v1/";
  const { deps } = fakePack({
    [`${base}photos.json`]: list("a"),
    [`${base}a.webp`]: "",
  });
  await assertRejects(() => refreshPack(deps), Error, "empty");
});

Deno.test("colours: tokens, free colours, text that stays readable", () => {
  assertEquals(readColour("rose"), { token: "rose" });
  assertEquals(readColour(""), { token: "base" });
  assertEquals(readColour("nonsense"), { token: "base" });
  assertEquals(readColour("#FBF6EE"), { hex: "#fbf6ee", ink: "day" });
  assertEquals(readColour("#0E0C11"), { hex: "#0e0c11", ink: "night" });
  // Dark text on light colours, light text on dark ones.
  assertEquals(inkFor("#ffffff"), "day");
  assertEquals(inkFor("#f5dad3"), "day");
  assertEquals(inkFor("#000000"), "night");
  assertEquals(inkFor("#1d221b"), "night");
  assertEquals(inkFor("#3a2a6a"), "night");
  assertEquals(inkFor("#f0c060"), "day");
  assertEquals(inkFor("red"), null);
  assertEquals(readGradient("rose"), "rose");
  assertEquals(readGradient("nope"), "dusk");
});
