// SPDX-License-Identifier: MPL-2.0
//
// Hune's names in every built-in language of a runtime directory (the
// languages listed in res/multilocale.txt: en-US plus the language packs
// that hune/langpacks.ts unpacks). Offline and idempotent; called by
// hune/apply.ts.
//
// Floorp's runtime rewrites every Fluent text it shows: "Firefox" becomes
// "Floorp" and "Mozilla" becomes "Ablaze" (Floorp-Runtime patch
// .github/patches/upstream/fluent-brand-text.patch, compiled into xul.dll).
// The rewrite only touches plain text, not string literals, so:
//   - Hune's names go in the brand terms (brand.ftl, brandings.ftl);
//   - a translation that writes "Firefox" where English uses the brand
//     term means this browser, and gets the brand term (Hune);
//   - every other "Firefox" or "Mozilla" in Fluent text is wrapped as
//     { "Firefox" } so it shows as Mozilla wrote it (Firefox Sync, import
//     from Firefox, Mozilla's licence), never as "Floorp" or "Ablaze";
//   - the error page messages (appstrings.properties, not Fluent) that
//     name the browser say "Hune".

import * as path from "@std/path";
import { existsSync, walkSync } from "@std/fs";
import { setMessages, textsFor } from "./fluent-text.ts";
// Mozilla's Fluent parser (Apache-2.0): edits stay inside the text of each
// message, so a file is never re-serialised or reformatted.
import {
  type Entry,
  FluentParser,
  type Pattern,
  type Placeable,
  StringLiteral,
  TermReference,
  TextElement,
  Visitor,
} from "@fluent/syntax";

const HUNE_DIR = path.dirname(path.fromFileUrl(import.meta.url));
const BRAND_WORDS = /Firefox|Mozilla/g;

/** "Firefox" and "Mozilla" as the built-in languages spell them. */
const SPELLINGS: Record<string, string[]> = {
  Firefox: ["Firefox", "فايرفوكس", "فَيَرفُكس", "फ़ायरफ़ॉक्स", "फायरफॉक्स"],
  Mozilla: ["Mozilla", "موزيلا", "मोज़िला"],
  Floorp: ["Floorp"],
  Ablaze: ["Ablaze"],
};

/** Every spelling of the four names Hune does not show, longest first. */
export const NAME_RE = new RegExp(
  Object.values(SPELLINGS).flat().sort((a, b) => b.length - a.length).join(
    "|",
  ),
);
const NAMES_G = new RegExp(NAME_RE.source, "g");

/** The name a spelling stands for ("موزيلا" → "Mozilla"). */
export function nameOf(spelling: string): string {
  return Object.keys(SPELLINGS).find((k) => SPELLINGS[k].includes(spelling)) ??
    spelling;
}

/**
 * What Hune does with each message or property of Mozilla's language files
 * that still names Firefox or Mozilla once the brand terms are Hune's, by
 * Fluent id or .properties key, the same in every language:
 *   brand   the word means this browser: { -brand-short-name } (Hune);
 *   vendor  Mozilla as the browser's maker: { -vendor-short-name };
 *   mozilla Firefox says { -vendor-short-name } but means Mozilla the
 *           organisation or its services (add-on reports, restricted
 *           sites, Firefox Suggest): the term becomes the literal
 *           "Mozilla", so Hune's publisher name is not made to say it;
 *   drop    the word goes, the rest of the name stays ("Alpenglow");
 *   empty   the message would say something false of Hune: shown empty;
 *   mdn     "Mozilla Developer Network" in an example → "MDN Web Docs";
 *   keep    the real Firefox or Mozilla, needed to understand (whitelist);
 *   hidden  Hune never shows it.
 * hune/strings.ts --check fails on any other "Firefox", "Mozilla",
 * "Floorp" or "Ablaze" left in the built-in languages.
 */
