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
// Mozilla's Fluent parser (Apache-2.0): edits stay inside the text of each
// message, so a file is never re-serialised or reformatted.
import {
  type Entry,
  FluentParser,
  type Pattern,
  StringLiteral,
  TextElement,
  Visitor,
} from "@fluent/syntax";

const HUNE_DIR = path.dirname(path.fromFileUrl(import.meta.url));
const BRAND_WORDS = /Firefox|Mozilla/g;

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

/** Every "Firefox", "Mozilla" and "Floorp" a Fluent file would show. */
export function brandWords(src: string): BrandWord[] {
  if (!/Firefox|Mozilla|Floorp/.test(src)) return [];
  const found: BrandWord[] = [];
  for (const entry of parse(src).body) {
    const id = entryId(entry);
    if (!id) continue;
    let text = "";
    const words: Array<[string, boolean]> = [];
    class Words extends Visitor {
      override visitTextElement(node: TextElement) {
        text += node.value;
        for (const m of node.value.matchAll(/Firefox|Mozilla|Floorp/g)) {
          words.push([m[0], false]);
        }
      }
      override visitStringLiteral(node: StringLiteral) {
        text += node.value;
        for (const m of node.value.matchAll(/Firefox|Mozilla|Floorp/g)) {
          words.push([m[0], true]);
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
  let selfNamed = 0;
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
        escaped += editFile(e.path, escapeBrandWords);
      }
    }
    for (
      const file of [
        path.join(binDir, "browser", "chrome", locale, "locale", "browser"),
        path.join(binDir, "chrome", locale, "locale", locale, "global"),
      ]
    ) {
      renamed += editFile(path.join(file, "appstrings.properties"), (text) => ({
        text: text.replaceAll("Firefox", "Hune"),
        count: (text.match(/Firefox/g) ?? []).length,
      }));
    }
  }
  log(
    `[hune] languages: ${locales.join(", ")}; ${selfNamed} translated ` +
      `"Firefox" meaning the browser → Hune; ${escaped} Firefox/Mozilla ` +
      `word(s) kept as written; ${renamed} in error messages → Hune`,
  );
}
