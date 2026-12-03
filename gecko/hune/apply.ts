// SPDX-License-Identifier: MPL-2.0
//
// Applies Hune's layer to an unpacked Floorp runtime directory: branding
// (names, icons, launcher), default prefs and enterprise policies.
//
// Used by hune/package.ts for release packages, and on the dev runtime
// (`deno run -A hune/apply.ts _dist/bin/floorp`) so dev screenshots show
// Hune and not Floorp. It only writes inside the runtime directory and is
// idempotent: running it twice gives the same result.

import * as path from "@std/path";
import { copySync, existsSync } from "@std/fs";
import { applyLocaleBranding } from "./locales.ts";

export type Target = "windows" | "linux";

const HUNE_DIR = path.dirname(path.fromFileUrl(import.meta.url));
const PREF_BEGIN = "// --- Hune prefs begin (hune/prefs/hune.js) ---";
const PREF_END = "// --- Hune prefs end ---";

export interface ApplyOptions {
  target: Target;
  /** Rename the launcher (floorp.exe → hune.exe) and patch its app data. */
  rebrandLauncher: boolean;
  log?: (message: string) => void;
}

function copyFile(from: string, to: string): void {
  Deno.mkdirSync(path.dirname(to), { recursive: true });
  Deno.copyFileSync(from, to);
}

/** Replace `old` by `replacement` (NUL padded) where it is a whole C string. */
export function patchCString(
  bytes: Uint8Array,
  old: string,
  replacement: string,
): number {
  if (replacement.length > old.length) {
    throw new Error(`"${replacement}" is longer than "${old}"`);
  }
  const enc = new TextEncoder();
  const needle = enc.encode(`\0${old}\0`);
  const value = enc.encode(replacement);
  let count = 0;
  outer: for (let i = 0; i <= bytes.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    for (let j = 0; j < old.length; j++) {
      bytes[i + 1 + j] = j < value.length ? value[j] : 0;
    }
    count++;
  }
  return count;
}

/** Same for whole UTF-16LE strings (NUL padded), anywhere in the file. */
export function patchWideString(
  bytes: Uint8Array,
  old: string,
  replacement: string,
): number {
  if (replacement.length > old.length) {
    throw new Error(`"${replacement}" is longer than "${old}"`);
  }
  const needle = new Uint8Array((old.length + 2) * 2);
  for (let i = 0; i < old.length; i++) needle[(i + 1) * 2] = old.charCodeAt(i);
  let count = 0;
  outer: for (let i = 0; i <= bytes.length - needle.length; i += 2) {
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    for (let j = 0; j < old.length; j++) {
      bytes[i + 2 + j * 2] = j < replacement.length
        ? replacement.charCodeAt(j)
        : 0;
      bytes[i + 3 + j * 2] = 0;
    }
    count++;
  }
  return count;
}

