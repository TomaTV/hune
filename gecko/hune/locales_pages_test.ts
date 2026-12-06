// SPDX-License-Identifier: MPL-2.0

// Every key of the French pages strings (the English text itself is the key)
// must exist in every file of chrome/pages/locales/.

import { assertEquals, assertGreater } from "@std/assert";
import * as path from "@std/path";

const dir = path.fromFileUrl(
  new URL("./chrome/pages/locales/", import.meta.url),
);

function loadLocales(): Record<string, Record<string, string>> {
  const g = globalThis as { HuneLocales?: Record<string, unknown> };
  const locales: Record<string, Record<string, string>> = {};
  for (const entry of Deno.readDirSync(dir)) {
    if (!entry.name.endsWith(".js")) continue;
    const lang = entry.name.slice(0, -3);
    g.HuneLocales = {};
    new Function(Deno.readTextFileSync(path.join(dir, entry.name)))();
    locales[lang] = g.HuneLocales[lang] as Record<string, string>;
  }
  delete g.HuneLocales;
  return locales;
}

Deno.test("every page locale has every key of fr.js", () => {
  const locales = loadLocales();
  const source = Object.keys(locales.fr);
  assertGreater(source.length, 0);
  for (const [lang, strings] of Object.entries(locales)) {
    const missing = source.filter((key) => !(key in strings));
    assertEquals(missing, [], `${lang}.js lacks keys`);
  }
});