export const NAMED: Record<string, [Treatment, string?]> = {
  // Fluent
  "extension-firefox-alpenglow-name": ["drop"],
  "policy-DisableFirefoxScreenshots": ["brand"],
  "manifest-loaded-devtools-error": ["brand"],
  "about-debugging-browser-version-too-recent": ["brand"],
  "addon-badge-recommended4": ["brand"],
  "discopane-intro3": ["brand"],
  "crashed-send-report-2": ["vendor"],
  "cert-error-mitm-mozilla": [
    "empty",
    "says Hune is backed by Mozilla; the next paragraph (Mozilla's certificate store) stays",
  ],
  "add-engine-name-placeholder": ["mdn"],
  "app-basics-key-mozilla": [
    "keep",
    "key of Mozilla's location service, in about:support",
  ],
  "addon-install-error-hard-blocked": ["keep", "Mozilla's add-on blocklist"],
  "unified-extensions-mb-blocklist-error-single": [
    "keep",
    "Mozilla's add-on blocklist",
  ],
  "unified-extensions-mb-blocklist-error-multiple": [
    "keep",
    "Mozilla's add-on blocklist",
  ],
  "details-notification-hard-blocked-extension": [
    "keep",
    "Mozilla's add-on blocklist",
  ],
  "details-notification-hard-blocked-other": [
    "keep",
    "Mozilla's add-on blocklist",
  ],
  "addon-badge-line4": ["keep", "extensions made by Mozilla"],
  // Arabic names who signs add-ons, English does not.
  "disabled-unsigned-description": ["keep", "Mozilla signs add-ons"],
  "disabled-unsigned-devinfo": ["keep", "Mozilla signs add-ons"],
  "plugins-openh264-description": [
    "keep",
    "OpenH264 comes through Mozilla's plugin updates (docs/connections.md)",
  ],
  "process-type-privilegedmozilla": [
    "keep",
    "Mozilla's own sites (addons.mozilla.org) in about:processes",
  ],
  "identity-custom-root": ["keep", "Mozilla's certificate store"],
  "identity-description-custom-root2": ["keep", "Mozilla's certificate store"],
  "cert-error-mitm-connection": ["keep", "Mozilla's certificate store"],
  "about-debugging-setup-usb-step-enable-debug-firefox2": [
    "keep",
    "debugging Firefox for Android",
  ],
  "about-debugging-browser-version-too-old-fennec": [
    "keep",
    "debugging Firefox for Android",
  ],
  "about-telemetry-firefox-data-doc": ["keep", "titles of Mozilla's docs"],
  "about-telemetry-telemetry-client-doc": ["keep", "titles of Mozilla's docs"],
  "about-telemetry-telemetry-dashboard": ["keep", "titles of Mozilla's docs"],
  "about-mozilla-title-6-27": ["keep", "about:mozilla, Mozilla's credits"],
  "about-mozilla-from-6-27": ["keep", "about:mozilla, Mozilla's credits"],
  "mr2022-onboarding-gratitude-subtitle": [
    "hidden",
    "Firefox's onboarding: about:welcome is Hune's",
  ],
  "onboarding-gratitude-security-and-privacy-subtitle": [
    "hidden",
    "Firefox's onboarding: about:welcome is Hune's",
  ],
  "addressbar-firefox-suggest-online": [
    "hidden",
    "browser.urlbar.quicksuggest.enabled = false",
  ],
  "sync-mobile-promo": ["hidden", "policy DisableFirefoxAccounts"],
  "recommended-theme-1": [
    "hidden",
    "extensions.htmlaboutaddons.recommendations.enabled = false",
  ],
  "addon-removal-abuse-report-checkbox": [
    "mozilla",
    "reports about add-ons go to Mozilla (addons.mozilla.org)",
  ],
  "webext-quarantine-confirmation-line-2": [
    "mozilla",
    "sites Mozilla restricts for extensions (quarantined domains)",
  ],
  "origin-controls-state-quarantined": [
    "mozilla",
    "sites Mozilla restricts for extensions (quarantined domains)",
  ],
  "origin-controls-toolbar-button-quarantined": [
    "mozilla",
    "sites Mozilla restricts for extensions (quarantined domains)",
  ],
  "unified-extensions-mb-quarantined-domain-message-3": [
    "mozilla",
    "sites Mozilla restricts for extensions (quarantined domains)",
  ],
  "addon-detail-quarantined-domains-help": [
    "mozilla",
    "sites Mozilla restricts for extensions (quarantined domains)",
  ],
  "about-processes-privilegedmozilla-process": [
    "mozilla",
    "Mozilla's own sites in about:processes",
  ],
  "third-party-intro": [
    "mozilla",
    "modules signed by Mozilla in about:third-party",
  ],
  "about-glean-interface-description": [
    "mozilla",
    "Mozilla's projects use the Glean library",
  ],
  "genai-settings-chat-localhost-links": [
    "mozilla",
    "llamafile comes from Mozilla's Innovation group",
  ],
  "newtab-privacy-message-info-8": [
    "mozilla",
    "Mozilla's mission and account (Firefox's new tab, not shown)",
  ],
  "newtab-privacy-message-promo-signin-1": [
    "mozilla",
    "Mozilla's mission and account (Firefox's new tab, not shown)",
  ],
  "more-from-moz-title2": [
    "mozilla",
    "Mozilla's other products (More from Mozilla, not shown)",
  ],
  "more-from-moz-page-header": [
    "mozilla",
    "Mozilla's other products (More from Mozilla, not shown)",
  ],
  "more-from-moz-category": [
    "mozilla",
    "Mozilla's other products (More from Mozilla, not shown)",
  ],
  "more-from-moz-subtitle": [
    "mozilla",
    "Mozilla's other products (More from Mozilla, not shown)",
  ],
  "more-from-moz-new-products-title": [
    "mozilla",
    "Mozilla's other products (More from Mozilla, not shown)",
  ],
  "more-from-moz-new-products-description": [
    "mozilla",
    "Mozilla's other products (More from Mozilla, not shown)",
  ],
  "more-from-moz-new-products-card2": [
    "mozilla",
    "Mozilla's other products (More from Mozilla, not shown)",
  ],
  "urlbar-result-market-opt-in-description": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "urlbar-result-yelp-realtime-opt-in-description": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-1": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-2": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-3": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-4": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-5": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-6": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-7": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-8": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  "firefox-suggest-onboarding-main-description-9": [
    "mozilla",
    "Firefox Suggest and its partners, a Mozilla service (disabled)",
  ],
  // .properties
  "jsonViewer.sizeProfilerButton": ["drop"],
  "jsonViewer.sizeProfilerButtonDisabled": ["drop"],
  "snapshot.io.filter": ["drop"],
  "responsive.remoteOnly": ["brand"],
  "certErrorMitM2": ["empty", "same as cert-error-mitm-mozilla"],
  "certErrorMitM3": ["keep", "Mozilla's certificate store"],
  "ManufacturerID": ["keep", "name of Mozilla's built-in certificate module"],
  "netmonitor.security.state.secure-custom-root": [
    "keep",
    "Mozilla's certificate store",
  ],
};