/** Same for UTF-16LE strings inside the Windows VERSIONINFO resource. */
export function patchVersionInfo(
  bytes: Uint8Array,
  old: string,
  replacement: string,
): number {
  const u16 = (s: string) => {
    const out = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) out[i * 2] = s.charCodeAt(i);
    return out;
  };
  const marker = u16("VS_VERSION_INFO");
  const find = (needle: Uint8Array, from: number) => {
    outer: for (let i = from; i <= bytes.length - needle.length; i++) {
      for (let j = 0; j < needle.length; j++) {
        if (bytes[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  };
  // The resource is the last VS_VERSION_INFO in the file (code may quote it).
  let start = -1;
  for (let k = find(marker, 0); k >= 0; k = find(marker, k + 2)) start = k;
  if (start < 0) return 0;
  const needle = new Uint8Array([...u16(old), 0, 0]);
  const value = u16(replacement);
  let count = 0;
  let i = find(needle, start);
  while (i >= 0 && i < start + 4096) {
    // Only whole values: the previous UTF-16 unit is NUL (end of the key).
    if (bytes[i - 2] === 0 && bytes[i - 1] === 0) {
      for (let j = 0; j < old.length * 2; j++) {
        bytes[i + j] = j < value.length ? value[j] : 0;
      }
      count++;
    }
    i = find(needle, i + 2);
  }
  return count;
}

function applyBranding(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const loc = path.join(HUNE_DIR, "branding", "locale");
  const icons = path.join(HUNE_DIR, "branding", "icons");

  copyFile(
    path.join(loc, "brand.ftl"),
    path.join(binDir, "browser/localization/en-US/branding/brand.ftl"),
  );
  copyFile(
    path.join(loc, "brand.properties"),
    path.join(binDir, "browser/chrome/en-US/locale/branding/brand.properties"),
  );
  copyFile(
    path.join(loc, "brand.dtd"),
    path.join(binDir, "browser/chrome/en-US/locale/branding/brand.dtd"),
  );
  // Every built-in language (hune/langpacks.ts) and the runtime's rewrite
  // of "Firefox" in Fluent text: hune/locales.ts.
  applyLocaleBranding(binDir, log);
  copyFile(
    path.join(loc, "firefox-branding.js"),
    path.join(binDir, "browser/defaults/preferences/firefox-branding.js"),
  );

  const brandingDir = path.join(
    binDir,
    "browser/chrome/browser/content/branding",
  );
  for (const size of [16, 32, 48, 64, 128]) {
    copyFile(
      path.join(icons, `icon${size}.png`),
      path.join(brandingDir, `icon${size}.png`),
    );
    copyFile(
      path.join(icons, `icon${size}.png`),
      path.join(binDir, `browser/chrome/icons/default/default${size}.png`),
    );
  }
  copyFile(
    path.join(icons, "icon128.png"),
    path.join(brandingDir, "about-logo.png"),
  );
  copyFile(
    path.join(icons, "icon256.png"),
    path.join(brandingDir, "about-logo@2x.png"),
  );
  copyFile(path.join(icons, "icon64.png"), path.join(brandingDir, "about.png"));
  copyFile(
    path.join(HUNE_DIR, "branding", "icon.svg"),
    path.join(brandingDir, "about-logo.svg"),
  );
  copyFile(
    path.join(icons, "hune.ico"),
    path.join(brandingDir, "document.ico"),
  );
  // Private windows (G10): the start page drew Floorp's logo and wordmark
  // from these two files; the page is dark, so the sand wordmark.
  copyFile(
    path.join(icons, "icon128.png"),
    path.join(brandingDir, "about-logo-private.png"),
  );
  copyFile(
    path.join(icons, "icon256.png"),
    path.join(brandingDir, "about-logo-private@2x.png"),
  );
  copyFile(
    path.join(HUNE_DIR, "branding", "wordmark-sand.svg"),
    path.join(brandingDir, "firefox-wordmark.svg"),
  );
  copyFile(
    path.join(icons, "hune.ico"),
    path.join(brandingDir, "floorp-pb-toolbar-icon.ico"),
  );
  // About dialog backdrop: Floorp's photo replaced by an original night
  // sky (hune/branding/about-background.sh builds it).
  copyFile(
    path.join(HUNE_DIR, "branding", "about-background.png"),
    path.join(brandingDir, "floorp-background.png"),
  );
  if (existsSync(path.join(binDir, "browser/VisualElements"))) {
    // Windows Start tiles use these PNGs.
    for (
      const f of Deno.readDirSync(path.join(binDir, "browser/VisualElements"))
    ) {
      if (!f.name.endsWith(".png")) continue;
      const size = f.name.includes("150") ? 128 : 64;
      copyFile(
        path.join(icons, `icon${size}.png`),
        path.join(binDir, "browser/VisualElements", f.name),
      );
    }
  }
  // Firefox's mascot drawings (error pages, passwords, sidebar promos) are
  // Firefox branding: each becomes Hune's own illustration.
  const illustration = path.join(HUNE_DIR, "branding", "illustration.svg");
  const MASCOT = /^(kit-.*|foxy|.*(^|[-_])fox([-_].*)?)\.svg$/i;
  let mascots = 0;
  const visit = (dir: string) => {
    for (const entry of Deno.readDirSync(dir)) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory) {
        if (entry.name !== "devtools") visit(full);
      } else if (entry.isFile && MASCOT.test(entry.name)) {
        copyFile(illustration, full);
        mascots++;
      }
    }
  };
  for (const dir of ["browser/chrome", "chrome"]) {
    if (existsSync(path.join(binDir, dir))) visit(path.join(binDir, dir));
  }
  // Error page drawings (the mascot falling in a hole, and friends).
  for (
    const name of ["no-connection", "security-error", "error-malformed-url"]
  ) {
    const file = path.join(
      binDir,
      `chrome/toolkit/skin/classic/global/illustrations/${name}.svg`,
    );
    if (existsSync(file)) copyFile(illustration, file);
  }
  // The sidebar's Firefox logo (used by its promos) and the fox of the
  // empty extensions panel.
  for (
    const rel of [
      "sidebar/firefox.svg",
      "addons/extensions-panel-empty-onboarding.svg",
      "addons/extensions-panel-empty.svg",
    ]
  ) {
    const file = path.join(
      binDir,
      "browser/chrome/browser/skin/classic/browser",
      rel,
    );
    if (existsSync(file)) copyFile(illustration, file);
  }
  log(`[hune] branding: ${mascots} mascot drawing(s) replaced`);
  log("[hune] branding: names and icons written");

  if (options.rebrandLauncher) {
    rebrandLauncher(binDir, options);
    if (options.target === "windows") rebrandPrivateBrowsing(binDir, log);
  }
}

/**
 * The launcher carries the compiled app data (vendor, name, profile folder).
 * Patching these three strings moves the profile to %APPDATA%\Hune (Windows)
 * or ~/.hune (Linux), never shared with Floorp. Each string must match once.
 */
function rebrandLauncher(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const from = options.target === "windows" ? "floorp.exe" : "floorp-bin";
  const to = options.target === "windows" ? "hune.exe" : "hune-bin";
  const src = path.join(binDir, from);
  const dst = path.join(binDir, to);
  if (!existsSync(src)) {
    if (existsSync(dst)) {
      log(`[hune] launcher already rebranded (${to})`);
      return;
    }
    throw new Error(`launcher not found: ${src}`);
  }
  const bytes = Deno.readFileSync(src);
  for (
    const [old, value] of [["Ablaze", "Hune"], ["Floorp", "Hune"], [
      "floorp",
      "hune",
    ]]
  ) {
    const n = patchCString(bytes, old, value);
    if (n !== 1) {
      throw new Error(
        `launcher ${from}: expected 1 "${old}" app-data string, found ${n}`,
      );
    }
  }
  if (options.target === "windows") {
    const n = patchVersionInfo(bytes, "Floorp", "Hune");
    log(`[hune] launcher version info: ${n} value(s) renamed`);
  }
  Deno.writeFileSync(dst, bytes, { mode: 0o755 });
  Deno.removeSync(src);
  if (options.target === "linux" && existsSync(path.join(binDir, "floorp"))) {
    // Linux ships the launcher twice (floorp and floorp-bin).
    Deno.removeSync(path.join(binDir, "floorp"));
    Deno.copyFileSync(dst, path.join(binDir, "hune"));
    Deno.chmodSync(path.join(binDir, "hune"), 0o755);
  }
  log(`[hune] launcher: ${from} → ${to}, app data Hune/Hune/hune`);
}

/**
 * Windows' "New private window" shortcut runs private_browsing.exe, which
 * starts floorp.exe from its own folder: point it at hune.exe.
 */
function rebrandPrivateBrowsing(
  binDir: string,
  log: (message: string) => void,
): void {
  const file = path.join(binDir, "private_browsing.exe");
  if (!existsSync(file)) return;
  const bytes = Deno.readFileSync(file);
  const n = patchWideString(bytes, "floorp.exe", "hune.exe");
  if (n === 0 && patchWideString(bytes.slice(), "hune.exe", "hune.exe") === 1) {
    log("[hune] private_browsing.exe already starts hune.exe");
    return;
  }
  if (n !== 1) {
    throw new Error(
      `private_browsing.exe: expected 1 "floorp.exe", found ${n}`,
    );
  }
  const v = patchVersionInfo(bytes, "Floorp", "Hune");
  Deno.writeFileSync(file, bytes);
  log(`[hune] private_browsing.exe starts hune.exe, ${v} version value(s)`);
}

function applyPrefs(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const firefoxJs = path.join(
    binDir,
    "browser/defaults/preferences/firefox.js",
  );
  if (!existsSync(firefoxJs)) throw new Error(`not found: ${firefoxJs}`);
  let text = Deno.readTextFileSync(firefoxJs);
  const begin = text.indexOf(PREF_BEGIN);
  if (begin >= 0) {
    const end = text.indexOf(PREF_END, begin);
    text = text.slice(0, begin).trimEnd() + "\n" +
      (end >= 0 ? text.slice(end + PREF_END.length) : "");
  }
  const prefs = Deno.readTextFileSync(path.join(HUNE_DIR, "prefs", "hune.js"));
  text =
    `${text.trimEnd()}\n\n${PREF_BEGIN}\n${prefs.trimEnd()}\n${PREF_END}\n`;
  Deno.writeTextFileSync(firefoxJs, text);
  const count = prefs.split("\n").filter((l) => l.startsWith("pref(")).length;
  log(`[hune] prefs: ${count} defaults appended to firefox.js`);
}

function applyPolicies(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const dst = path.join(binDir, "distribution", "policies.json");
  copyFile(path.join(HUNE_DIR, "policies", "policies.json"), dst);
  log("[hune] policies: distribution/policies.json written");
}

function applyChrome(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const src = path.join(HUNE_DIR, "chrome");
  if (!existsSync(src)) return;
  const dst = path.join(binDir, "hune");
  if (existsSync(dst)) Deno.removeSync(dst, { recursive: true });
  copySync(src, dst);
  const manifest = path.join(binDir, "chrome.manifest");
  const entry = "manifest hune/hune.manifest";
  const current = existsSync(manifest) ? Deno.readTextFileSync(manifest) : "";
  if (!current.split(/\r?\n/).includes(entry)) {
    Deno.writeTextFileSync(manifest, `${current.trimEnd()}\n${entry}\n`);
  }
  log("[hune] chrome: theme and pages registered (hune/hune.manifest)");
}

/**
 * Small fixes to the prebuilt runtime's JavaScript, exact text replacements
 * only (G13). Each one is skipped with a note when its text is not found,
 * which means upstream changed or fixed it.
 */
const RUNTIME_FIXES = [
  {
    // Firefox 161: getActivePolicies() returns an object, not an array, so
    // every background request throws while any enterprise policy is active
    // (Hune always has some). Same check, on the object.
    file: path.join("modules", "ServiceRequest.sys.mjs"),
    from: "Services.policies.getActivePolicies()?.filter(p => p.Proxy)",
    to: "[Services.policies.getActivePolicies()?.Proxy].filter(Boolean)",
  },
];

function applyRuntimeFixes(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  for (const fix of RUNTIME_FIXES) {
    const file = path.join(binDir, fix.file);
    const text = existsSync(file) ? Deno.readTextFileSync(file) : "";
    if (text.includes(fix.from)) {
      Deno.writeTextFileSync(file, text.replace(fix.from, fix.to));
      log(`[hune] runtime fix: ${fix.file}`);
    } else if (!text.includes(fix.to)) {
      log(`[hune] runtime fix skipped, text not found: ${fix.file}`);
    }
  }
}

export function applyHune(binDir: string, options: ApplyOptions): void {
  applyBranding(binDir, options);
  applyPrefs(binDir, options);
  applyPolicies(binDir, options);
  applyChrome(binDir, options);
  applyRuntimeFixes(binDir, options);
}

if (import.meta.main) {
  const binDir = Deno.args[0];
  if (!binDir) {
    console.error(
      "Usage: deno run -A hune/apply.ts <runtime dir> [--rebrand-launcher]",
    );
    Deno.exit(2);
  }
  const target: Target = existsSync(path.join(binDir, "floorp.exe")) ||
      existsSync(path.join(binDir, "hune.exe"))
    ? "windows"
    : "linux";
  applyHune(path.resolve(binDir), {
    target,
    rebrandLauncher: Deno.args.includes("--rebrand-launcher"),
  });
}
