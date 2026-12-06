// SPDX-License-Identifier: MPL-2.0
//
// Hune's name in the user-visible strings of Floorp's locale files (every
// language): "Floorp" and "Firefox" (the browser these pages run in)
// become Hune; strings of pages and features Hune does not show are left
// as Floorp wrote them (HIDDEN_JSON); the About dialog's credits line is
// the only visible place that names Floorp, Firefox and Mozilla.
//
//   deno run -A hune/strings.ts          rewrite the files in place
//   deno run -A hune/strings.ts --check  exit 1 if a visible name is left
//
// --check fails on a visible "Firefox", "Mozilla", "Floorp" or "Ablaze"
// (any language, any spelling) outside the credits, the licences and the
// short whitelist of hune/locales.ts (NAMED, "keep"): in Floorp's locale
// files, in Hune's own pages (hune/chrome/pages, hune-theme/locale.ts) and
// in the built-in languages of a packaged runtime (--runtime <dir>,
// default: the last package in _dist/hune-package). --list prints what is
// kept on purpose and why.
//
// Run it again after every upstream update (docs/upstream.md): it is
// idempotent and is the only way these locale files are edited.

import * as path from "@std/path";
import { existsSync, walkSync } from "@std/fs";
import {
  brandWords,
  chromeLocaleDirs,
  CREDIT_IDS,
  fluentDirs,
  HIDDEN_FILES,
  junkCount,
  NAME_RE,
  NAMED,
  nameOf,
  packagedLocales,
} from "./locales.ts";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const LIST = Deno.args.includes("--list");

/**
 * Floorp's strings Hune never shows, by file and key path: they stay as
 * Floorp wrote them (only "Floorp" is renamed, as before) and the check
 * skips them.
 */