export type Treatment =
  | "brand"
  | "vendor"
  | "mozilla"
  | "drop"
  | "empty"
  | "mdn"
  | "keep"
  | "hidden";

/** Language files Hune never shows, with the reason. */
export const HIDDEN_FILES: Array<[RegExp, string]> = [
  [
    /\/browser\/preferences\/browserIcon\.ftl$/,
    "browser.shell.customIcon.enabled = false",
  ],
  [
    /\/browser\/aboutDialog\.ftl$/,
    "Firefox's About dialog: Hune's replaces it (chrome.manifest override)",
  ],
  [
    /\/browser\/profile\/default-bookmarks\.ftl$/,
    "policy NoDefaultBookmarks",
  ],
];

/** Credits: the only place that names Floorp, Firefox and Mozilla. */
export const CREDIT_IDS = new Set(["trademarkInfo"]);

function treatedText(
  treatment: Treatment,
  word: string,
): string | undefined {
  switch (treatment) {
    case "brand":
      return word === "Mozilla"
        ? "{ -vendor-short-name }"
        : "{ -brand-short-name }";
    case "vendor":
      return "{ -vendor-short-name }";
    case "drop":
      return "";
  }
  return undefined;
}

/**
 * Applies NAMED to a Fluent file: every spelling of Firefox or Mozilla in
 * the text of a treated message, plain or as a { "Firefox" } literal.
 * Idempotent.
 */
