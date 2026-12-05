// SPDX-License-Identifier: MPL-2.0

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import * as path from "@std/path";
import { FluentParser } from "@fluent/syntax";
import {
  setMessages,
  TEXT_IDS,
  TEXT_LOCALES,
  TEXTS,
  textsFor,
} from "./fluent-text.ts";

const GECKO = path.fromFileUrl(new URL("../", import.meta.url));

/** Floorp's chrome languages Hune translates (en-US and fr-FR have Hune's wording at the source). */
const CHROME_LOCALES = [
  "en-US",
  "fr-FR",
  "ar-SA",
  "de-DE",
  "es-ES",
  "it-IT",
  "ja-JP",
  "ko-KR",
  "pt-BR",
  "ru-RU",
  "zh-CN",
];

const MENU_KEYS = [
  "moveTabToAnotherWorkspace",
  "moveTabToAnotherWorkspaceAccessKey",
  "openLinkInWorkspace",
  "noOtherWorkspace",
];

function chrome(locale: string): Record<string, Record<string, string>> {
  return JSON.parse(
    Deno.readTextFileSync(
      path.join(GECKO, "i18n", locale, "browser-chrome.json"),
    ),
  ).workspaces;
}

Deno.test("CA-02 : the space menu is worded as spaces, with an access key, in all 11 languages", () => {
  const english = chrome("en-US").menu;
  for (const locale of CHROME_LOCALES) {
    const { menu, error } = chrome(locale);
    for (const key of MENU_KEYS) {
      assert(menu[key], `${locale} lacks workspaces.menu.${key}`);
    }
    assert(error.invalidWorkspaceID, `${locale} lacks the invalid ID error`);
    const shown = [
      ...MENU_KEYS.filter((k) => !k.endsWith("AccessKey")).map((k) => menu[k]),
      error.invalidWorkspaceID,
    ].join("\n");
    assert(
      !/workspace|arbeitsbereich|espacio de trabajo|spazi? di lavoro|espaço de trabalho|ワークスペース|워크스페이스|рабоч|工作区|بيئة العمل/i
        .test(shown),
      `${locale} still says workspace: ${shown}`,
    );
    if (locale !== "en-US") {
      assert(
        menu.openLinkInWorkspace !== english.openLinkInWorkspace,
        `${locale} is still in English`,
      );
    }
    const key = menu.moveTabToAnotherWorkspaceAccessKey;
    assertEquals(Array.from(key).length, 1, `${locale} access key ${key}`);
    const label = menu.moveTabToAnotherWorkspace;
    // Latin or Cyrillic labels contain their key; Chinese, Japanese and
    // Korean menus show it in brackets on purpose, Arabic has its own letter.
    if (/[A-Za-zА-Яа-я]/.test(label)) {
      assert(
        label.toLowerCase().includes(key.toLowerCase()),
        `${locale}: access key ${key} not in "${label}"`,
      );
    }
  }
});

Deno.test("CA-02 : the English new tab button is in sentence case, like Hune's page", () => {
  const texts = textsFor("en-US");
  assertStringIncludes(texts["tabs-toolbar-new-tab"], ".label = New tab");
  assertEquals(textsFor("fr")["tabs-toolbar-new-tab"], undefined);
  const html = Deno.readTextFileSync(
    path.join(GECKO, "hune", "chrome", "pages", "newtab.html"),
  );
  assertStringIncludes(html, "<title>New tab</title>");
  const src = "\ntabs-toolbar-new-tab =\n    .label = New Tab\n\nx = y\n";
  const out = setMessages(src, texts);
  assertEquals(
    out.text,
    "\ntabs-toolbar-new-tab =\n    .label = New tab\n\nx = y\n",
  );
  assertEquals(setMessages(out.text, texts).count, 0);
});

Deno.test("CA-01 : passwords and settings wording exists in all 12 packaged languages", () => {
  for (const locale of TEXT_LOCALES) {
    for (const id of TEXT_IDS) {
      const text = TEXTS[locale][id];
      assert(text?.trim(), `${locale} lacks ${id}`);
      assert(
        !/\bsync\b.*(Firefox|Mozilla)|breach|Firefox|Mozilla/i.test(text),
        `${locale} ${id} still names Firefox, Mozilla or breaches`,
      );
    }
    assertEquals(
      TEXTS[locale]["about-logins-confirm-remove-all-dialog-message2"]
        .includes("[1]"),
      true,
    );
    const parsed = new FluentParser().parse(
      Object.entries(textsFor(locale)).map(([id, t]) =>
        `${id} =${t.startsWith("\n") ? "" : " "}${t}`
      ).join("\n") + "\n",
    );
    assertEquals(
      parsed.body.filter((e) => e.type === "Junk").length,
      0,
      `${locale}: a message is not valid Fluent`,
    );
  }
  assertEquals(
    new Set(TEXT_LOCALES).size,
    12,
  );
});

Deno.test("CA-01 : the settings first pane is named General and the policy notice is hidden", () => {
  const src = [
    "pane-general-title = General",
    "",
    "account-sync-section =",
    "    .heading = Account and sync",
    "",
    "pane-account-sync-title2 = Account and sync",
    "    .title = Account and sync",
    "",
  ].join("\n");
  const out = setMessages(src, textsFor("en-US"));
  assertStringIncludes(out.text, "    .heading = { pane-general-title }");
  assertStringIncludes(
    out.text,
    "pane-account-sync-title2 = { pane-general-title }\n    .title = { pane-general-title }",
  );
  assert(!out.text.includes("Account and sync"));
  assertEquals(setMessages(out.text, textsFor("en-US")).count, 0);

  const css = Deno.readTextFileSync(
    path.join(GECKO, "hune", "chrome", "theme", "pages.css"),
  );
  assertStringIncludes(css, "#policies-container-content");
  assertStringIncludes(css, '[groupid="account"]');
  assertStringIncludes(css, '[groupid="sync"]');
});

Deno.test("CA-01 : the passwords intro and the remove-all dialog lose Sync and breach alerts", () => {
  const src = [
    "# comment",
    'login-intro-description2 = All passwords you save to { -brand-product-name } are encrypted. Plus, we watch out for breaches. <a data-l10n-name="breach-alert-link">Learn more</a>',
    "about-logins-confirm-remove-all-dialog-message2 =",
    "  { $count ->",
    "     [1] one and any breach alerts",
    "    *[other] many and any breach alerts",
    "  }",
    "",
  ].join("\n");
  const out = setMessages(src, textsFor("en-US"));
  assert(!/breach|Sync/i.test(out.text.replace("# comment", "")));
  assertStringIncludes(out.text, "# comment");
  assertEquals(
    new FluentParser().parse(out.text).body.filter((e) => e.type === "Junk")
      .length,
    0,
  );
});
