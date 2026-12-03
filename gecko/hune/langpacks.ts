// SPDX-License-Identifier: MPL-2.0
//
// Built-in languages: unpacks Mozilla's language packs of the runtime's
// Firefox release (hune/langpacks.lock.json, sha256 checked) into a runtime
// directory, as if Firefox had been built with them:
//
//   browser/localization/<l>/, localization/<l>/   Fluent (L10nRegistry
//       sources "app" and "toolkit", one per packaged language)
//   browser/chrome/<l>/, chrome/<l>/               .properties and .dtd,
//       registered by `locale` lines next to en-US's in chrome.manifest
//   res/multilocale.txt                             the packaged languages
//       (LocaleService::GetPackagedLocales)
//
// Nothing is installed as an add-on and nothing is downloaded at run time.
// Used by hune/package.ts; on an unpacked runtime:
//
//   deno run -A hune/langpacks.ts <runtime dir>

import * as path from "@std/path";
import { existsSync } from "@std/fs";
import { encodeHex } from "@std/encoding/hex";
import { unzipSync } from "fflate";

const HUNE_DIR = path.dirname(path.fromFileUrl(import.meta.url));
const ROOT = path.resolve(HUNE_DIR, "..");
const CACHE = path.join(ROOT, "_dist", "hune-cache", "langpacks");

export interface LangpackLock {
  firefox: string;
  baseUrl: string;
  locales: Array<
    { locale: string; hune: string; size: number; sha256: string }
  >;
}

export function readLock(): LangpackLock {
  return JSON.parse(
    Deno.readTextFileSync(path.join(HUNE_DIR, "langpacks.lock.json")),
  );
}

async function sha256(data: Uint8Array): Promise<string> {
  return encodeHex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>),
    ),
  );
}

async function fetchLangpack(
  lock: LangpackLock,
  entry: LangpackLock["locales"][number],
  log: (message: string) => void,
): Promise<Uint8Array> {
  Deno.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `${entry.locale}-${lock.firefox}.xpi`);
  if (existsSync(file)) {
    const data = Deno.readFileSync(file);
    if ((await sha256(data)) === entry.sha256) return data;
  }
  const url = `${lock.baseUrl}${entry.locale}.xpi`;
  log(`[hune] downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const data = new Uint8Array(await res.arrayBuffer());
  const digest = await sha256(data);
  if (digest !== entry.sha256) {
    throw new Error(`sha256 mismatch for ${url}: ${digest}`);
  }
  Deno.writeFileSync(file, data);
  return data;
}

/** The runtime's Firefox version (platform.ini Milestone). */
function runtimeVersion(binDir: string): string {
  const ini = Deno.readTextFileSync(path.join(binDir, "platform.ini"));
  const m = ini.match(/^Milestone=(.+)$/m);
  if (!m) throw new Error("no Milestone in platform.ini");
  return m[1].trim();
}

/** Where a language pack file goes in the runtime, or null to skip it. */
export function targetPath(locale: string, name: string): string | null {
  if (name.split("/").some((part) => part === ".." || part === "")) {
    return null;
  }
  const roots = [
    `browser/localization/${locale}/`,
    `localization/${locale}/`,
    `browser/chrome/${locale}/`,
    `chrome/${locale}/`,
  ];
  return roots.some((r) => name.startsWith(r)) ? name : null;
}

/**
 * The `locale` lines of one language, made from en-US's lines of the same
 * manifest; a line is kept only when its folder exists for that language.
 */
export function localeLines(
  manifest: string,
  locale: string,
  exists: (rel: string) => boolean,
): string[] {
  const lines: string[] = [];
  for (const line of manifest.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] !== "locale" || parts[2] !== "en-US") continue;
    const rel = parts[3].split("/").map((p) => p === "en-US" ? locale : p)
      .join("/");
    if (!exists(rel)) continue;
    lines.push(["locale", parts[1], locale, rel, ...parts.slice(4)].join(" "));
  }
  return lines;
}

function registerManifest(
  manifest: string,
  locales: string[],
  log: (message: string) => void,
): void {
  const text = Deno.readTextFileSync(manifest);
  const dir = path.dirname(manifest);
  const kept = text.split(/\r?\n/).filter((line) => {
    const parts = line.trim().split(/\s+/);
    return !(parts[0] === "locale" && parts[2] !== "en-US");
  });
  const added = locales.flatMap((l) =>
    localeLines(text, l, (rel) => existsSync(path.join(dir, rel)))
  );
  Deno.writeTextFileSync(
    manifest,
    `${[kept.join("\n").trimEnd(), ...added].join("\n")}\n`,
  );
  log(`[hune] ${manifest}: ${added.length} locale lines`);
}

export async function installLangpacks(
  binDir: string,
  log: (message: string) => void = console.log,
): Promise<string[]> {
  const lock = readLock();
  const version = runtimeVersion(binDir);
  if (version !== lock.firefox) {
    throw new Error(
      `language packs are for Firefox ${lock.firefox}, runtime is ${version}`,
    );
  }
  const locales: string[] = [];
  let files = 0;
  for (const entry of lock.locales) {
    const zip = unzipSync(await fetchLangpack(lock, entry, log));
    const manifest = JSON.parse(new TextDecoder().decode(zip["manifest.json"]));
    const gecko = manifest.browser_specific_settings?.gecko ?? {};
    if (
      manifest.langpack_id !== entry.locale ||
      gecko.strict_min_version !== lock.firefox
    ) {
      throw new Error(`${entry.locale}.xpi is not for Firefox ${lock.firefox}`);
    }
    for (
      const root of [
        `browser/localization/${entry.locale}`,
        `localization/${entry.locale}`,
        `browser/chrome/${entry.locale}`,
        `chrome/${entry.locale}`,
      ]
    ) {
      const dir = path.join(binDir, root);
      if (existsSync(dir)) Deno.removeSync(dir, { recursive: true });
    }
    for (const [name, data] of Object.entries(zip)) {
      const rel = targetPath(entry.locale, name);
      if (!rel || name.endsWith("/")) continue;
      const dst = path.join(binDir, rel);
      Deno.mkdirSync(path.dirname(dst), { recursive: true });
      Deno.writeFileSync(dst, data);
      files++;
    }
    locales.push(entry.locale);
  }
  for (
    const m of ["chrome/chrome.manifest", "browser/chrome/chrome.manifest"]
  ) {
    registerManifest(path.join(binDir, m), locales, log);
  }
  Deno.writeTextFileSync(
    path.join(binDir, "res", "multilocale.txt"),
    ["en-US", ...locales].join(","),
  );
  log(
    `[hune] languages built in: en-US, ${locales.join(", ")} (${files} files)`,
  );
  return locales;
}

if (import.meta.main) {
  const binDir = Deno.args[0];
  if (!binDir) {
    console.error("Usage: deno run -A hune/langpacks.ts <runtime dir>");
    Deno.exit(2);
  }
  await installLangpacks(path.resolve(binDir));
}