export function treatNamedMessages(
  src: string,
): { text: string; count: number } {
  if (!NAME_RE.test(src) && !src.includes("-vendor-short-name")) {
    return { text: src, count: 0 };
  }
  const edits: Array<[number, number, string]> = [];
  const empties: Record<string, string> = {};
  for (const entry of parse(src).body) {
    const id = entryId(entry);
    const treatment = id ? NAMED[id]?.[0] : undefined;
    if (!id || !treatment) continue;
    if (treatment === "empty") {
      empties[id] = '{ "" }';
      continue;
    }
    if (treatment === "mdn") {
      const span = entry.span!;
      const slice = src.slice(span.start, span.end);
      const out = slice.replace(
        /(?:شبكة مطوري )?(?:\{ "Mozilla" \}|Mozilla)(?: Developer Network| 开发者网络)?/g,
        "MDN Web Docs",
      );
      if (out !== slice) edits.push([span.start, span.end, out]);
      continue;
    }
    const ranges: Array<[number, number, string]> = [];
    class Words extends Visitor {
      override visitTextElement(node: TextElement) {
        if (!node.span) return;
        const text = src.slice(node.span.start, node.span.end);
        for (const m of text.matchAll(NAMES_G)) {
          const start = node.span.start + m.index!;
          ranges.push([start, start + m[0].length, nameOf(m[0])]);
        }
      }
      override visitPlaceable(node: Placeable) {
        const e = node.expression;
        if (
          treatment === "mozilla" && node.span &&
          e instanceof TermReference && e.id.name === "vendor-short-name"
        ) {
          edits.push([node.span.start, node.span.end, '{ "Mozilla" }']);
        } else if (
          e instanceof StringLiteral && node.span &&
          /^(Firefox|Mozilla)$/.test(e.value)
        ) {
          ranges.push([node.span.start, node.span.end, e.value]);
        } else {
          this.genericVisit(node);
        }
      }
    }
    new Words().visit(entry);
    for (const [start, end, word] of ranges) {
      const by = treatedText(treatment, word);
      if (by === undefined) continue;
      if (by === "") {
        // The word and one space next to it.
        if (src[end] === " ") edits.push([start, end + 1, ""]);
        else if (src[start - 1] === " ") edits.push([start - 1, end, ""]);
        else edits.push([start, end, ""]);
      } else {
        edits.push([start, end, by]);
      }
    }
  }
  let text = src;
  for (const [start, end, by] of edits.sort((a, b) => b[0] - a[0])) {
    text = text.slice(0, start) + by + text.slice(end);
  }
  let count = edits.length;
  if (Object.keys(empties).length) {
    const out = setValues(text, empties);
    if (out.text !== text) count += out.count;
    text = out.text;
  }
  return { text, count };
}

