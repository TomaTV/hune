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
import {
  PACK_LIST,
  type PackFile,
  parsePackList,
} from "./chrome/modules/HunePacksCore.mjs";

export type Target = "windows" | "linux";

const HUNE_DIR = path.dirname(path.fromFileUrl(import.meta.url));
const PREF_BEGIN = "// --- Hune prefs begin (hune/prefs/*.js) ---";
const PREF_END = "// --- Hune prefs end ---";

/**
 * Hune's pref files (hune/prefs/), in the order they are appended: hune.js,
 * then one file per area of the redesign (design/refonte/PLAN.md, T0), so
 * each task adds prefs to its own file. A later definition wins.
 */
export const PREF_FILES = [
  "hune.js",
  "topbar.js",
  "sidebar.js",
  "pages.js",
  "firstrun.js",
  "space-theme.js",
];

/** Every pref file of `dir`, in PREF_FILES order, as one text. */
export function huneprefs(dir: string = path.join(HUNE_DIR, "prefs")): string {
  return PREF_FILES.map((name) =>
    `// --- prefs/${name} ---\n` +
    Deno.readTextFileSync(path.join(dir, name)).replaceAll("\r\n", "\n")
      .trimEnd()
  ).join("\n\n");
}

export interface ApplyOptions {
  target: Target;
  /** Rename the launcher (floorp.exe → hune.exe) and patch its app data. */
  rebrandLauncher: boolean;
  log?: (message: string) => void;
  /** Keep the component sheet (about:hune-test): test builds only. */
  testPage?: boolean;
  /** Where the pref files are (tests); hune/prefs by default. */
  prefsDir?: string;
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

/** A node of a Windows VERSIONINFO resource (VS_VERSIONINFO, String...). */
interface VersionNode {
  key: string;
  /** 1: text (value length in UTF-16 units), 0: binary (in bytes). */
  type: number;
  value: Uint8Array;
  children: VersionNode[];
}

/** Where the VERSIONINFO resource starts: the last VS_VERSION_INFO key. */
function versionInfoStart(bytes: Uint8Array): number {
  const key = "VS_VERSION_INFO";
  let start = -1;
  outer: for (let i = 6; i <= bytes.length - key.length * 2; i++) {
    for (let j = 0; j < key.length; j++) {
      if (bytes[i + j * 2] !== key.charCodeAt(j) || bytes[i + j * 2 + 1]) {
        continue outer;
      }
    }
    start = i - 6;
  }
  return start;
}

function readVersionNode(
  view: DataView,
  root: number,
  off: number,
): VersionNode {
  const align = (p: number) => root + ((p - root + 3) & ~3);
  const length = view.getUint16(off, true);
  const valueLength = view.getUint16(off + 2, true);
  const type = view.getUint16(off + 4, true);
  let p = off + 6;
  let key = "";
  for (let c = view.getUint16(p, true); c; c = view.getUint16(p, true)) {
    key += String.fromCharCode(c);
    p += 2;
  }
  p = align(p + 2);
  const size = type === 1 ? valueLength * 2 : valueLength;
  const value = new Uint8Array(view.buffer, view.byteOffset + p, size).slice();
  p = align(p + size);
  const children: VersionNode[] = [];
  while (p < off + length) {
    const child = readVersionNode(view, root, p);
    children.push(child);
    p = align(p + view.getUint16(p, true));
  }
  return { key, type, value, children };
}

function writeVersionNode(node: VersionNode, out: number[]): void {
  const pad = () => {
    while (out.length % 4) out.push(0);
  };
  const start = out.length;
  const u16 = (n: number) => out.push(n & 0xff, n >> 8);
  u16(0);
  u16(node.type === 1 ? node.value.length / 2 : node.value.length);
  u16(node.type);
  for (const c of node.key) u16(c.charCodeAt(0));
  u16(0);
  pad();
  out.push(...node.value);
  for (const child of node.children) {
    pad();
    writeVersionNode(child, out);
  }
  const length = out.length - start;
  out[start] = length & 0xff;
  out[start + 1] = length >> 8;
}

/**
 * Sets string values of the VERSIONINFO resource (CompanyName,
 * ProductName...) for every language table, rewriting the resource in
 * place: it may not grow past its original size. `edit` gets each key and
 * value and returns the new value. Returns the number of values changed.
 */
export function editVersionInfo(
  bytes: Uint8Array,
  edit: (key: string, value: string) => string,
): number {
  const start = versionInfoStart(bytes);
  if (start < 0) return 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const oldLength = view.getUint16(start, true);
  const root = readVersionNode(view, start, start);
  if (root.key !== "VS_VERSION_INFO") {
    throw new Error("VERSIONINFO resource not understood");
  }
  let count = 0;
  for (const info of root.children.filter((c) => c.key === "StringFileInfo")) {
    for (const table of info.children) {
      for (const string of table.children) {
        const units = new Uint16Array(
          string.value.buffer,
          string.value.byteOffset,
          string.value.length / 2,
        );
        const old = String.fromCharCode(...units).replace(/\0.*$/s, "");
        const value = edit(string.key, old);
        if (value === old) continue;
        const encoded = new Uint8Array((value.length + 1) * 2);
        for (let i = 0; i < value.length; i++) {
          encoded[i * 2] = value.charCodeAt(i) & 0xff;
          encoded[i * 2 + 1] = value.charCodeAt(i) >> 8;
        }
        string.value = encoded;
        count++;
      }
    }
  }
  if (!count) return 0;
  const out: number[] = [];
  writeVersionNode(root, out);
  if (out.length > oldLength) {
    throw new Error(
      `VERSIONINFO would grow from ${oldLength} to ${out.length} bytes`,
    );
  }
  bytes.set(out, start);
  bytes.fill(0, start + out.length, start + oldLength);
  return count;
}

/**
 * Hune's names in the Windows properties of an executable (Details tab,
 * Task Manager): Flukx Studio as the company, Hune as the product, no
 * Firefox or Floorp trademark line. FileVersion and the rest are kept.
 */
export function huneVersionValue(key: string, value: string): string {
  switch (key) {
    case "CompanyName":
      return "Flukx Studio";
    case "ProductName":
      return "Hune";
    case "LegalCopyright":
      return "Flukx Studio. MPL 2.0.";
    case "LegalTrademarks":
      return "";
    case "FileDescription":
    case "InternalName":
      return value.replace(/Mozilla Firefox|Firefox|Floorp/g, "Hune");
  }
  return value;
}

/** Every executable of a Windows runtime gets Hune's names. */
function brandExecutables(binDir: string, log: (m: string) => void): void {
  let count = 0;
  for (const e of Deno.readDirSync(binDir)) {
    if (!e.isFile || !e.name.endsWith(".exe")) continue;
    const file = path.join(binDir, e.name);
    const bytes = Deno.readFileSync(file);
    const n = editVersionInfo(bytes, huneVersionValue);
    if (n) Deno.writeFileSync(file, bytes);
    count += n;
  }
  log(`[hune] executables: ${count} version value(s) set to Hune's`);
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
  // Branding defaults under Hune's name (the folder's *.js files are all
  // read, whatever their names: cleanInstallFolder).
  const prefDir = path.join(binDir, "browser/defaults/preferences");
  copyFile(
    path.join(loc, "hune-branding.js"),
    path.join(prefDir, "hune-branding.js"),
  );
  if (existsSync(path.join(prefDir, "firefox-branding.js"))) {
    Deno.removeSync(path.join(prefDir, "firefox-branding.js"));
  }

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
  if (options.target === "windows") brandExecutables(binDir, log);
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
  Deno.writeFileSync(file, bytes);
  log("[hune] private_browsing.exe starts hune.exe");
}

/**
 * The runtime's browser defaults (Firefox's firefox.js with Floorp's
 * overrides) under Hune's name. Gecko reads every *.js file of
 * browser/defaults/preferences whatever its name, in reverse alphabetical
 * order, the last one winning (modules/libpref/Preferences.cpp,
 * pref_LoadPrefsInDir): hune.js, hune-branding.js, debugger.js keep the
 * order firefox.js, firefox-branding.js, debugger.js had.
 */
function huneDefaults(binDir: string): string {
  const dir = path.join(binDir, "browser/defaults/preferences");
  const huneJs = path.join(dir, "hune.js");
  const firefoxJs = path.join(dir, "firefox.js");
  if (existsSync(firefoxJs)) {
    // A firefox.js next to hune.js is a fresh copy from the runtime (the
    // dev tools rewrite it): it replaces the older hune.js.
    Deno.renameSync(firefoxJs, huneJs);
  }
  if (!existsSync(huneJs)) throw new Error(`not found: ${huneJs}`);
  return huneJs;
}

export function applyPrefs(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const huneJs = huneDefaults(binDir);
  let text = Deno.readTextFileSync(huneJs);
  // The marker's prefix: builds before the split named hune/prefs/hune.js.
  const begin = text.indexOf("// --- Hune prefs begin");
  if (begin >= 0) {
    const end = text.indexOf(PREF_END, begin);
    text = text.slice(0, begin).trimEnd() + "\n" +
      (end >= 0 ? text.slice(end + PREF_END.length) : "");
  }
  const prefs = huneprefs(options.prefsDir);
  text =
    `${text.trimEnd()}\n\n${PREF_BEGIN}\n${prefs.trimEnd()}\n${PREF_END}\n`;
  Deno.writeTextFileSync(huneJs, text);
  const count = prefs.split("\n").filter((l) => l.startsWith("pref(")).length;
  log(`[hune] prefs: ${count} defaults appended to hune.js`);
}

function applyPolicies(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const dst = path.join(binDir, "distribution", "policies.json");
  copyFile(path.join(HUNE_DIR, "policies", "policies.json"), dst);
  log("[hune] policies: distribution/policies.json written");
}

export function applyChrome(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const src = path.join(HUNE_DIR, "chrome");
  if (!existsSync(src)) return;
  const dst = path.join(binDir, "hune");
  if (existsSync(dst)) Deno.removeSync(dst, { recursive: true });
  copySync(src, dst);
  if (!options.testPage) {
    for (const ext of ["html", "css", "js"]) {
      Deno.removeSync(path.join(dst, "pages", `hune-test.${ext}`));
    }
  }
  // The passwords page's sign-in stub (pref hune.test.reauth) exists only in
  // test builds.
  const passwords = path.join(dst, "pages", "passwords.js");
  const source = Deno.readTextFileSync(passwords);
  const flag = "const TEST_BUILD = true;";
  if (!source.includes(flag)) throw new Error(`passwords.js lacks "${flag}"`);
  if (!options.testPage) {
    Deno.writeTextFileSync(
      passwords,
      source.replace(flag, "const TEST_BUILD = false;"),
    );
  }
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
export const RUNTIME_FIXES = [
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

/**
 * Files of the runtime that Hune does not use, each with what reads it in
 * Firefox 161 and why Hune never gets there (JOURNAL.md 2026-12-03,
 * "Install folder"). Removed when present, on every target.
 */
export const UNUSED_FILES: Record<string, string> = {
  "updater.exe":
    "Mozilla's MAR updater (UpdateService.sys.mjs): off by the DisableAppUpdate policy; Hune updates itself (HuneUpdate.sys.mjs)",
  "updater": "Linux build of the same updater",
  "updater.ini": "read by updater.exe only",
  "update-settings.ini": "MAR channel ids, read by updater.exe only",
  "precomplete": "file list of a complete MAR update, read by the updater",
  "removed-files": "files the updater deletes, read by the updater",
  "pingsender.exe":
    "sends telemetry pings at shutdown (TelemetrySend.sys.mjs): off by the DisableTelemetry policy",
  "pingsender": "Linux build of the same",
  "default-browser-agent.exe":
    "proxy run by a scheduled task to start <app>.exe --backgroundtask defaultagent (toolkit/mozapps/defaultagent/proxy); off by the DisableDefaultBrowserAgent policy, and it would look for floorp.exe. Setting Hune as default browser uses nsIDefaultAgent inside xul.dll, not this file",
  "uninstall/helper.exe":
    "the runtime's NSIS helper: nsWindowsShellService::SetDefaultBrowser runs it with /SetAsDefaultAppUser, and it would register the runtime's names for an executable Hune does not have (floorp.exe); Hune's installer registers hune.exe and the welcome and settings pages open Windows' default apps page (HuneDefaultBrowser.sys.mjs)",
  "browser/confused_fox.pdf":
    "only for the 'Open with' fallback of ShellService._setAsDefaultPDFHandlerWin, turned off by browser.shell.setDefaultPDFHandler.useOpenWith = false (hune.js)",
};

/** application.ini as hune.exe's compiled app data really is (rebrandLauncher). */
function applicationIni(text: string): string {
  const set: Record<string, string> = {
    Vendor: "Hune",
    Name: "Hune",
    RemotingName: "hune",
    Profile: "Hune",
  };
  return text
    .replace(
      /^(Vendor|Name|RemotingName|Profile)=.*$/gm,
      (_, k) => `${k}=${set[k]}`,
    )
    // Floorp's update server placeholder; nothing reads it (see above).
    .replace(/\n\[AppUpdate\]\nURL=.*\n?/, "\n");
}

/**
 * The install folder under Hune's names, without what Hune does not use:
 * a package check (hune/package.ts, checkFileNames) fails on any other
 * "firefox" or "floorp" file name outside the resource trees.
 */
function cleanInstallFolder(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  // Windows looks for <exe name>.VisualElementsManifest.xml next to the
  // executable (Start menu tile): firefox.* was never read for hune.exe.
  const tiles = path.join(binDir, "firefox.VisualElementsManifest.xml");
  if (existsSync(tiles)) {
    Deno.renameSync(
      tiles,
      path.join(binDir, "hune.VisualElementsManifest.xml"),
    );
  }
  let removed = 0;
  for (const name of Object.keys(UNUSED_FILES)) {
    const file = path.join(binDir, name);
    if (existsSync(file)) {
      Deno.removeSync(file);
      removed++;
    }
  }
  const uninstallDir = path.join(binDir, "uninstall");
  if (
    existsSync(uninstallDir) && ![...Deno.readDirSync(uninstallDir)].length
  ) {
    Deno.removeSync(uninstallDir);
  }
  // Not read when Hune starts (only with -app <file>), but it is the file
  // people open to see what the program is.
  const ini = path.join(binDir, "application.ini");
  if (existsSync(ini)) {
    const text = Deno.readTextFileSync(ini);
    const next = applicationIni(text);
    if (next !== text) Deno.writeTextFileSync(ini, next);
  }
  log(`[hune] install folder: ${removed} unused file(s) removed, names Hune`);
}

/**
 * Hune's version and release public key for the updater
 * (hune/chrome/modules/HuneUpdate.sys.mjs), written at packaging. No key
 * (`NONE-YET`): the updater stays off and makes no request. `packs`: the
 * files `package.ts --packs` took out of the package (hune/packs.ts), with
 * their size and SHA-256; none in a full package.
 */
export function buildModule(
  version: string,
  publicKey: string,
  packs: PackFile[] = [],
): string {
  const key = publicKey.trim() === "NONE-YET" ? "" : publicKey.trim();
  if (key) {
    const raw = Uint8Array.from(atob(key), (c) => c.charCodeAt(0));
    if (raw.length !== 32) {
      throw new Error("hune/release-public-key.txt is not an Ed25519 key");
    }
  }
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`hune/version.json: bad version ${version}`);
  }
  return [
    "// SPDX-License-Identifier: MPL-2.0",
    "// Written by hune/apply.ts from hune/version.json and",
    "// hune/release-public-key.txt. Do not edit.",
    `export const VERSION = ${JSON.stringify(version)};`,
    `export const PUBLIC_KEY = ${JSON.stringify(key)};`,
    `export const PACKS = ${JSON.stringify(packs)};`,
    "",
  ].join("\n");
}

function applyBuildModule(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const version = JSON.parse(
    Deno.readTextFileSync(path.join(HUNE_DIR, "version.json")),
  ).version;
  const key = Deno.readTextFileSync(
    path.join(HUNE_DIR, "release-public-key.txt"),
  );
  // A light package applied again keeps its pack list (hune/packs.ts).
  const list = path.join(binDir, PACK_LIST);
  const packs = existsSync(list)
    ? parsePackList(Deno.readTextFileSync(list))
    : [];
  const text = buildModule(version, key, packs);
  Deno.writeTextFileSync(
    path.join(binDir, "hune", "modules", "HuneBuild.mjs"),
    text,
  );
  log(
    `[hune] updater: version ${version}, ${
      text.includes('PUBLIC_KEY = ""')
        ? "no release key (updates off)"
        : "release key set"
    }`,
  );
}

/**
 * Hune's own licence and the list of third-party components, copied from
 * the repository root into the install folder (the portable zip and the
 * installer both ship that folder). The runtime's own notices stay where
 * they are (about:license, OpenH264-license.txt).
 */
export const LICENCE_FILES = ["LICENSE", "THIRD-PARTY-NOTICES.md"];

function installLicences(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const root = path.resolve(HUNE_DIR, "..", "..");
  for (const name of LICENCE_FILES) {
    Deno.copyFileSync(path.join(root, name), path.join(binDir, name));
  }
  log(`[hune] licences: ${LICENCE_FILES.join(", ")} copied into the package`);
}

/**
 * A new `browser/buildid2` for every folder Hune is applied to. Floorp's
 * runtime keeps the startup caches (compiled scripts, startupCache/) only
 * while the profile's copy of this file matches the install's
 * (toolkit/xre/nsAppRunner.cpp, "NORANEKO PATCH [updater]"); Hune's
 * HuneStartupCache.sys.mjs writes the profile copy. The caches are not
 * checked against the files themselves, so any new package must change
 * this id, or the first start after an update would run cached code of the
 * previous version.
 */
function applyBuildId(binDir: string, options: ApplyOptions): void {
  const log = options.log ?? console.log;
  const id = crypto.randomUUID();
  Deno.writeTextFileSync(path.join(binDir, "browser", "buildid2"), id);
  log(`[hune] build id: browser/buildid2 ${id}`);
}

export function applyHune(binDir: string, options: ApplyOptions): void {
  applyBranding(binDir, options);
  applyPrefs(binDir, options);
  applyPolicies(binDir, options);
  applyChrome(binDir, options);
  applyBuildModule(binDir, options);
  applyRuntimeFixes(binDir, options);
  cleanInstallFolder(binDir, options);
  installLicences(binDir, options);
  applyBuildId(binDir, options);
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
