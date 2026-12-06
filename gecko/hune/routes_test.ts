// SPDX-License-Identifier: MPL-2.0
//
// The route table of the redesign (design/refonte/PLAN.md, T0): every
// hune:// address, the about: page it opens, the address the bar shows, and
// the Firefox pages that redirect to Hune's (browser-features/chrome/
// common/hune-pages/url.ts). The same table registers the page files at
// startup and drives the new tab's search.
//
//   deno test -A hune/routes_test.ts

import * as path from "@std/path";
import { assert, assertEquals } from "@std/assert";
import {
  HUNE_ADDRESS,
  HUNE_ALIASES,
  HUNE_ROUTES,
  huneAboutPages,
  huneToAbout,
  pageFor,
  shownAddress,
} from "../browser-features/chrome/common/hune-pages/url.ts";

const GECKO = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const read = (p: string) =>
  Deno.readTextFileSync(path.join(GECKO, p)).replaceAll("\r\n", "\n");

/** What each hune:// address opens until the page tasks are done. */
const OPENS: Record<string, string> = {
  settings: "about:settings",
  history: "about:history",
  bookmarks: "about:bookmarks",
  downloads: "about:hune-downloads",
  passwords: "about:hune-passwords",
  extensions: "about:hune-extensions",
  memory: "about:usage",
  config: "about:config",
  test: "about:hune-test",
  newtab: "about:newtab",
  welcome: "about:welcome",
  hub: "about:settings",
};

/** Firefox and Floorp pages that open a Hune page: about: → hune:// name. */
const REDIRECTS: Record<string, string> = {
  "about:preferences": "settings",
  "about:hub": "settings",
  "about:addons": "extensions",
  "about:logins": "passwords",
  "about:downloads": "downloads",
  "about:usage": "memory",
};

Deno.test("CA-02 : each hune:// address opens its page", () => {
  assertEquals(
    Object.keys(OPENS).sort(),
    [...Object.keys(HUNE_ROUTES), ...Object.keys(HUNE_ALIASES)].sort(),
    "every route is listed here",
  );
  for (const [name, about] of Object.entries(OPENS)) {
    assertEquals(huneToAbout(`hune://${name}`), about, name);
    assertEquals(huneToAbout(`hune://${name}/`), about, `${name}/`);
    assertEquals(huneToAbout(`hune:${name}`), about, `hune:${name}`);
  }
  assertEquals(
    huneToAbout("hune://settings/privacy"),
    "about:settings#privacy",
  );
  assertEquals(
    huneToAbout("HUNE://Settings/Privacy/"),
    "about:settings#privacy",
  );
  assertEquals(huneToAbout("hune://settings#search"), "about:settings#search");
  assertEquals(
    huneToAbout("hune://config?filter=hune.ui"),
    "about:config?filter=hune.ui",
  );
  assertEquals(
    huneToAbout("hune://welcome?step=import"),
    "about:welcome?step=import",
  );
  assertEquals(huneToAbout("hune://nope"), null);
  assertEquals(huneToAbout("hune://constructor"), null);
  assertEquals(huneToAbout("hune settings"), null);
});

Deno.test("CA-02 : the address bar keeps the hune:// address", () => {
  for (const [name, r] of Object.entries(HUNE_ROUTES)) {
    const shown = shownAddress(pageFor(name));
    assertEquals(shown, r.hidden ? null : `hune://${name}`, name);
    if (!r.hidden) {
      assertEquals(shownAddress(r.about), `hune://${name}`, r.about);
    }
  }
  // Sections and queries stay in the shown address, and round-trip.
  for (
    const typed of [
      "hune://settings/privacy",
      "hune://settings/appearance",
      "hune://config?filter=hune.ui",
      "hune://history",
    ]
  ) {
    assertEquals(shownAddress(huneToAbout(typed)!), typed, typed);
  }
  assertEquals(shownAddress("about:newtab"), null, "the new tab stays empty");
  assertEquals(
    shownAddress("about:memory"),
    null,
    "Firefox's own about:memory",
  );
  assertEquals(shownAddress("https://example.org/"), null);
});