/** Same for a .properties file (key = value lines). Idempotent. */
export function treatNamedProperties(
  src: string,
): { text: string; count: number } {
  let count = 0;
  const text = src.split("\n").map((line) => {
    const m = line.match(/^(\s*([^#!\s=:][^=:]*?)\s*[=:]\s*)(.*)$/);
    const treatment = m ? NAMED[m[2]]?.[0] : undefined;
    if (
      !m || !treatment ||
      ["keep", "hidden", "mozilla"].includes(treatment)
    ) {
      return line;
    }
    let value = m[3];
    if (treatment === "empty") value = "";
    for (let w = value.match(NAME_RE); w; w = value.match(NAME_RE)) {
      let start = w.index!;
      let end = start + w[0].length;
      let by = nameOf(w[0]) === "Mozilla" ? "Flukx Studio" : "Hune";
      if (treatment === "drop") {
        by = "";
        if (value[end] === " ") end++;
        else if (value[start - 1] === " ") start--;
      }
      value = value.slice(0, start) + by + value.slice(end);
    }
    if (value === m[3]) return line;
    count++;
    return m[1] + value;
  }).join("\n");
  return { text, count };
}

/** The languages a runtime ships, en-US first (res/multilocale.txt). */
export function packagedLocales(binDir: string): string[] {
  const file = path.join(binDir, "res", "multilocale.txt");
  if (!existsSync(file)) return ["en-US"];
  return Deno.readTextFileSync(file).split(",").map((l) => l.trim())
    .filter(Boolean);
}

function parse(src: string) {
  return new FluentParser({ withSpans: true }).parse(src);
}

/**
 * Source ranges [start, end) of every text element of every pattern, or
 * only of the messages and terms that `keep` accepts.
 */
function textRanges(
  src: string,
  keep: (id: string) => boolean = () => true,
): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  class Texts extends Visitor {
    override visitTextElement(node: TextElement) {
      if (node.span) ranges.push([node.span.start, node.span.end]);
    }
  }
  for (const entry of parse(src).body) {
    const id = entryId(entry);
    if (id && keep(id)) new Texts().visit(entry);
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

function replaceInRanges(
  src: string,
  ranges: Array<[number, number]>,
  re: RegExp,
  by: (word: string) => string,
): { text: string; count: number } {
  let out = "";
  let last = 0;
  let count = 0;
  for (const [start, end] of ranges) {
    out += src.slice(last, start) +
      src.slice(start, end).replace(re, (w) => (count++, by(w)));
    last = end;
  }
  return { text: out + src.slice(last), count };
}

/** Ids of the messages and terms that say "Firefox" in any way. */
export function idsNamingFirefox(src: string): Set<string> {
  return new Set(
    brandWords(src).filter((w) => w.word === "Firefox").map((w) => w.id),
  );
}

/**
 * A translation that writes "Firefox" where the English message names the
 * browser through its brand term (so not Firefox the product: English
 * would say so) means this browser: it becomes { -brand-short-name }.
 * `english` holds the ids whose English text says "Firefox".
 */
export function nameSelfReferences(
  src: string,
  english: Set<string>,
): { text: string; count: number } {
  if (!src.includes("Firefox")) return { text: src, count: 0 };
  return replaceInRanges(
    src,
    textRanges(src, (id) => !english.has(id)),
    /Firefox/g,
    () => "{ -brand-short-name }",
  );
}

/**
 * Wraps "Firefox" and "Mozilla" in Fluent text as string literals, which
 * the runtime's rewrite leaves alone. Comments, ids and existing
 * placeables are not touched; a second run changes nothing.
 */
export function escapeBrandWords(src: string): { text: string; count: number } {
  if (!/Firefox|Mozilla/.test(src)) return { text: src, count: 0 };
  return replaceInRanges(
    src,
    textRanges(src),
    BRAND_WORDS,
    (w) => `{ "${w}" }`,
  );
}

function entryId(entry: Entry): string | undefined {
  if (entry.type === "Term") return `-${entry.id.name}`;
  if (entry.type === "Message") return entry.id.name;
  return undefined;
}

/**
 * Sets the value of the given messages and terms (ids with their leading
 * "-" for terms), keeping their attributes. Ids not in the file are left
 * out; values are plain text.
 */
export function setValues(
  src: string,
  values: Record<string, string>,
): { text: string; count: number } {
  const edits: Array<[number, number, string]> = [];
  for (const entry of parse(src).body) {
    const id = entryId(entry);
    if (!id || !(id in values)) continue;
    const value = (entry as { value: Pattern | null }).value;
    if (!value?.span) continue;
    const plain = value.elements.length === 1 &&
      value.elements[0] instanceof TextElement &&
      value.elements[0].value === values[id];
    // A value on its own lines starts with its indentation: keep it.
    const indent = src.slice(value.span.start, value.span.end).match(
      /^\s*/,
    )![0];
    if (!plain) {
      edits.push([value.span.start, value.span.end, indent + values[id]]);
    }
  }
  let text = src;
  for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0])) {
    text = text.slice(0, start) + value + text.slice(end);
  }
  return { text, count: edits.length };
}

/** Entries the Fluent parser cannot read (lost at run time). */
export function junkCount(src: string): number {
  return parse(src).body.filter((e) => e.type === "Junk").length;
}

export interface BrandWord {
  id: string;
  word: string;
  /** In a string literal: shown as written. In plain text: rewritten. */
  literal: boolean;
  text: string;
}

/**
 * Every Firefox, Mozilla, Floorp and Ablaze a Fluent file would show, in
 * any spelling (`word` is the name). A spelling the runtime does not
 * rewrite counts as literal.
 */
export function brandWords(src: string): BrandWord[] {
  if (!NAME_RE.test(src)) return [];
  const found: BrandWord[] = [];
  for (const entry of parse(src).body) {
    const id = entryId(entry);
    if (!id) continue;
    let text = "";
    const words: Array<[string, boolean]> = [];
    class Words extends Visitor {
      override visitTextElement(node: TextElement) {
        text += node.value;
        for (const m of node.value.matchAll(NAMES_G)) {
          words.push([nameOf(m[0]), !/^(Firefox|Mozilla)$/.test(m[0])]);
        }
      }
      override visitStringLiteral(node: StringLiteral) {
        text += node.value;
        for (const m of node.value.matchAll(NAMES_G)) {
          words.push([nameOf(m[0]), true]);
        }
      }
    }
    new Words().visit(entry);
    for (const [word, literal] of words) {
      found.push({ id, word, literal, text: text.trim().slice(0, 160) });
    }
  }
  return found;
}

interface TermsFile {
  locales: Record<string, Record<string, string>>;
}

function editFile(
  file: string,
  edit: (text: string) => { text: string; count: number },
): number {
  if (!existsSync(file)) return 0;
  const text = Deno.readTextFileSync(file);
  const out = edit(text);
  if (out.text !== text) Deno.writeTextFileSync(file, out.text);
  return out.count;
}

/**
 * Firefox messages whose access key is not a letter of their label, so the
 * menu shows it in brackets ("Open Link in Split View (M)", issue #27).
 */
export const STRAY_ACCESS_KEYS = [
  "main-context-menu-open-link-split-view",
  "main-context-menu-copy-clean-link",
];

/**
 * Drops the `.accesskey` of STRAY_ACCESS_KEYS messages when its letter is
 * not in the label. Labels without Latin letters keep it: Chinese,
 * Japanese and Korean menus show access keys in brackets on purpose.
 */
export function dropStrayAccessKeys(
  src: string,
): { text: string; count: number } {
  let count = 0;
  const lines = src.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const id = /^([a-z0-9-]+) =\s*$/.exec(lines[i])?.[1];
    if (!id || !STRAY_ACCESS_KEYS.includes(id)) continue;
    let label = "";
    let keyLine = -1;
    for (let j = i + 1; j < lines.length && /^\s+\./.test(lines[j]); j++) {
      const m = /^\s+\.(label|accesskey)\s*=\s*(.*)$/.exec(lines[j]);
      if (m?.[1] === "label") label = m[2];
      if (m?.[1] === "accesskey") keyLine = j;
    }
    if (keyLine < 0 || !/[A-Za-z]/.test(label)) continue;
    const key = lines[keyLine].split("=").slice(1).join("=").trim();
    if (key && !label.toLowerCase().includes(key.toLowerCase())) {
      lines.splice(keyLine, 1);
      count++;
    }
  }
  return { text: lines.join("\n"), count };
}

/** Fluent directories of one language in a runtime directory. */
export function fluentDirs(binDir: string, locale: string): string[] {
  return [
    path.join(binDir, "browser", "localization", locale),
    path.join(binDir, "localization", locale),
  ].filter((d) => existsSync(d));
}

/** Chrome locale directories (.properties, .dtd) of one language. */
export function chromeLocaleDirs(binDir: string, locale: string): string[] {
  return [
    path.join(binDir, "browser", "chrome", locale),
    path.join(binDir, "chrome", locale),
  ].filter((d) => existsSync(d));
}

/**
 * Hune's names in every packaged language. en-US's brand files are
 * written by apply.ts beforehand; the others get the same brand.ftl (with
 * their own credits line, if terms.json has one). Firefox's feature names
 * (terms.json, en-US as the base) go in each language's brandings.ftl,
 * where Firefox defines them.
 */
export function applyLocaleBranding(
  binDir: string,
  log: (message: string) => void,
): void {
  const loc = path.join(HUNE_DIR, "branding", "locale");
  const brandFtl = Deno.readTextFileSync(path.join(loc, "brand.ftl"));
  const terms: TermsFile = JSON.parse(
    Deno.readTextFileSync(path.join(loc, "terms.json")),
  );
  const locales = packagedLocales(binDir);
  let escaped = 0;
  let renamed = 0;
  let accessKeys = 0;
  let selfNamed = 0;
  let treated = 0;
  let worded = 0;
  for (const locale of locales) {
    const values = { ...terms.locales["en-US"], ...terms.locales[locale] };
    if (locale !== "en-US") {
      const own = setValues(brandFtl, values).text;
      const branding = path.join(binDir, "browser", "localization", locale);
      if (!existsSync(branding)) {
        throw new Error(`language ${locale} listed but not unpacked`);
      }
      Deno.mkdirSync(path.join(branding, "branding"), { recursive: true });
      Deno.writeTextFileSync(path.join(branding, "branding", "brand.ftl"), own);
      const chrome = path.join(
        binDir,
        "browser",
        "chrome",
        locale,
        "locale",
        "branding",
      );
      Deno.mkdirSync(chrome, { recursive: true });
      for (const f of ["brand.properties", "brand.dtd"]) {
        Deno.copyFileSync(path.join(loc, f), path.join(chrome, f));
      }
    }
    const brandings = path.join(
      binDir,
      "localization",
      locale,
      "toolkit",
      "branding",
      "brandings.ftl",
    );
    if (!existsSync(brandings)) throw new Error(`not found: ${brandings}`);
    editFile(brandings, (text) => setValues(text, values));
    for (const dir of fluentDirs(binDir, locale)) {
      const enDir = path.join(path.dirname(dir), "en-US");
      for (const e of walkSync(dir, { exts: [".ftl"], includeDirs: false })) {
        const en = path.join(enDir, path.relative(dir, e.path));
        if (locale !== "en-US" && existsSync(en)) {
          const english = idsNamingFirefox(Deno.readTextFileSync(en));
          selfNamed += editFile(e.path, (t) => nameSelfReferences(t, english));
        }
        treated += editFile(e.path, treatNamedMessages);
        escaped += editFile(e.path, escapeBrandWords);
        accessKeys += editFile(e.path, dropStrayAccessKeys);
        worded += editFile(e.path, (t) => setMessages(t, textsFor(locale)));
      }
    }
    for (
      const file of [
        path.join(binDir, "browser", "chrome", locale, "locale", "browser"),
        path.join(binDir, "chrome", locale, "locale", locale, "global"),
      ]
    ) {
      renamed += editFile(path.join(file, "appstrings.properties"), (text) => {
        const spellings = new RegExp(SPELLINGS.Firefox.join("|"), "g");
        return {
          text: text.replace(spellings, "Hune"),
          count: (text.match(spellings) ?? []).length,
        };
      });
    }
    for (const dir of chromeLocaleDirs(binDir, locale)) {
      for (
        const e of walkSync(dir, { exts: [".properties"], includeDirs: false })
      ) {
        treated += editFile(e.path, treatNamedProperties);
      }
    }
  }
  log(
    `[hune] languages: ${locales.join(", ")}; ${selfNamed} translated ` +
      `"Firefox" meaning the browser → Hune; ${treated} message(s) ` +
      `renamed, emptied or trimmed (NAMED); ${escaped} Firefox/Mozilla ` +
      `word(s) kept as written; ${renamed} in error messages → Hune; ` +
      `${accessKeys} access key(s) not in their label dropped; ` +
      `${worded} message(s) in Hune's own words (fluent-text.ts)`,
  );
}
