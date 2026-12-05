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
