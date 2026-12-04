// SPDX-License-Identifier: MPL-2.0

import { assertEquals } from "@std/assert";
import { FluentParser } from "@fluent/syntax";
import {
  brandWords,
  dropStrayAccessKeys,
  escapeBrandWords,
  idsNamingFirefox,
  nameSelfReferences,
  setValues,
  treatNamedMessages,
  treatNamedProperties,
} from "./locales.ts";
import { editVersionInfo, huneVersionValue } from "./apply.ts";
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

Deno.test("named messages lose Firefox and Mozilla, in any language", () => {
  const ftl = `extension-firefox-alpenglow-name = { "Firefox" } Alpenglow
manifest-loaded-devtools-error = Erreur des outils de développement de { "Firefox" }
addon-badge-recommended4 =
    .title = يوصي فايرفوكس فقط بالإضافات
add-engine-name-placeholder =
    .placeholder = e.g., { "Mozilla" } Developer Network
cert-error-mitm-mozilla = { -brand-short-name } is backed by the non-profit { "Mozilla" }.
identity-custom-root = Not recognized by { "Mozilla" }.
other = Import from { "Firefox" }
`;
  const { text } = treatNamedMessages(ftl);
  const lines = text.split("\n");
  assertEquals(lines[0], "extension-firefox-alpenglow-name = Alpenglow");
  assertEquals(
    lines[1],
    "manifest-loaded-devtools-error = Erreur des outils de développement de { -brand-short-name }",
  );
  assertEquals(
    lines[3],
    "    .title = يوصي { -brand-short-name } فقط بالإضافات",
  );
  assertEquals(lines[5], "    .placeholder = e.g., MDN Web Docs");
  assertEquals(lines[6], 'cert-error-mitm-mozilla = { "" }');
  // Kept (whitelist) and untreated messages are not touched.
  assertEquals(
    lines[7],
    'identity-custom-root = Not recognized by { "Mozilla" }.',
  );
  assertEquals(lines[8], 'other = Import from { "Firefox" }');
  assertEquals(treatNamedMessages(text).text, text);
  assertEquals(
    new FluentParser().parse(text).body.filter((e) => e.type === "Junk"),
    [],
  );
});

Deno.test("the MDN example is treated in plain text too (before words are escaped)", () => {
  const ftl = `add-engine-name-placeholder =
    .placeholder = e.g., Mozilla Developer Network
`;
  assertEquals(
    treatNamedMessages(ftl).text,
    `add-engine-name-placeholder =
    .placeholder = e.g., MDN Web Docs
`,
  );
});

Deno.test("named properties lose Firefox, kept ones stay", () => {
  const src = [
    "# Firefox in a comment",
    "snapshot.io.filter=Firefox Snapshots",
    "jsonViewer.sizeProfilerButton = Investigate JSON size in the Firefox Profiler",
    "responsive.remoteOnly=used in multi-process Firefox.",
    "certErrorMitM2=%S is backed by the non-profit Mozilla.",
    "certErrorMitM3=%S uses the Mozilla CA store.",
  ].join("\n");
  const { text, count } = treatNamedProperties(src);
  assertEquals(count, 4);
  assertEquals(text.split("\n"), [
    "# Firefox in a comment",
    "snapshot.io.filter=Snapshots",
    "jsonViewer.sizeProfilerButton = Investigate JSON size in the Profiler",
    "responsive.remoteOnly=used in multi-process Hune.",
    "certErrorMitM2=",
    "certErrorMitM3=%S uses the Mozilla CA store.",
  ]);
  assertEquals(treatNamedProperties(text), { text, count: 0 });
});

Deno.test("brandWords reads every spelling of the four names", () => {
  const words = brandWords(
    `a = { "Firefox" } فايرفوكس Floorp Ablaze\nb = plain Mozilla\n`,
  ).map((w) => `${w.id}:${w.word}:${w.literal}`);
  assertEquals(words, [
    "a:Firefox:true",
    "a:Firefox:true",
    "a:Floorp:true",
    "a:Ablaze:true",
    "b:Mozilla:false",
  ]);
});