Deno.test("CA-02 : each redirect leads to its Hune page", () => {
  for (const [about, name] of Object.entries(REDIRECTS)) {
    const r = HUNE_ROUTES[name];
    const listed = r.about === about || r.until === about ||
      (r.redirects ?? []).includes(about) ||
      Object.hasOwn(r.pending ?? {}, about);
    assert(listed, `${about} is in the ${name} route`);
  }
  // Live today: the hub, the memory page, the downloads and passwords pages
  // (T5), and the Firefox pages that stand in for the others until their task.
  assertEquals(shownAddress("about:hub"), "hune://settings");
  assertEquals(shownAddress("about:usage"), "hune://memory");
  assertEquals(shownAddress("about:logins"), "hune://passwords");
  assertEquals(shownAddress("about:addons"), "hune://extensions");
  assertEquals(shownAddress("about:downloads"), "hune://downloads");
  // Waiting for their task: about:preferences stays Firefox's for now.
  assertEquals(HUNE_ROUTES.settings.pending, { "about:preferences": "T4" });
  assertEquals(HUNE_ROUTES.downloads.redirects, ["about:downloads"]);
  assertEquals(HUNE_ROUTES.passwords.redirects, ["about:logins"]);
  assertEquals(HUNE_ROUTES.downloads.pending, undefined, "T5 is done");
  assertEquals(HUNE_ROUTES.passwords.until, undefined, "T5 is done");
  assertEquals(HUNE_ROUTES.extensions.redirects, ["about:addons"]);
  assertEquals(shownAddress("about:preferences"), null);
  assert(!("preferences" in huneAboutPages()), "not registered yet");
  assertEquals(huneAboutPages().logins, "passwords.html");
  assertEquals(huneAboutPages().downloads, "downloads.html");

  // What a task gets when it switches its redirects on.
  const settings = HUNE_ROUTES.settings;
  const passwords = HUNE_ROUTES.passwords;
  const saved = {
    s: settings.redirects,
    p: passwords.redirects,
    u: passwords.until,
  };
  try {
    settings.redirects = [...(settings.redirects ?? []), "about:preferences"];
    passwords.redirects = ["about:logins"];
    passwords.until = undefined;
    assertEquals(shownAddress("about:preferences"), "hune://settings");
    assertEquals(
      shownAddress("about:preferences#privacy-permissions"),
      "hune://settings/privacy",
    );
    assertEquals(
      shownAddress("about:preferences#paneGeneral"),
      "hune://settings/general",
    );
    assertEquals(
      shownAddress("about:preferences#home"),
      "hune://settings/general",
    );
    assertEquals(
      shownAddress("about:preferences#search"),
      "hune://settings/search",
    );
    assertEquals(shownAddress("about:logins"), "hune://passwords");
    assertEquals(huneToAbout("hune://passwords"), "about:hune-passwords");
    const pages = huneAboutPages();
    assertEquals(pages.preferences, "settings.html");
    assertEquals(pages.logins, "passwords.html");
  } finally {
    settings.redirects = saved.s;
    passwords.redirects = saved.p;
    passwords.until = saved.u;
  }
});

Deno.test("CA-02 : every Hune page file exists and is registered at startup", () => {
  const pages = huneAboutPages();
  assertEquals(pages, {
    settings: "settings.html",
    hub: "settings.html",
    history: "history.html",
    bookmarks: "bookmarks.html",
    "hune-downloads": "downloads.html",
    downloads: "downloads.html",
    "hune-passwords": "passwords.html",
    logins: "passwords.html",
    "hune-extensions": "extensions.html",
    addons: "extensions.html",
    usage: "memory.html",
    "hune-test": "hune-test.html",
  });
  for (const file of new Set(Object.values(pages))) {
    const html = read(`hune/chrome/pages/${file}`);
    assert(html.startsWith("<!doctype html>"), file);
  }
  const startup = read(
    "browser-features/modules/modules/NoranekoStartup.sys.mts",
  );
  assert(
    startup.includes("huneAboutPages()"),
    "NoranekoStartup registers them",
  );
});

Deno.test("CA-02 : the new tab's search uses the same routes", () => {
  const js = read("hune/chrome/pages/newtab.js");
  const table = /const HUNE_PAGES = \{([^}]*)\};/.exec(js)?.[1] ?? "";
  const pages = Object.fromEntries(
    [...table.matchAll(/(\w+): "([^"]+)"/g)].map((m) => [m[1], m[2]]),
  );
  assertEquals(pages, OPENS);
  assert(js.includes(HUNE_ADDRESS.source), "same address pattern");
});