const HIDDEN_JSON: Array<[RegExp, RegExp, string]> = [
  [/pages-welcome\//, /^/, "Floorp's onboarding: about:welcome is Hune's"],
  [/pages-newtab\//, /^/, "Floorp's new tab: Hune's replaces it"],
  [
    /pages-notes\//,
    /^/,
    "Floorp's notes open from its panel sidebar, left out of the bundle",
  ],
  [
    /pages-settings\//,
    /^(about|updates)\./,
    "Floorp's About and Updates pages, taken out of the hub",
  ],
  [/pages-settings\//, /^home\.ablazeAccount\./, "not used by the hub"],
  [
    /pages-settings\//,
    /^accounts\./,
    "Mozilla account card taken out of the hub (policy DisableFirefoxAccounts)",
  ],
  [/i18n\//, /^firefoxSidebar\./, "feature left out of the bundle"],
  [
    /i18n\//,
    /^(addons|chromeWebStore)\./,
    "Floorp's Chrome extension installer",
  ],
  [/i18n\//, /^ipProtection\./, "browser.ipProtection.enabled = false"],
  [
    /i18n\//,
    /^workspaces\.sync\./,
    "in the menu of Floorp's space button, which Hune hides; needs Firefox accounts",
  ],
];

/** The About dialog's credits line, by locale file. */
const CREDITS: Record<string, string> = {
  "en":
    "Hune by Flukx Studio. Built on Floorp and Mozilla Firefox, not affiliated with or endorsed by them.",
  "fr-FR":
    "Hune, par Flukx Studio. Construit sur Floorp et Mozilla Firefox, sans affiliation ni approbation de leur part.",
  "de-DE":
    "Hune von Flukx Studio. Basiert auf Floorp und Mozilla Firefox, ohne Verbindung zu ihnen oder Billigung durch sie.",
  "es-ES":
    "Hune, de Flukx Studio. Basado en Floorp y Mozilla Firefox, sin afiliación ni respaldo de su parte.",
  "it-IT":
    "Hune, di Flukx Studio. Basato su Floorp e Mozilla Firefox, senza affiliazione né approvazione da parte loro.",
  "pt-BR":
    "Hune, da Flukx Studio. Baseado no Floorp e no Mozilla Firefox, sem afiliação nem endosso deles.",
  "ru-RU":
    "Hune от Flukx Studio. Основан на Floorp и Mozilla Firefox, не связан с ними и не одобрен ими.",
  "zh-CN":
    "Hune，由 Flukx Studio 出品。基于 Floorp 和 Mozilla Firefox 构建，与二者无关联，亦未获其认可。",
  "ja-JP":
    "Hune（Flukx Studio）。Floorp と Mozilla Firefox をもとに作られていますが、両者とは提携しておらず、承認も受けていません。",
  "ko-KR":
    "Hune, Flukx Studio 제작. Floorp와 Mozilla Firefox를 기반으로 하지만 이들과 제휴하거나 보증을 받지 않았습니다.",
  "ar-SA":
    "Hune من Flukx Studio. مبني على Floorp وMozilla Firefox، دون أي انتماء إليهما أو تأييد منهما.",
};
function creditFor(file: string): string {
  const locale = Object.keys(CREDITS).find((l) =>
    l !== "en" && file.includes(`${path.SEPARATOR}${l}`)
  );
  return CREDITS[locale ?? "en"];
}

/** Licence names are not product mentions. */
const LICENCE = /Mozilla Public License/g;

function hiddenJson(rel: string, key: string): string | undefined {
  const posix = rel.replaceAll("\\", "/");
  return HIDDEN_JSON.find(([f, k]) => f.test(posix) && k.test(key))?.[2];
}

/** Floorp's own names for this browser, in a visible string. */
function rename(value: string, key: string): string {
  let out = value
    .replaceAll("Firefox/Floorp", "Hune")
    .replaceAll("Floorp Hub", "Hune Hub")
    .replaceAll("Floorp Start", "Hune Start")
    .replaceAll("Floorp OS", "Hune OS")
    .replaceAll("Floorp", "Hune")
    .replaceAll("Firefox UI Fix", "UI Fix");
  // "Firefox settings" there are about:preferences, not Hune's.
  if (/searchResultsDescription$/.test(key)) {
    out = out.replaceAll("Firefox", "about:preferences");
  }
  return out.replaceAll("Mozilla Firefox", "Hune").replaceAll(
    "Firefox",
    "Hune",
  );
}

/** Earlier rename: only "Floorp", for strings Hune does not show. */
function renameFloorp(value: string): string {
  return value
    .replaceAll("Floorp Hub", "Hune Hub")
    .replaceAll("Floorp Start", "Hune Start")
    .replaceAll("Floorp OS", "Hune OS")
    .replaceAll("Floorp", "Hune");
}

/** Values of hidden keys that name Floorp on purpose. */
const KEEP_FLOORP = [
  /Floorp-Projects/,
  /Noraneko/,
  /independent project/i,
  /\bblog\b/i,
  /support Floorp/i,
  /Firefox\/Floorp/,
];

interface Stats {
  changed: number;
  left: string[];
  hidden: Set<string>;
}

function visit(
  node: unknown,
  key: string,
  rel: string,
  stats: Stats,
): unknown {
  if (typeof node === "string") {
    if (!NAME_RE.test(node)) return node;
    if (key.endsWith("aboutDialog.trademark")) {
      const credit = creditFor(rel);
      if (node === credit) return node;
      stats.changed++;
      return credit;
    }
    const reason = hiddenJson(rel, key);
    let out = node;
    if (reason) {
      stats.hidden.add(reason);
      if (!KEEP_FLOORP.some((re) => re.test(node))) out = renameFloorp(node);
    } else {
      out = rename(node, key);
      if (NAME_RE.test(out.replace(LICENCE, ""))) {
        stats.left.push(`${key}\t${out.slice(0, 140)}`);
      }
    }
    if (out !== node) stats.changed++;
    return out;
  }
  if (Array.isArray(node)) {
    return node.map((v, i) => visit(v, `${key}[${i}]`, rel, stats));
  }
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = visit(v, key ? `${key}.${k}` : k, rel, stats);
    }
    return out;
  }
  return node;
}

function localeFiles(): string[] {
  const files: string[] = [];
  for (const e of walkSync(path.join(ROOT, "i18n"), { exts: [".json"] })) {
    if (/[\\/][a-z]{2}-[A-Z]{2}[^\\/]*[\\/]/.test(e.path)) files.push(e.path);
  }
  for (
    const e of walkSync(path.join(ROOT, "browser-features"), {
      exts: [".json"],
      skip: [/node_modules/, /_dist/],
    })
  ) {
    if (/[\\/]i18n[\\/]locales[\\/]/.test(e.path)) files.push(e.path);
  }
  return files.sort();
}

/** Product name defaults and page titles outside the locale files. */
function sourceFixes(): Array<[string, RegExp, string]> {
  const fixes: Array<[string, RegExp, string]> = [];
  for (
    const e of walkSync(path.join(ROOT, "browser-features"), {
      exts: [".ts", ".html"],
      skip: [/node_modules/, /_dist/],
    })
  ) {
    if (e.path.endsWith(`${path.SEPARATOR}i18n.ts`)) {
      fixes.push([e.path, /productName: "Floorp"/g, 'productName: "Hune"']);
    }
    if (
      e.path.endsWith(".html") && /pages-[^\\/]+[\\/]index\.html$/.test(e.path)
    ) {
      fixes.push([
        e.path,
        /(<title>[^<]*?)Floorp([^<]*<\/title>)/g,
        "$1Hune$2",
      ]);
    }
  }
  return fixes;
}

/**
 * The packaged runtime to check: `--runtime <dir>`, else the last package
 * built here (_dist/hune-package/<target>/Hune), else none.
 */
function runtimeDir(): string | undefined {
  const i = Deno.args.indexOf("--runtime");
  if (i >= 0) return path.resolve(Deno.args[i + 1]);
  for (const target of ["windows", "linux"]) {
    const dir = path.join(ROOT, "_dist", "hune-package", target, "Hune");
    if (existsSync(path.join(dir, "res"))) return dir;
  }
  return undefined;
}

/** Text without URLs, licence names and add-on ids. */
function visibleText(text: string): string {
  return text
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "")
    .replace(/\S+@\S+/g, "")
    .replace(LICENCE, "");
}

/**
 * Every built-in language of a packaged runtime: fails on a visible
 * Firefox, Mozilla, Floorp or Ablaze that NAMED does not keep or hide, and
 * on a "Firefox" or "Mozilla" left in plain Fluent text (the runtime shows
 * those as "Floorp" and "Ablaze", see hune/locales.ts).
 */
function checkRuntime(binDir: string): number {
  let bad = 0;
  const reasons = new Map<string, number>();
  const allow = (id: string, word: string, rel: string, text: string) => {
    const hiddenFile = HIDDEN_FILES.find(([re]) => re.test(rel));
    const named = NAMED[id];
    const reason = hiddenFile
      ? `hidden: ${hiddenFile[1]}`
      : named && ["keep", "hidden", "mozilla"].includes(named[0])
      ? `${named[0]}: ${named[1]}`
      : undefined;
    if (!reason) {
      bad++;
      console.log(`${word}\t${rel}\t${id}\t${text}`);
      return;
    }
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    if (LIST) console.log(`${reason}\t${rel}\t${id}\t${text}`);
  };
  for (const locale of packagedLocales(binDir)) {
    for (const dir of fluentDirs(binDir, locale)) {
      for (const e of walkSync(dir, { exts: [".ftl"], includeDirs: false })) {
        const rel = path.relative(binDir, e.path).replaceAll("\\", "/");
        const src = Deno.readTextFileSync(e.path);
        if (/\{ "(Firefox|Mozilla)" \}|\/brand(ings)?\.ftl$/.test(src + rel)) {
          const junk = junkCount(src);
          if (junk) {
            bad += junk;
            console.log(`unreadable Fluent\t${rel}\t${junk} entr(ies)`);
          }
        }
        for (const w of brandWords(src)) {
          if (CREDIT_IDS.has(w.id)) continue;
          if (!w.literal && /^(Firefox|Mozilla)$/.test(w.word)) {
            bad++;
            console.log(`${w.word} (shown rewritten)\t${rel}\t${w.id}`);
            continue;
          }
          allow(w.id, w.word, rel, w.text);
        }
      }
    }
    for (const dir of chromeLocaleDirs(binDir, locale)) {
      for (
        const e of walkSync(dir, {
          exts: [".properties", ".dtd"],
          includeDirs: false,
        })
      ) {
        const rel = path.relative(binDir, e.path).replaceAll("\\", "/");
        for (const line of Deno.readTextFileSync(e.path).split("\n")) {
          if (/^\s*(#|<!--|-)/.test(line)) continue;
          const m = visibleText(line).match(NAME_RE);
          if (!m) continue;
          const key = line.match(/^\s*([^=:\s]+)\s*[=:]/)?.[1] ??
            line.match(/<!ENTITY\s+(\S+)/)?.[1] ?? line.trim();
          allow(key, nameOf(m[0]), rel, line.trim().slice(0, 160));
        }
      }
    }
  }
  for (const [reason, n] of reasons) console.log(`${n}\t${reason}`);
  return bad;
}

/**
 * Credits line of Settings (Credits section): the attribution names Floorp,
 * Firefox and Mozilla on purpose, as the About dialog does. Its translations
 * are the credits too; any other line naming them stays an error.
 */
const CREDIT_STRINGS = [
  "Hune is built on Floorp and on Gecko, Firefox's engine, by Mozilla. Not affiliated with them.",
];

/** Hune's own pages and window words: no name left outside the licence. */
function checkHunePages(): number {
  let bad = 0;
  const pages = path.join(ROOT, "hune", "chrome", "pages");
  const files = [
    ...[...Deno.readDirSync(path.join(pages, "locales"))].map((e) =>
      path.join(pages, "locales", e.name)
    ),
    ...[...Deno.readDirSync(pages)].filter((e) => e.name.endsWith(".html"))
      .map((e) => path.join(pages, e.name)),
    path.join(
      ROOT,
      "browser-features/chrome/common/hune-theme/locale.ts",
    ),
  ];
  for (const file of files) {
    let text = Deno.readTextFileSync(file);
    if (file.endsWith(".html")) {
      text = text.replace(
        /<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g,
        "",
      )
        .replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ");
    }
    for (const line of text.split("\n")) {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
      if (CREDIT_STRINGS.some((s) => line.includes(JSON.stringify(s)))) {
        continue;
      }
      if (!NAME_RE.test(visibleText(line))) continue;
      bad++;
      console.log(`${path.relative(ROOT, file)}\t${line.trim().slice(0, 140)}`);
    }
  }
  return bad;
}

const check = Deno.args.includes("--check");
let total = 0;
let pending = 0;
const hidden = new Set<string>();
for (const file of localeFiles()) {
  const text = Deno.readTextFileSync(file);
  if (!NAME_RE.test(text)) continue;
  const rel = path.relative(ROOT, file);
  const stats: Stats = { changed: 0, left: [], hidden };
  const out = visit(JSON.parse(text), "", rel, stats);
  for (const left of stats.left) {
    pending++;
    console.log(`left\t${rel}\t${left}`);
  }
  if (stats.changed === 0) continue;
  if (check) {
    pending += stats.changed;
    console.log(`${stats.changed} to rename\t${rel}`);
    continue;
  }
  const indent = text.match(/\n( +)"/)?.[1] ?? "  ";
  Deno.writeTextFileSync(
    file,
    JSON.stringify(out, null, indent.length) +
      (text.endsWith("\n") ? "\n" : ""),
  );
  total += stats.changed;
}
for (const [file, re, to] of sourceFixes()) {
  const text = Deno.readTextFileSync(file);
  const out = text.replace(re, to);
  if (out === text) continue;
  const n = (text.match(re) ?? []).length;
  if (check) {
    pending += n;
    console.log(`${n}\t${path.relative(ROOT, file)}`);
  } else {
    Deno.writeTextFileSync(file, out);
    total += n;
  }
}
if (check) {
  if (LIST) { for (const reason of hidden) console.log(`hidden: ${reason}`); }
  pending += checkHunePages();
  const runtime = runtimeDir();
  if (runtime) pending += checkRuntime(runtime);
  else console.log("no packaged runtime found: built-in languages not checked");
  console.log(
    `${pending} visible Firefox/Mozilla/Floorp/Ablaze string(s) left`,
  );
  Deno.exit(pending ? 1 : 0);
}
console.log(`[strings] ${total} string(s) renamed`);