/** A minimal VERSIONINFO resource, as a Windows compiler lays it out. */
function versionInfo(strings: Record<string, string>): Uint8Array {
  const node = (
    key: string,
    type: number,
    value: number[],
    children: number[][] = [],
  ) => {
    const out: number[] = [0, 0, 0, 0, type, 0];
    for (const c of key) out.push(c.charCodeAt(0), 0);
    out.push(0, 0);
    while (out.length % 4) out.push(0);
    out.push(...value);
    for (const child of children) {
      while (out.length % 4) out.push(0);
      out.push(...child);
    }
    out[0] = out.length & 0xff;
    out[1] = out.length >> 8;
    const vlen = type === 1 ? value.length / 2 : value.length;
    out[2] = vlen & 0xff;
    out[3] = vlen >> 8;
    return out;
  };
  const text = (s: string) => [...s, "\0"].flatMap((c) => [c.charCodeAt(0), 0]);
  const table = node(
    "000004b0",
    1,
    [],
    Object.entries(strings).map(([k, v]) => node(k, 1, text(v))),
  );
  const root = node("VS_VERSION_INFO", 0, new Array(52).fill(7), [
    node("StringFileInfo", 1, [], [table]),
  ]);
  return new Uint8Array([1, 2, 3, 4, ...root, 9, 9, 9, 9]);
}

Deno.test("VERSIONINFO values are rewritten in place, never grown", () => {
  const bytes = versionInfo({
    CompanyName: "Mozilla Corporation",
    FileDescription: "Plugin Container for Floorp",
    LegalTrademarks: "Firefox is a Trademark of The Mozilla Foundation.",
    FileVersion: "161.0",
  });
  const size = bytes.length;
  assertEquals(editVersionInfo(bytes, huneVersionValue), 3);
  assertEquals(bytes.length, size);
  assertEquals([...bytes.slice(0, 4)], [1, 2, 3, 4]);
  assertEquals([...bytes.slice(-4)], [9, 9, 9, 9]);
  const seen: Record<string, string> = {};
  editVersionInfo(bytes, (k, v) => (seen[k] = v));
  assertEquals(seen, {
    CompanyName: "Flukx Studio",
    FileDescription: "Plugin Container for Hune",
    LegalTrademarks: "",
    FileVersion: "161.0",
  });
  assertEquals(editVersionInfo(bytes, huneVersionValue), 0);
  const small = versionInfo({ CompanyName: "Hune" });
  let error = "";
  try {
    editVersionInfo(small, () => "a much longer company name than before");
  } catch (e) {
    error = String(e);
  }
  assertEquals(error.includes("would grow"), true);
});

Deno.test("vendor term that means Mozilla becomes Mozilla, the publisher's stays", () => {
  const ftl =
    `addon-removal-abuse-report-checkbox = Signaler cette extension à { -vendor-short-name }
origin-controls-state-quarantined =
    .label = Interdit par { -vendor-short-name } sur ce site
about-processes-privilegedmozilla-process = Sites { -vendor-short-name } ({ $pid })
data-collection-usage-ping =
    .label = Send daily usage ping to { -vendor-short-name }
crashed-send-report-2 = Tell { -vendor-short-name } about this crash.
`;
  const { text, count } = treatNamedMessages(ftl);
  const lines = text.split("\n");
  assertEquals(
    lines[0],
    'addon-removal-abuse-report-checkbox = Signaler cette extension à { "Mozilla" }',
  );
  assertEquals(lines[2], '    .label = Interdit par { "Mozilla" } sur ce site');
  assertEquals(
    lines[3],
    'about-processes-privilegedmozilla-process = Sites { "Mozilla" } ({ $pid })',
  );
  // The publisher's own messages keep the term.
  assertEquals(
    lines[5],
    "    .label = Send daily usage ping to { -vendor-short-name }",
  );
  assertEquals(
    lines[6],
    "crashed-send-report-2 = Tell { -vendor-short-name } about this crash.",
  );
  assertEquals(count, 3);
  assertEquals(treatNamedMessages(text), { text, count: 0 });
});

Deno.test("access keys that are not in their label are dropped", () => {
  const src = [
    "main-context-menu-open-link-split-view =",
    "    .label = Open Link in Split View",
    "    .accesskey = M",
    "",
    "main-context-menu-copy-clean-link =",
    "    .label = Copy Clean Link",
    "    .accesskey = C",
    "",
    "main-context-menu-open-link-tab =",
    "    .label = Open Link in New Tab",
    "    .accesskey = X",
    "",
  ].join("\n");
  const out = dropStrayAccessKeys(src);
  assertEquals(out.count, 1);
  assertEquals(out.text.includes(".accesskey = M"), false);
  assertEquals(out.text.includes(".accesskey = C"), true);
  assertEquals(out.text.includes(".accesskey = X"), true);
  const ja =
    "main-context-menu-copy-clean-link =\n    .label = クリーンなリンクをコピー\n    .accesskey = u\n";
  assertEquals(dropStrayAccessKeys(ja).count, 0);
});
