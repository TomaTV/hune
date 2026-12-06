// SPDX-License-Identifier: MPL-2.0
//
// Regression tests 1 and CA-02, CA-03 of the v0.9 plan: a release has no dev
// address, loose or inside an archive, and the startup script cannot reach
// for one.
//
//   deno test -A hune/devurls_test.ts

import { assertEquals, assertMatch } from "@std/assert";
import * as path from "@std/path";
import { zipSync } from "fflate";
import { ALLOWED, DEV_URL, findDevUrls, notAllowed } from "./devurls.ts";
import {
  clearDevOverride,
  fixRestoredTabs,
  isDevUrl,
  OVERRIDE_PREF,
  register,
  RESTORED,
} from "./chrome/modules/HuneDevUrls.sys.mjs";

const enc = new TextEncoder();

function folder(files: Record<string, Uint8Array | string>): string {
  const dir = Deno.makeTempDirSync({ prefix: "hune-devurls-" });
  for (const [name, data] of Object.entries(files)) {
    const file = path.join(dir, name);
    Deno.mkdirSync(path.dirname(file), { recursive: true });
    Deno.writeFileSync(
      file,
      typeof data === "string" ? enc.encode(data) : data,
    );
  }
  return dir;
}

Deno.test("a clean folder has no dev address", () => {
  const dir = folder({
    "a.js": "const u = 'https://hune.example/';",
    "omni.ja": zipSync({ "chrome/x.js": enc.encode("fetch('chrome://x')") }),
  });
  try {
    assertEquals(findDevUrls(dir), []);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test("found loose, inside a .ja and inside a .ja in a .xpi", () => {
  const inner = zipSync({
    "modules/NoranekoStartup.sys.mjs": enc.encode(
      'x = "http://localhost:5186/"',
    ),
  });
  const dir = folder({
    "noraneko/a.json": '{"u":"http://127.0.0.1:5183/p"}',
    "browser/omni.ja": inner,
    "extensions/e.xpi": zipSync({ "inner.ja": inner }),
    "ok.js": "localhost:8080 and localhost:5",
    "noraneko/resource/actors/test/A.test.mjs": "localhost:5181",
  });
  try {
    const found = findDevUrls(dir);
    assertEquals(found.length, 3);
    assertMatch(found[0], /^browser\/omni\.ja!\/modules\/.*localhost:5186$/);
    assertMatch(
      found[1],
      /^extensions\/e\.xpi!\/inner\.ja!\/.*localhost:5186$/,
    );
    assertMatch(found[2], /^noraneko\/a\.json: 127\.0\.0\.1:5183$/);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test("addresses built at run time are caught too", () => {
  for (
    const code of [
      "`http://localhost:${5183 + offset}/`",
      "'http://127.0.0.1:${port}'",
      "launchDevPort.httpOrigin('newtab', '/')",
      "const p = launchDevPorts();",
    ]
  ) {
    assertEquals(DEV_URL.test(code), true, code);
  }
  assertEquals(DEV_URL.test("fetch(`http://${host}:${port}/`)"), false);
});

Deno.test("the OS server's own address is allowed once, in its file only", () => {
  const server = "noraneko/resource/modules/os-server/server.sys.mjs";
  const line = "log(`listening on 127.0.0.1:${server.port}`);";
  const dir = folder({
    [server]: line,
    "browser/omni.ja": zipSync({
      [server]: enc.encode(line),
      "noraneko/resource/modules/Other.sys.mjs": enc.encode(line),
    }),
    "twice/noraneko/resource/modules/os-server/server.sys.mjs":
      `${line}\n${line}`,
    "dev/noraneko/resource/modules/os-server/server.sys.mjs":
      `${line}\nfetch("http://localhost:5186/")`,
  });
  try {
    assertEquals(findDevUrls(dir), [
      "browser/omni.ja!/noraneko/resource/modules/Other.sys.mjs: 127.0.0.1:${",
      "dev/noraneko/resource/modules/os-server/server.sys.mjs: localhost:5186",
      "twice/noraneko/resource/modules/os-server/server.sys.mjs: 127.0.0.1:${",
    ]);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test("every allowed hit has a reason and a count", () => {
  for (const a of ALLOWED) {
    assertEquals(a.count >= 1, true, a.match);
    assertEquals(a.reason.length > 20, true, a.match);
    assertEquals(DEV_URL.test(a.match), true, a.match);
  }
  assertEquals(notAllowed("x.js", ["launchDevPort"]), ["launchDevPort"]);
});

Deno.test("the pattern covers the dev ports and nothing else", () => {
  for (const port of [5173, 5186, 5192]) {
    assertEquals(DEV_URL.test(`http://localhost:${port}/`), true);
  }
  assertEquals(DEV_URL.test("localhost:51234"), false);
  assertEquals(DEV_URL.test("localhost:3000"), false);
});

Deno.test("dev-server addresses are told apart from real ones", () => {
  for (
    const url of [
      "http://localhost:5186/",
      "http://127.0.0.1:5173/x?y=1",
      "https://localhost:5192",
    ]
  ) {
    assertEquals(isDevUrl(url), true, url);
  }
  for (
    const url of [
      "about:newtab",
      "https://example.org/",
      "http://localhost:3000/",
      "http://localhost:51234/",
      "http://localhost:5186.evil.example/",
      "",
      undefined,
    ]
  ) {
    assertEquals(isDevUrl(url), false, String(url));
  }
});

function prefs(initial: Record<string, string>) {
  const values = { ...initial };
  return {
    values,
    getStringPref: (name: string, fallback: string) => values[name] ?? fallback,
    clearUserPref: (name: string) => {
      delete values[name];
    },
  };
}

Deno.test("C9: the new tab override is cleared only when it names a dev server", () => {
  const dev = prefs({ [OVERRIDE_PREF]: "http://localhost:5186/" });
  assertEquals(clearDevOverride(dev), true);
  assertEquals(dev.values, {});
  const own = prefs({ [OVERRIDE_PREF]: "https://my.home.page/" });
  assertEquals(clearDevOverride(own), false);
  assertEquals(own.values[OVERRIDE_PREF], "https://my.home.page/");
  assertEquals(clearDevOverride(prefs({})), false);
});

Deno.test("C9: restored tabs on a dev server go to the new tab page, others stay", () => {
  const tab = (spec: string) => ({ linkedBrowser: { currentURI: { spec } } });
  const windows = [
    {
      gBrowser: { tabs: [tab("http://localhost:5186/"), tab("about:newtab")] },
    },
    {
      gBrowser: {
        tabs: [tab("https://example.org/"), tab("http://127.0.0.1:5173/")],
      },
    },
  ];
  const loaded: string[] = [];
  const n = fixRestoredTabs(
    windows,
    (_win: unknown, t: { linkedBrowser: { currentURI: { spec: string } } }) =>
      loaded.push(t.linkedBrowser.currentURI.spec),
  );
  assertEquals(n, 2);
  assertEquals(loaded, ["http://localhost:5186/", "http://127.0.0.1:5173/"]);
});

Deno.test("C9: at startup the pref is cleared now and the tabs once the session is restored", () => {
  const p = prefs({ [OVERRIDE_PREF]: "http://localhost:5186/" });
  const observers: { observe(): void }[] = [];
  const removed: string[] = [];
  const loaded: string[] = [];
  const windows = [{
    gBrowser: {
      tabs: [{
        linkedBrowser: { currentURI: { spec: "http://localhost:5186/" } },
      }],
    },
  }];
  register(
    {
      prefs: p,
      obs: {
        addObserver: (o: { observe(): void }, topic: string) => {
          assertEquals(topic, RESTORED);
          observers.push(o);
        },
        removeObserver: (_o: unknown, topic: string) => removed.push(topic),
      },
      windows: () => windows,
      load: (
        _w: unknown,
        t: { linkedBrowser: { currentURI: { spec: string } } },
      ) => loaded.push(t.linkedBrowser.currentURI.spec),
    } as unknown as Parameters<typeof register>[0],
  );
  assertEquals(p.values, {});
  assertEquals(loaded, []);
  observers[0].observe();
  assertEquals(loaded, ["http://localhost:5186/"]);
  assertEquals(removed, [RESTORED]);
});