Deno.test("CA-02 : a mouse word in a settings shortcut is translated", () => {
  const settings = Deno.readTextFileSync(
    path.join(dir, "..", "settings.js"),
  );
  // "Alt+click", "Ctrl+Alt+wheel": shown as a choice and as <kbd> keys.
  const combos = [
    ...settings.matchAll(/"((?:Ctrl|Alt|Shift)(?:\+[A-Za-z]+)+)"/g),
  ].map((m) => m[1]).filter((c) => /\+[a-z]+$/.test(c));
  assertGreater(combos.length, 0);
  const words = [...new Set(combos.flatMap((c) => c.split("+")))]
    .filter((w) => /^[a-z]+$/.test(w));
  const locales = loadLocales();
  for (const [lang, strings] of Object.entries(locales)) {
    const missing = words.filter((w) => !(w in strings));
    assertEquals(missing, [], `${lang}.js lacks ${missing}`);
  }
  for (
    const combo of [...settings.matchAll(/\["[\w-]+", "([^"]*\+[a-z]+)"\]/g)]
  ) {
    for (const [lang, strings] of Object.entries(locales)) {
      assertEquals(combo[1] in strings, true, `${lang}.js lacks ${combo[1]}`);
    }
  }
});

/** "Ctrl+Shift+O" gives "2+O": modifiers counted, the letter kept. */
function shortcuts(text: string): string[] {
  return [...text.matchAll(/(?:Ctrl|Strg)((?:\+[A-Za-zÀ-ÿ]+)+)/g)]
    .map((m) => m[1].split("+").filter(Boolean))
    .filter((parts) => /^[A-Z]$/.test(parts[parts.length - 1]))
    .map((parts) => `${parts.length - 1}+${parts[parts.length - 1]}`)
    .sort();
}

Deno.test("CA-02 : a translation names the same keyboard shortcut as the English text", () => {
  const locales = loadLocales();
  const wrong: string[] = [];
  for (const [lang, strings] of Object.entries(locales)) {
    for (const [english, translated] of Object.entries(strings)) {
      const want = shortcuts(english);
      if (!want.length) continue;
      if (want.join() !== shortcuts(translated).join()) {
        wrong.push(`${lang}: ${english} -> ${translated}`);
      }
    }
  }
  assertEquals(wrong, []);
});

const BRAND = new Set([
  "Hune",
  "Firefox",
  "Floorp",
  "LibreWolf",
  "Waterfox",
  "Zen",
  "Mozilla Public License 2.0",
  "hune://config",
  "Quad9",
  "Mullvad",
  "Alt",
  "Ctrl",
  "Cmd",
  "Meta",
  "Option",
  "ArrowLeft",
  "ArrowRight",
]);
const SHORTCUT = /^(Ctrl|Alt|Shift)(\+[A-Za-z0-9]+)+$/;
const unesc = (s: string) => s.replace(/\\"/g, '"');

/** Each string a Hune page or feature shows, with the files that use it. */
function sourceStrings(): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const add = (text: string, from: string) => {
    if (!found.has(text)) found.set(text, new Set());
    found.get(text)!.add(from);
  };
  const pages = path.fromFileUrl(new URL("./chrome/pages/", import.meta.url));
  for (const e of Deno.readDirSync(pages)) {
    if (!e.isFile || e.name === "i18n.js" || e.name.startsWith("hune-test")) {
      continue;
    }
    const text = Deno.readTextFileSync(path.join(pages, e.name));
    if (e.name.endsWith(".js")) {
      for (
        const m of text.matchAll(
          /\b(?:HuneI18n\.)?t\(\s*"((?:[^"\\\n]|\\.)*)"/g,
        )
      ) {
        add(unesc(m[1]), e.name);
      }
      const keyed =
        /\b(?:label|hint|lead|title|desc|caption|sub|name|text|empty|placeholder|tip)\s*:\s*"((?:[^"\\\n]|\\.)*)"/g;
      for (const m of text.matchAll(keyed)) {
        const s = unesc(m[1]);
        if (/[A-Za-z]/.test(s) && !/^[a-z0-9_.:-]+$/.test(s)) add(s, e.name);
      }
    } else if (e.name.endsWith(".html")) {
      const markup = text.replace(/<script[\s\S]*?<\/script>/g, "")
        .replace(/<!--[\s\S]*?-->/g, "");
      for (const m of markup.matchAll(/>([^<>]+)</g)) {
        const s = m[1].replace(/\s+/g, " ").trim();
        if (/[A-Za-z]/.test(s) && !/[{}$]/.test(s)) add(s, e.name);
      }
      for (
        const m of markup.matchAll(
          /\s(?:placeholder|aria-label|title)="([^"]+)"/g,
        )
      ) {
        if (!/[{}$]/.test(m[1])) add(m[1], e.name);
      }
    }
  }
  const features = path.fromFileUrl(
    new URL("../browser-features/chrome/common/", import.meta.url),
  );
  addBuiltStrings(found, pages, features);
  const walk = (dir: string) => {
    for (const e of Deno.readDirSync(dir)) {
      const p = path.join(dir, e.name);
      if (e.isDirectory) {
        if (e.name !== "test") walk(p);
      } else if (
        e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") &&
        e.name !== "locale.ts"
      ) {
        const text = Deno.readTextFileSync(p);
        for (
          const m of text.matchAll(
            /\b(?:tr|trCount)\(\s*"((?:[^"\\\n]|\\.)*)"/g,
          )
        ) add(unesc(m[1]), e.name);
        for (
          const m of text.matchAll(
            /\b(?:tr|trCount)\(\s*'((?:[^'\\\n]|\\.)*)'/g,
          )
        ) {
          add(m[1], e.name);
        }
      }
    }
  };
  for (const d of Deno.readDirSync(features)) {
    if (d.isDirectory && d.name.startsWith("hune-")) {
      walk(path.join(features, d.name));
    }
  }
  return found;
}

/**
 * Strings that never sit in a t() call: the label of a choice in an option
 * array (`["left", "On the left"]`, `[0, "Ask each site"]`), a note in a
 * table (`"Brave": "Independent index"`), a `label:` or `button:` field, and
 * a name passed to t() or tr() through a variable. The first version of this
 * test read only literal calls, so these were never checked.
 */
