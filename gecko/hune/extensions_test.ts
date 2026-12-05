// SPDX-License-Identifier: MPL-2.0
//
// hune://extensions: the logic of hune/chrome/pages/extensions-model.js
// (design/refonte/PLAN.md, T6), and the page's static shape.

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import * as path from "@std/path";

const PAGES = path.join(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "chrome",
  "pages",
);
const read = (f: string) =>
  Deno.readTextFileSync(path.join(PAGES, f)).replaceAll("\r\n", "\n");

interface Model {
  listed(a: Record<string, unknown>): boolean;
  sorted(a: { name: string; userDisabled: boolean }[]): { name: string }[];
  widgetId(id: string): string;
  asksAllSites(o: string[]): boolean;
  siteAccess(o: string[]): string;
  siteAccessChange(
    o: string[],
    a: string,
  ): { permissions: string[]; origins: string[]; grant: boolean };
  allowedInPrivate(p?: string[]): boolean;
  isMod(n: string): boolean;
  disabledMods(p: string): string[];
  count(n: number, t: (s: string) => string): string;
}

async function model(): Promise<Model> {
  await import(path.toFileUrl(path.join(PAGES, "extensions-model.js")).href);
  return (globalThis as unknown as { HuneExtModel: Model }).HuneExtModel;
}

Deno.test("CA-01 : only real extensions are listed, uBlock Origin included", async () => {
  const m = await model();
  const ext = { type: "extension", hidden: false, isSystem: false };
  assert(m.listed({ ...ext, id: "uBlock0@raymondhill.net" }));
  assert(!m.listed({ ...ext, type: "theme" }));
  assert(!m.listed({ ...ext, type: "dictionary" }));
  assert(!m.listed({ ...ext, hidden: true }));
  assert(!m.listed({ ...ext, isSystem: true }));
  assert(!m.listed({ ...ext, isBuiltin: true }));
});

Deno.test("CA-01 : enabled extensions come first, then by name", async () => {
  const m = await model();
  const names = m.sorted([
    { name: "SponsorBlock", userDisabled: true },
    { name: "uBlock Origin", userDisabled: false },
    { name: "Dark Reader", userDisabled: false },
  ]).map((a) => a.name);
  assertEquals(names, ["Dark Reader", "uBlock Origin", "SponsorBlock"]);
});

Deno.test("CA-01 : the pin button is the one Firefox makes for the extension", async () => {
  const m = await model();
  assertEquals(
    m.widgetId("uBlock0@raymondhill.net"),
    "ublock0_raymondhill_net-browser-action",
  );
  assertEquals(m.widgetId("{abc-123}"), "_abc-123_-browser-action");
});

Deno.test("CA-01 : site access is offered for every-site extensions only", async () => {
  const m = await model();
  assert(m.asksAllSites(["<all_urls>"]));
  assert(m.asksAllSites(["https://*/*"]));
  assert(!m.asksAllSites(["https://example.org/*"]));
  assert(!m.asksAllSites([]));
  assertEquals(m.siteAccess(["<all_urls>"]), "all");
  assertEquals(m.siteAccess([]), "click");
  assertEquals(m.siteAccess(["https://example.org/*"]), "click");
  assertEquals(
    m.siteAccessChange(["<all_urls>", "https://a.org/*"], "click"),
    { permissions: [], origins: ["<all_urls>"], grant: false },
  );
  assertEquals(m.siteAccessChange(["<all_urls>"], "all").grant, true);
});

Deno.test("CA-01 : private windows follow the extension's permission", async () => {
  const m = await model();
  assert(m.allowedInPrivate(["internal:privateBrowsingAllowed"]));
  assert(!m.allowedInPrivate(["tabs"]));
  assert(!m.allowedInPrivate());
});

Deno.test("CA-01 : mods are .css files, user scripts are left alone", async () => {
  const m = await model();
  assert(m.isMod("quiet-tabs.css"));
  assert(m.isMod("Mine.CSS"));
  assert(!m.isMod("script.uc.css"));
  assert(!m.isMod("readme.txt"));
  assertEquals(
    m.disabledMods(encodeURIComponent("a.css|b.css")),
    ["a.css", "b.css"],
  );
  assertEquals(m.disabledMods(""), []);
  assertEquals(m.disabledMods("%E0%A4%A"), []);
});

Deno.test("CA-01 : the count reads naturally", async () => {
  const m = await model();
  const t = (s: string) => s;
  assertEquals(m.count(1, t), "1 extension");
  assertEquals(m.count(3, t), "3 extensions");
});

Deno.test("CA-01 : the extensions page loads its model and offers the actions", () => {
  const html = read("extensions.html");
  assertStringIncludes(html, 'class="ui"');
  assertStringIncludes(html, "extensions-model.js");
  assertStringIncludes(html, "extensions.css");
  const js = read("extensions.js");
  for (
    const needle of [
      "AddonManager",
      ".enable(",
      ".disable(",
      ".uninstall(",
      "ExtensionPermissions",
      "CustomizableUI",
      "addons.mozilla.org",
      "hune-mods",
    ]
  ) assertStringIncludes(js, needle);
});
