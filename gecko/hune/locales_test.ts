// SPDX-License-Identifier: MPL-2.0

import { assertEquals } from "@std/assert";
import { FluentParser } from "@fluent/syntax";
import {
  brandWords,
  escapeBrandWords,
  idsNamingFirefox,
  nameSelfReferences,
  setValues,
} from "./locales.ts";
import { localeLines, targetPath } from "./langpacks.ts";

const FTL = `# Firefox in a comment stays
about = About { -brand-short-name } and Firefox
    .label = Mozilla Firefox
-firefox-home-brand-name =
    { $case ->
        [genitive] домашней страницы Firefox
       *[other] Firefox Home
    }
kept = Import from { "Firefox" }
`;

Deno.test("escapeBrandWords wraps Firefox and Mozilla in text only", () => {
  const { text, count } = escapeBrandWords(FTL);
  assertEquals(count, 5);
  assertEquals(text.split("\n")[0], "# Firefox in a comment stays");
  assertEquals(
    text.split("\n")[1],
    'about = About { -brand-short-name } and { "Firefox" }',
  );
  assertEquals(text.split("\n")[2], '    .label = { "Mozilla" } { "Firefox" }');
  assertEquals(text.split("\n")[8], 'kept = Import from { "Firefox" }');
  // A second run changes nothing.
  assertEquals(escapeBrandWords(text), { text, count: 0 });
  // Nothing left for the runtime to rewrite.
  assertEquals(brandWords(text).filter((w) => !w.literal), []);
});

Deno.test("setValues replaces a value, variants included, and is stable", () => {
  const { text, count } = setValues(FTL, {
    "-firefox-home-brand-name": "Home",
    "about": "About Hune",
    "missing": "x",
  });
  assertEquals(count, 2);
  assertEquals(text.includes("-firefox-home-brand-name =\n    Home\n"), true);
  assertEquals(text.includes("about = About Hune\n    .label ="), true);
  assertEquals(
    new FluentParser().parse(text).body.filter((e) => e.type === "Junk"),
    [],
  );
  assertEquals(
    setValues(text, { "-firefox-home-brand-name": "Home" }).count,
    0,
  );
});

Deno.test("a translated Firefox becomes Hune only where English says the brand", () => {
  const en = `import-desc = Import data into { -brand-short-name }.
sync-promo = Download { "Firefox" } for Android
`;
  const de = `import-desc = Daten in Firefox importieren.
sync-promo = Firefox für Android herunterladen
`;
  const english = idsNamingFirefox(en);
  assertEquals([...english], ["sync-promo"]);
  const { text, count } = nameSelfReferences(de, english);
  assertEquals(count, 1);
  assertEquals(
    text,
    `import-desc = Daten in { -brand-short-name } importieren.
sync-promo = Firefox für Android herunterladen
`,
  );
  assertEquals(nameSelfReferences(text, english).count, 0);
});

Deno.test("brandWords tells rewritten words from kept ones", () => {
  const words = brandWords(FTL);
  assertEquals(
    words.map((w) => [w.id, w.word, w.literal]),
    [
      ["about", "Firefox", false],
      ["about", "Mozilla", false],
      ["about", "Firefox", false],
      ["-firefox-home-brand-name", "Firefox", false],
      ["-firefox-home-brand-name", "Firefox", false],
      ["kept", "Firefox", true],
    ],
  );
});

Deno.test("language pack files land only in their language folders", () => {
  assertEquals(
    targetPath("fr", "browser/localization/fr/branding/brand.ftl"),
    "browser/localization/fr/branding/brand.ftl",
  );
  assertEquals(
    targetPath("fr", "chrome/fr/locale/fr/global/intl.properties"),
    "chrome/fr/locale/fr/global/intl.properties",
  );
  assertEquals(targetPath("fr", "manifest.json"), null);
  assertEquals(targetPath("fr", "META-INF/mozilla.rsa"), null);
  assertEquals(targetPath("fr", "localization/de/x.ftl"), null);
  assertEquals(targetPath("fr", "localization/fr/../../x.ftl"), null);
});

Deno.test("locale lines follow en-US's, for existing folders", () => {
  const manifest = [
    "manifest components/components.manifest",
    "locale global en-US en-US/locale/en-US/global/",
    "locale global-platform en-US en-US/locale/en-US/global-platform/win/ os=WINNT",
    "locale browser-region en-US en-US/locale/browser-region/",
  ].join("\n");
  assertEquals(
    localeLines(manifest, "pt-BR", (rel) => !rel.includes("region")),
    [
      "locale global pt-BR pt-BR/locale/pt-BR/global/",
      "locale global-platform pt-BR pt-BR/locale/pt-BR/global-platform/win/ os=WINNT",
    ],
  );
});