function addBuiltStrings(
  found: Map<string, Set<string>>,
  pages: string,
  features: string,
) {
  const add = (text: string, from: string) => {
    if (!found.has(text)) found.set(text, new Set());
    found.get(text)!.add(from);
  };
  const words = /^[A-Z][^"\\\n]*[a-z][^"\\\n]*$/;
  const pair =
    /\[\s*(?:"[a-z0-9-]*"|-?\d+)\s*,\s*"([A-Z][^"\\\n]*)"\s*(?:,\s*(?:true|false|"[^"\n]*")\s*)?\]/g;
  const fields =
    /\b(?:label|button|note|hint|desc|name)\s*:\s*"([A-Z][^"\\\n]*)"/g;
  const calls =
    /\b(?:ibtn|searchField|field|input|toggle|button)\(\s*(?:"[a-z-]+"\s*,\s*)?"([A-Z][^"\\\n]*)"/g;
  const ternary = /[?:]\s*"([A-Z][^"\\\n]*)"\s*(?=[:)])/g;
  const names = /\[\s*"([A-Z][a-z]+)"\s*,\s*"[a-z]+(?:\.[A-Za-z]+)+"/g;
  const defaults = /[(,]\s*\w+\s*=\s*"([A-Z][a-z]+)"/g;
  const rows = /^\s*"[A-Za-z() ]+":\s*"([A-Z][^"\\\n]*)",?$/gm;
  const tuple = /\[\s*"[A-Za-z ]+"\s*,\s*"#[0-9A-Fa-f]{6}"\s*,\s*"([^"\n]+)"/g;
  const first = /^\s*\["([A-Z][a-z]+)",\s*"#[0-9A-Fa-f]{6}"/gm;
  const scan = (file: string, name: string, kinds: RegExp[]) => {
    const source = Deno.readTextFileSync(file);
    for (const re of kinds) {
      for (const m of source.matchAll(re)) {
        if (words.test(m[1])) add(m[1], name);
      }
    }
  };
  for (const e of Deno.readDirSync(pages)) {
    if (
      !e.isFile || !e.name.endsWith(".js") || e.name === "i18n.js" ||
      e.name.startsWith("hune-test")
    ) continue;
    scan(path.join(pages, e.name), e.name, [
      pair,
      fields,
      tuple,
      first,
      calls,
      names,
      defaults,
      ternary,
    ]);
    if (e.name === "welcome.js") scan(path.join(pages, e.name), e.name, [rows]);
  }
  const walk = (dir: string) => {
    for (const e of Deno.readDirSync(dir)) {
      const p = path.join(dir, e.name);
      if (e.isDirectory) {
        if (e.name !== "test") walk(p);
      } else if (
        e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") &&
        e.name !== "locale.ts" && e.name !== "looks.ts"
      ) {
        scan(p, e.name, [pair, fields]);
        if (e.name === "types.ts") {
          scan(p, e.name, [/^\s+\w+: "([A-Z][^"\n]*)",$/gm]);
        }
      }
    }
  };
  for (const d of Deno.readDirSync(features)) {
    if (d.isDirectory && d.name.startsWith("hune-")) {
      walk(path.join(features, d.name));
    }
  }
}

/** The feature table of hune-theme/locale.ts, read from its source. */
function featureDictionaries(): Record<string, Set<string>> {
  const source = Deno.readTextFileSync(
    path.fromFileUrl(
      new URL(
        "../browser-features/chrome/common/hune-theme/locale.ts",
        import.meta.url,
      ),
    ),
  );
  const dicts: Record<string, Set<string>> = {};
  for (const block of source.matchAll(/^ {2}(\w+): \{([\s\S]*?)^ {2}\},?$/gm)) {
    dicts[block[1]] = new Set(
      [...block[2].matchAll(/^ {4}"((?:[^"\\\n]|\\.)*)":/gm)].map((m) =>
        unesc(m[1])
      ),
    );
  }
  return dicts;
}

Deno.test("CA-01 : every string a Hune page or feature shows has a translation in the 11 locales", () => {
  const locales = loadLocales();
  const dicts = featureDictionaries();
  const missing: string[] = [];
  for (const [text, files] of sourceStrings()) {
    if (BRAND.has(text) || SHORTCUT.test(text) || /^AND /.test(text)) continue;
    const kinds = [...files];
    if (kinds.some((f) => !f.endsWith(".ts"))) {
      for (const [lang, strings] of Object.entries(locales)) {
        if (!(text in strings)) missing.push(`pages ${lang}: ${text}`);
      }
    }
    if (kinds.some((f) => f.endsWith(".ts"))) {
      for (const [lang, strings] of Object.entries(dicts)) {
        if (!strings.has(text)) missing.push(`features ${lang}: ${text}`);
      }
    }
  }
  assertEquals(missing, []);
});
