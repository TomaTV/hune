// SPDX-License-Identifier: MPL-2.0
//
// Static checks of Hune's own pages (hune/chrome/pages).

import { assertEquals } from "@std/assert";
import * as path from "@std/path";

const PAGES = path.join(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "chrome",
  "pages",
);

/** The page's stylesheets, with the files they @import. */
function cssOf(html: string): string {
  const seen = new Set<string>();
  const read = (name: string): string => {
    if (seen.has(name)) return "";
    seen.add(name);
    let css: string;
    try {
      css = Deno.readTextFileSync(path.join(PAGES, name));
    } catch {
      return "";
    }
    const imports = [...css.matchAll(/@import\s+(?:url\()?["']?([^"')]+)/g)]
      .map((m) => read(path.basename(m[1])));
    return imports.join("\n") + "\n" + css;
  };
  return [
    ...html.matchAll(/href="chrome:\/\/hune-pages\/content\/([^"]+\.css)"/g),
  ]
    .map((m) => read(m[1])).join("\n");
}

/**
 * Elements written with `hidden` whose class sets `display` in the page's
 * CSS: the class rule wins over the browser's `[hidden] { display: none }`,
 * so the element shows unless a `.class[hidden]` rule hides it again.
 */
export function hiddenButShown(html: string, css: string): string[] {
  const rules = [
    ...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(
      /([^{}]+)\{([^}]*)\}/g,
    ),
  ].map((m) => ({ selector: m[1].trim(), body: m[2] }));
  const shown: string[] = [];
  for (const m of html.matchAll(/<([a-z]+)\b([^>]*)>/g)) {
    const tag = m[1];
    const attrs = m[2];
    if (!/\shidden(\s|$|=)/.test(attrs)) continue;
    const classes = /class="([^"]+)"/.exec(attrs)?.[1].split(/\s+/) ?? [];
    // The last compound of a selector names the element: its tag, if any,
    // and every class must be the element's own.
    const matches = (selector: string): boolean => {
      const last = selector.trim().split(/[\s>+~]+/).pop() ?? "";
      if (/[\[:]/.test(last)) return false;
      const t = /^[a-z]+/.exec(last)?.[0];
      const cls = [...last.matchAll(/\.([\w-]+)/g)].map((c) => c[1]);
      return cls.length > 0 && (!t || t === tag) &&
        cls.every((c) => classes.includes(c));
    };
    for (const cls of classes) {
      const sets = rules.some((r) =>
        r.selector.split(",").some((s) =>
          matches(s) && new RegExp(`\\.${cls}(?![\\w-])`).test(s)
        ) &&
        /(^|;|\s)display\s*:\s*(?!none)/.test(r.body)
      );
      const hides = rules.some((r) =>
        r.selector.split(",").some((s) =>
          new RegExp(`\\.${cls}\\[hidden\\]|^\\[hidden\\]$`).test(s.trim())
        ) && /display\s*:\s*none/.test(r.body)
      );
      if (sets && !hides) {
        const id = /id="([^"]+)"/.exec(attrs)?.[1];
        shown.push(`${m[1]}${id ? "#" + id : ""}.${cls}`);
      }
    }
  }
  return shown;
}

Deno.test("CA-02 : an element written hidden in a page stays hidden", () => {
  const found: string[] = [];
  for (const entry of Deno.readDirSync(PAGES)) {
    if (!entry.name.endsWith(".html")) continue;
    const html = Deno.readTextFileSync(path.join(PAGES, entry.name));
    for (const e of hiddenButShown(html, cssOf(html))) {
      found.push(`${entry.name}: ${e}`);
    }
  }
  assertEquals(found, []);
});

Deno.test("CA-02 : a page script writes no size unit outside the locales", () => {
  // "648 MB" stayed English on the French memory page (Mo).
  const found: string[] = [];
  for (const entry of Deno.readDirSync(PAGES)) {
    if (!entry.name.endsWith(".js")) continue;
    const js = Deno.readTextFileSync(path.join(PAGES, entry.name));
    for (const line of js.split("\n")) {
      // A unit passed to t() is translated (locales/*.js "MB", "GB").
      if (/\bt\(/.test(line)) continue;
      for (const m of line.matchAll(/["'`]\s?[KMGT]B["'`]/g)) {
        found.push(`${entry.name}: ${m[0]}`);
      }
    }
  }
  assertEquals(found, []);
});

Deno.test("CA-02 : the check sees a class display beating hidden", () => {
  const html = '<div id="box" class="row" hidden></div>';
  assertEquals(hiddenButShown(html, ".row { display: flex; }"), [
    "div#box.row",
  ]);
  assertEquals(
    hiddenButShown(
      html,
      ".row { display: flex; }\n.row[hidden] { display: none; }",
    ),
    [],
  );
  assertEquals(hiddenButShown(html, ".row { gap: 4px; }"), []);
});
