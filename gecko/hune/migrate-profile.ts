// SPDX-License-Identifier: MPL-2.0
//
// Moves a session from Zen (or Firefox) into Hune's profile so sites stay
// signed in: cookies, saved passwords (logins.json with key4.db), site data
// (storage/default), permissions, certificates and their exceptions.
// Bookmarks and history (--history) and open tabs (--tabs) only on request:
// Hune's Import page already brings them in.
//
// Close both browsers first. Dry run by default: it lists what would be
// copied, names and sizes only, never a cookie, password or site address.
// --apply backs up Hune's whole profile next to it
// (<profile>.backup-<date>), then writes. Steps: gecko/TESTER.md, 3m.
//
//   deno run -A hune/migrate-profile.ts                  # dry run, Zen to Hune
//   deno run -A hune/migrate-profile.ts --apply
//   deno run -A hune/migrate-profile.ts --browser firefox
//   deno run -A hune/migrate-profile.ts --from <dir> --to <dir>
//   extra: --history  --tabs  --allow-newer
//
// --from and --to take a profile folder or a folder holding profiles.ini.

import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "@std/cli/parse-args";
import * as path from "@std/path";

export type Browser = "zen" | "firefox";

export class Refusal extends Error {}

const NAMES: Record<Browser | "hune", string> = {
  zen: "Zen",
  firefox: "Firefox",
  hune: "Hune",
};

const PROCESSES: Record<Browser | "hune", string[]> = {
  zen: ["zen.exe", "zen", "zen-bin"],
  firefox: ["firefox.exe", "firefox", "firefox-bin"],
  hune: ["hune.exe", "hune", "hune-bin"],
};

// Files a running Gecko profile holds; parent.lock on Windows, lock (a
// symlink) on Linux, .parentlock on macOS.
const LOCKS = ["parent.lock", "lock", ".parentlock"];

// Never copied: they would carry the other browser's settings, add-ons and
// interface into Hune, or make Hune think the profile comes from another
// version.
const KEPT: [string, string][] = [
  ["prefs.js", "settings"],
  ["user.js", "settings"],
  ["extensions", "add-ons"],
  ["extensions.json", "add-ons"],
  ["extension-preferences.json", "add-ons"],
  ["extension-settings.json", "add-ons"],
  ["addons.json", "add-ons"],
  ["addonStartup.json.lz4", "add-ons"],
  ["chrome", "interface styles"],
  ["compatibility.ini", "version of the profile"],
  ["times.json", "profile dates"],
  ["containers.json", "containers, Hune's spaces use their own"],
  ["search.json.mozlz4", "search engines"],
  ["xulstore.json", "window layout"],
  ["zen-sessions.jsonlz4", "Zen's own tabs"],
];

interface Group {
  key: string;
  label: string;
  files: string[];
  /** The group is skipped unless the source has all of these. */
  needs: string[];
  /** Opt-in: replaces data Hune already manages itself. */
  flag?: "history" | "tabs";
  /** Hune files removed when the source lacks them (tied to a replaced key). */
  stale?: string[];
}

const GROUPS: Group[] = [
  {
    key: "cookies",
    label: "cookies (signed-in sites)",
    files: ["cookies.sqlite"],
    needs: ["cookies.sqlite"],
  },
  {
    key: "passwords",
    label: "saved passwords and their key",
    files: ["logins.json", "logins-backup.json", "key4.db"],
    needs: ["logins.json", "key4.db"],
    stale: ["logins-backup.json"],
  },
  {
    key: "certificates",
    label: "certificates and exceptions",
    files: ["cert9.db", "cert_override.txt"],
    needs: [],
  },
  {
    key: "permissions",
    label: "site permissions",
    files: ["permissions.sqlite"],
    needs: ["permissions.sqlite"],
  },
  {
    key: "history",
    label: "bookmarks, history and their icons (replaces Hune's)",
    files: ["places.sqlite", "favicons.sqlite"],
    needs: ["places.sqlite"],
    flag: "history",
  },
  {
    key: "tabs",
    label: "open tabs (replaces Hune's, spaces included)",
    files: ["sessionstore.jsonlz4"],
    needs: ["sessionstore.jsonlz4"],
    flag: "tabs",
  },
];

const SQLITE = /\.(sqlite|db)$/;
const SIDECARS = ["-wal", "-journal"]; // -shm is an index rebuilt on open
const DEST_SIDECARS = ["-wal", "-shm", "-journal"];

// Site data of the default context only: Zen's containers and add-ons have
// no counterpart in Hune (each add-on gets a new id per profile).
const SITE = /^https?\+\+\+/;
const SCOPED = /\^.*(userContextId|privateBrowsingId)=/;

// Rows Hune keeps from its own profile and never takes from the source:
// container cookies (Hune's spaces), add-on and container permissions.
const COOKIE_SCOPED =
  "(originAttributes LIKE '%userContextId=%' OR originAttributes LIKE '%privateBrowsingId=%')";
const PERM_SCOPED =
  "(origin LIKE 'moz-extension:%' OR origin LIKE '%userContextId=%')";

// ---------------------------------------------------------------- files

function exists(p: string): boolean {
  try {
    Deno.lstatSync(p);
    return true;
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return false;
    throw e;
  }
}

function size(p: string): number {
  const s = Deno.lstatSync(p);
  if (!s.isDirectory) return s.size;
  let total = 0;
  for (const e of Deno.readDirSync(p)) total += size(path.join(p, e.name));
  return total;
}

function copyTree(src: string, dst: string, skip?: (name: string) => boolean) {
  Deno.mkdirSync(dst, { recursive: true });
  for (const e of Deno.readDirSync(src)) {
    if (skip?.(e.name)) continue;
    const from = path.join(src, e.name);
    const to = path.join(dst, e.name);
    if (e.isDirectory) copyTree(from, to, skip);
    else if (e.isFile) Deno.copyFileSync(from, to);
  }
}

function remove(p: string) {
  if (exists(p)) Deno.removeSync(p, { recursive: true });
}

export function human(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

/** Error text without any site folder name (they are site addresses). */
export function redact(text: string): string {
  return text.replace(
    /(storage[\\/](default|permanent|temporary)[\\/])[^\s'"]*/g,
    "$1<site>",
  );
}

// ------------------------------------------------------------- profiles

export function parseIni(text: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  let current: Record<string, string> | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(";") || line.startsWith("#")) continue;
    const section = /^\[(.+)\]$/.exec(line);
    if (section) {
      current = {};
      out.set(section[1], current);
    } else if (current) {
      const eq = line.indexOf("=");
      if (eq > 0) current[line.slice(0, eq)] = line.slice(eq + 1);
    }
  }
  return out;
}

/** Folder holding profiles.ini for a browser, from the OS conventions. */
export function profileRoot(app: Browser | "hune"): string {
  const os = Deno.build.os;
  if (os === "windows") {
    const appData = Deno.env.get("APPDATA");
    if (!appData) throw new Refusal("APPDATA is not set: use --from and --to.");
    const rel = { zen: "zen", firefox: "Mozilla\\Firefox", hune: "Hune" }[app];
    return path.join(appData, rel);
  }
  const home = Deno.env.get("HOME");
  if (os !== "linux" || !home) {
    throw new Refusal(
      "Profiles are found on Windows and Linux only: use --from and --to.",
    );
  }
  const rel = { zen: ".zen", firefox: ".mozilla/firefox", hune: ".hune" }[app];
  return path.join(home, rel);
}

function looksLikeProfile(dir: string): boolean {
  return ["prefs.js", "times.json", "compatibility.ini"].some((f) =>
    exists(path.join(dir, f))
  );
}

function lastUsed(dir: string): number {
  for (const f of ["prefs.js", "times.json"]) {
    try {
      return Deno.statSync(path.join(dir, f)).mtime?.getTime() ?? 0;
    } catch {
      // next
    }
  }
  return 0;
}

export interface Found {
  dir: string;
  /** Other profiles that could have been the default. */
  others: number;
}

/**
 * The profile a browser starts with: the Default of its [Install…]
 * section (one per install folder), else the [Profile…] marked Default=1,
 * else the only profile. Several installs: the one used last.
 */
export function defaultProfile(root: string): Found {
  const ini = path.join(root, "profiles.ini");
  if (!exists(ini)) {
    throw new Refusal(
      `No profiles.ini in ${root}: start that browser once, close it, run again.`,
    );
  }
  const sections = parseIni(Deno.readTextFileSync(ini));
  const resolve = (p: string, relative = true) =>
    relative && !path.isAbsolute(p) ? path.join(root, ...p.split("/")) : p;
  const installs = new Set<string>();
  const marked: string[] = [];
  const all: string[] = [];
  for (const [name, v] of sections) {
    if (/^Install/.test(name) && v.Default) installs.add(resolve(v.Default));
    if (/^Profile\d+$/.test(name) && v.Path) {
      const dir = resolve(v.Path, v.IsRelative !== "0");
      all.push(dir);
      if (v.Default === "1") marked.push(dir);
    }
  }
  for (const list of [[...installs], marked, all.length === 1 ? all : []]) {
    const found = list.filter((d) => exists(d) && looksLikeProfile(d));
    if (!found.length) continue;
    found.sort((a, b) => lastUsed(b) - lastUsed(a));
    return { dir: found[0], others: new Set(all).size - 1 };
  }
  throw new Refusal(
    `No default profile in ${ini}: pass the profile folder with --from or --to.`,
  );
}

/** A profile folder, or a folder with profiles.ini resolved to its default. */
export function resolveProfile(dir: string): Found {
  if (exists(path.join(dir, "profiles.ini"))) return defaultProfile(dir);
  if (!exists(dir)) throw new Refusal(`${dir} does not exist.`);
  if (!looksLikeProfile(dir)) {
    throw new Refusal(
      `${dir} is not a profile folder (no prefs.js, times.json or compatibility.ini).`,
    );
  }
  return { dir, others: 0 };
}

export function lockOf(dir: string): string | null {
  return LOCKS.find((f) => exists(path.join(dir, f))) ?? null;
}

/** Process names running now, lower case; null when they cannot be listed. */
export async function runningProcesses(): Promise<string[] | null> {
  try {
    if (Deno.build.os === "windows") {
      const out = await new Deno.Command("tasklist", {
        args: ["/FO", "CSV", "/NH"],
        stdout: "piped",
        stderr: "null",
      }).output();
      if (!out.success) return null;
      return new TextDecoder().decode(out.stdout).split(/\r?\n/)
        .map((l) => /^"([^"]+)"/.exec(l)?.[1]?.toLowerCase())
        .filter((n): n is string => !!n);
    }
    const out = await new Deno.Command("ps", {
      args: ["-A", "-o", "comm="],
      stdout: "piped",
      stderr: "null",
    }).output();
    if (!out.success) return null;
    return new TextDecoder().decode(out.stdout).split("\n")
      .map((l) => path.basename(l.trim()).toLowerCase()).filter(Boolean);
  } catch {
    return null;
  }
}

/** Major Gecko version that last ran the profile (prefs.js), or null. */
export function geckoVersion(dir: string): number | null {
  try {
    const prefs = Deno.readTextFileSync(path.join(dir, "prefs.js"));
    const m = /user_pref\("extensions\.lastPlatformVersion",\s*"(\d+)[^"]*"\);/
      .exec(
        prefs,
      );
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------ primary password

interface Tlv {
  tag: number;
  value: Uint8Array;
  kids: Tlv[];
}

function der(bytes: Uint8Array): Tlv[] {
  const out: Tlv[] = [];
  let i = 0;
  while (i < bytes.length) {
    const tag = bytes[i++];
    let len = bytes[i++];
    if (len & 0x80) {
      const n = len & 0x7f;
      len = 0;
      for (let k = 0; k < n; k++) len = len * 256 + bytes[i++];
    }
    if (i + len > bytes.length) throw new Error("truncated DER");
    const value = bytes.subarray(i, i + len);
    out.push({ tag, value, kids: tag & 0x20 ? der(value) : [] });
    i += len;
  }
  return out;
}

function oid(v: Uint8Array): string {
  const parts = [Math.floor(v[0] / 40), v[0] % 40];
  let n = 0;
  for (const b of v.subarray(1)) {
    n = n * 128 + (b & 0x7f);
    if (!(b & 0x80)) {
      parts.push(n);
      n = 0;
    }
  }
  return parts.join(".");
}

function int(v: Uint8Array): number {
  return v.reduce((n, b) => n * 256 + b, 0);
}

const PBES2 = "1.2.840.113549.1.5.13";
const HMAC: Record<string, string> = {
  "1.2.840.113549.2.7": "SHA-1",
  "1.2.840.113549.2.9": "SHA-256",
};

/**
 * Whether key4.db has a primary password: NSS stores "password-check"
 * encrypted with a key derived from the password (PBES2: PBKDF2 over
 * SHA-1(global salt + password), AES-256-CBC). If the empty password opens
 * it, there is none. Only the empty password is ever tried.
 */
export async function primaryPassword(
  key4: string,
): Promise<"none" | "set" | "unknown"> {
  let item1: Uint8Array<ArrayBuffer>, item2: Uint8Array<ArrayBuffer>;
  const db = new DatabaseSync(key4, { readOnly: true });
  try {
    const row = db.prepare(
      "SELECT item1, item2 FROM metaData WHERE id = 'password'",
    ).get() as { item1: Uint8Array; item2: Uint8Array } | undefined;
    if (!row) return "unknown";
    item1 = new Uint8Array(row.item1);
    item2 = new Uint8Array(row.item2);
  } catch {
    return "unknown";
  } finally {
    db.close();
  }
  try {
    const [top] = der(item2);
    const [algo, ct] = top.kids;
    if (oid(algo.kids[0].value) !== PBES2) return "unknown";
    const [kdf, enc] = algo.kids[1].kids;
    const [salt, iter, keyLen, prf] = kdf.kids[1].kids;
    const hash = prf ? HMAC[oid(prf.kids[0].value)] : "SHA-1";
    if (!hash) return "unknown";
    const iv = new Uint8Array([0x04, 0x0e, ...enc.kids[1].value]);
    const k = await crypto.subtle.digest("SHA-1", item1);
    const base = await crypto.subtle.importKey("raw", k, "PBKDF2", false, [
      "deriveBits",
    ]);
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash,
        salt: new Uint8Array(salt.value),
        iterations: int(iter.value),
      },
      base,
      int(keyLen.value) * 8,
    );
    const aes = await crypto.subtle.importKey("raw", bits, "AES-CBC", false, [
      "decrypt",
    ]);
    try {
      const clear = await crypto.subtle.decrypt(
        { name: "AES-CBC", iv },
        aes,
        new Uint8Array(ct.value),
      );
      return new TextDecoder().decode(clear) === "password-check"
        ? "none"
        : "set";
    } catch {
      return "set"; // wrong key: the padding does not check out
    }
  } catch {
    return "unknown";
  }
}

// ----------------------------------------------------------------- plan

export interface Entry {
  group: string;
  name: string;
  size: number;
}

export interface Plan {
  entries: Entry[];
  sites: string[];
  sitesSize: number;
  kept: [string, string][];
  skippedGroups: string[];
}

function siteFolders(profile: string): string[] {
  const dir = path.join(profile, "storage", "default");
  if (!exists(dir)) return [];
  return [...Deno.readDirSync(dir)]
    .filter((e) => e.isDirectory && SITE.test(e.name) && !SCOPED.test(e.name))
    .map((e) => e.name)
    .sort();
}

export function makePlan(
  from: string,
  flags: { history: boolean; tabs: boolean },
): Plan {
  const entries: Entry[] = [];
  const skippedGroups: string[] = [];
  for (const g of GROUPS) {
    if (g.flag && !flags[g.flag]) continue;
    if (!g.needs.every((f) => exists(path.join(from, f)))) {
      skippedGroups.push(g.label);
      continue;
    }
    for (const f of g.files) {
      const p = path.join(from, f);
      if (!exists(p)) continue;
      let n = size(p);
      for (const s of SIDECARS) if (exists(p + s)) n += size(p + s);
      entries.push({ group: g.key, name: f, size: n });
    }
  }
  const sites = siteFolders(from);
  const sitesSize = sites.reduce(
    (n, s) => n + size(path.join(from, "storage", "default", s)),
    0,
  );
  const kept = KEPT.filter(([f]) => exists(path.join(from, f)));
  if (!flags.history && exists(path.join(from, "places.sqlite"))) {
    kept.push(["places.sqlite", "use --history, or Hune's Import page"]);
  }
  if (!flags.tabs && exists(path.join(from, "sessionstore.jsonlz4"))) {
    kept.push(["sessionstore.jsonlz4", "use --tabs, or Hune's Import page"]);
  }
  return { entries, sites, sitesSize, kept, skippedGroups };
}

// ---------------------------------------------------------------- sqlite

/** Copies a database and its journal into `dir`, folded into one file. */
function stageDb(src: string, dst: string): void {
  Deno.copyFileSync(src, dst);
  for (const s of SIDECARS) {
    if (exists(src + s)) Deno.copyFileSync(src + s, dst + s);
  }
  const db = new DatabaseSync(dst);
  try {
    db.prepare("SELECT count(*) FROM sqlite_master").get(); // replays a journal
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
  for (const s of DEST_SIDECARS) remove(dst + s);
}

function userVersion(db: DatabaseSync, schema = "main"): number {
  const row = db.prepare(`PRAGMA ${schema}.user_version`).get() as {
    user_version: number;
  };
  return row.user_version;
}

function columns(db: DatabaseSync, schema: string, table: string): string[] {
  return (db.prepare(`PRAGMA ${schema}.table_info(${table})`).all() as {
    name: string;
  }[]).map((c) => c.name).filter((c) => c !== "id");
}

/**
 * The source's rows minus the scoped ones, plus Hune's rows the source does
 * not have (Hune's spaces and add-ons). Hune's rows are kept only when both
 * files have the same schema; otherwise the backup keeps them.
 */
function mergeTable(
  staged: string,
  hune: string | null,
  table: string,
  scoped: string,
  notIn: string,
): "merged" | "replaced" {
  const db = new DatabaseSync(staged);
  try {
    db.exec(`DELETE FROM ${table} WHERE ${scoped}`);
    if (!hune) return "replaced";
    db.exec(`ATTACH DATABASE '${hune.replaceAll("'", "''")}' AS hune`);
    try {
      if (userVersion(db) !== userVersion(db, "hune")) return "replaced";
      const cols = columns(db, "main", table);
      const theirs = columns(db, "hune", table);
      if (cols.join() !== theirs.join()) return "replaced";
      const list = cols.join(", ");
      db.exec(
        `INSERT OR IGNORE INTO main.${table} (${list})
           SELECT ${list} FROM hune.${table} h WHERE ${notIn} ORDER BY h.rowid`,
      );
      return "merged";
    } finally {
      db.exec("DETACH DATABASE hune");
    }
  } finally {
    db.close();
  }
}

/** cert_override.txt: every exception of both, the source's on a clash. */
export function mergeOverrides(source: string, hune: string): string {
  const header: string[] = [];
  const rows = new Map<string, string>();
  for (const text of [hune, source]) {
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      if (line.startsWith("#")) {
        if (!header.includes(line)) header.push(line);
        continue;
      }
      const [host, algo] = line.split("\t");
      rows.set(`${host}\t${algo}`, line);
    }
  }
  return [...header, ...rows.values()].join("\n") + "\n";
}

// ---------------------------------------------------------------- run

export interface Options {
  from: string;
  to: string;
  browser: Browser;
  apply: boolean;
  history: boolean;
  tabs: boolean;
  allowNewer: boolean;
  /** Where temporary copies go (removed at the end, even on error). */
  tempRoot?: string;
  /** Process names running now; null when unknown. Tests pass a stub. */
  running?: () => Promise<string[] | null>;
  now?: Date;
  log?: (line: string) => void;
}

export interface Result {
  plan: Plan;
  backup: string | null;
  primary: "none" | "set" | "unknown" | "no passwords";
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-` +
    `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function backupPath(profile: string, now: Date): string {
  const base = `${profile}.backup-${stamp(now)}`;
  let out = base;
  for (let i = 2; exists(out); i++) out = `${base}-${i}`;
  return out;
}

export async function migrate(o: Options): Promise<Result> {
  const log = o.log ?? console.log;
  const src = NAMES[o.browser];
  const from = path.resolve(o.from);
  const to = path.resolve(o.to);
  if (Deno.realPathSync(from) === Deno.realPathSync(to)) {
    throw new Refusal("--from and --to are the same profile.");
  }

  for (const [dir, name] of [[from, src], [to, "Hune"]]) {
    const lock = lockOf(dir);
    if (lock) {
      throw new Refusal(
        `${name} looks open: ${path.join(dir, lock)} exists. Close ${name} ` +
          `(every window) and run again. If it is closed, a crash left the ` +
          `file behind: delete it, then run again.`,
      );
    }
  }
  const procs = await (o.running ?? runningProcesses)();
  if (procs === null) {
    log("Warning: could not list running programs; relying on lock files.");
  } else {
    for (const app of [o.browser, "hune"] as const) {
      if (PROCESSES[app].some((p) => procs.includes(p))) {
        throw new Refusal(
          `${NAMES[app]} is running. Close it (check the tray and Task ` +
            `Manager), then run again.`,
        );
      }
    }
  }

  const vFrom = geckoVersion(from);
  const vTo = geckoVersion(to);
  log(`From  ${from}  (${src}, engine ${vFrom ?? "unknown"})`);
  log(`To    ${to}  (Hune, engine ${vTo ?? "unknown"})`);
  let newer = false;
  if (vFrom === null || vTo === null) {
    log(
      "Warning: the engine version of a profile is unknown; start and close " +
        "both browsers once, then run again to have it checked.",
    );
  } else if (vFrom > vTo) {
    newer = true;
    log(
      `Warning: ${src} runs a newer engine (${vFrom}) than Hune (${vTo}). ` +
        "Hune may refuse or reset data written by a newer engine " +
        "(compatibility.ini is never copied, so the profile still opens).",
    );
  }

  const plan = makePlan(from, o);
  log("");
  log(o.apply ? "Copying into Hune:" : "Would copy into Hune:");
  for (const g of GROUPS) {
    const rows = plan.entries.filter((e) => e.group === g.key);
    if (!rows.length) continue;
    log(`  ${g.label}`);
    for (const e of rows) log(`    ${e.name.padEnd(24)} ${human(e.size)}`);
  }
  if (plan.sites.length) {
    log("  site data (local storage, IndexedDB)");
    log(
      `    storage/default          ${plan.sites.length} site folder(s), ` +
        human(plan.sitesSize),
    );
  }
  for (const s of plan.skippedGroups) log(`  (nothing to copy: ${s})`);
  log("Kept from Hune, not copied:");
  for (const [f, why] of plan.kept) log(`    ${f.padEnd(24)} ${why}`);
  log(
    "    containers and add-on data of " + src +
      " (no counterpart in Hune)",
  );

  const huneLogins = path.join(to, "logins.json");
  const passwords = plan.entries.some((e) => e.group === "passwords");
  if (passwords && exists(huneLogins)) {
    const n =
      (Deno.readTextFileSync(huneLogins).match(/"encryptedPassword"/g) ?? [])
        .length;
    if (n) {
      log(
        `Note: Hune's own ${n} saved password(s) are replaced; they stay in the backup.`,
      );
    }
  }

  const temp = Deno.makeTempDirSync({
    dir: o.tempRoot,
    prefix: "hune-migrate-",
  });
  let backup: string | null = null;
  let primary: Result["primary"] = "no passwords";
  let writing = false;
  try {
    if (passwords) {
      const key4 = path.join(temp, "key4.db");
      stageDb(path.join(from, "key4.db"), key4);
      primary = await primaryPassword(key4);
      log("");
      if (primary === "set") {
        log(
          `Primary password: ${src} has one. The passwords stay locked with ` +
            "it: Hune asks for the same primary password to show or fill them.",
        );
      } else if (primary === "none") {
        log("Primary password: none.");
      } else {
        log(
          "Primary password: could not tell. If Hune asks for one, it is " +
            `the one you set in ${src}.`,
        );
      }
    }

    if (!o.apply) {
      log("");
      log("Dry run: nothing was written. Run again with --apply to copy.");
      if (newer && !o.allowNewer) {
        log(`--apply will refuse unless --allow-newer is added.`);
      }
      return { plan, backup, primary };
    }
    if (newer && !o.allowNewer) {
      throw new Refusal(
        `${src}'s engine is newer than Hune's: nothing was written. ` +
          "Add --allow-newer to copy anyway (the backup lets you go back).",
      );
    }

    // Everything that needs work is prepared in `temp` first: nothing in
    // Hune's profile changes until it is all ready.
    const staged = new Map<string, string>();
    const notes: string[] = [];
    for (const e of plan.entries) {
      const s = path.join(from, e.name);
      const d = path.join(temp, "stage", e.name);
      Deno.mkdirSync(path.dirname(d), { recursive: true });
      if (SQLITE.test(e.name)) stageDb(s, d);
      else Deno.copyFileSync(s, d);
      staged.set(e.name, d);
    }
    const huneCopy = (name: string) => {
      const p = path.join(to, name);
      if (!exists(p)) return null;
      const d = path.join(temp, "hune", name);
      Deno.mkdirSync(path.dirname(d), { recursive: true });
      stageDb(p, d);
      return d;
    };
    for (
      const [name, table, scoped, notIn] of [
        ["cookies.sqlite", "moz_cookies", COOKIE_SCOPED, "1"],
        [
          "permissions.sqlite",
          "moz_perms",
          PERM_SCOPED,
          "NOT EXISTS (SELECT 1 FROM main.moz_perms m WHERE m.origin = h.origin AND m.type = h.type)",
        ],
      ] as const
    ) {
      const s = staged.get(name);
      if (!s) continue;
      const how = mergeTable(s, huneCopy(name), table, scoped, notIn);
      if (how === "replaced" && exists(path.join(to, name))) {
        notes.push(
          `${name}: the schemas differ, Hune's own entries are only in the backup.`,
        );
      }
    }
    const override = staged.get("cert_override.txt");
    const huneOverride = path.join(to, "cert_override.txt");
    if (override && exists(huneOverride)) {
      Deno.writeTextFileSync(
        override,
        mergeOverrides(
          Deno.readTextFileSync(override),
          Deno.readTextFileSync(huneOverride),
        ),
      );
    }

    backup = backupPath(to, o.now ?? new Date());
    log("");
    log(`Backing up Hune's profile to ${backup} ...`);
    copyTree(to, backup);

    writing = true;
    for (const e of plan.entries) {
      const d = path.join(to, e.name);
      for (const s of DEST_SIDECARS) remove(d + s);
      Deno.copyFileSync(staged.get(e.name)!, d);
    }
    for (const g of GROUPS) {
      if (!plan.entries.some((e) => e.group === g.key)) continue;
      for (const f of g.stale ?? []) {
        if (!staged.has(f)) remove(path.join(to, f));
      }
    }
    if (plan.sites.length) {
      const dst = path.join(to, "storage", "default");
      Deno.mkdirSync(dst, { recursive: true });
      for (const site of plan.sites) {
        remove(path.join(dst, site));
        copyTree(
          path.join(from, "storage", "default", site),
          path.join(dst, site),
          (n) => n.endsWith("-shm"),
        );
      }
      // The quota manager trusts its usage cache in storage.sqlite; this is
      // its own statement to make it scan the folders again at next start.
      const qm = path.join(to, "storage.sqlite");
      if (exists(qm)) {
        const db = new DatabaseSync(qm);
        try {
          const has = db.prepare(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cache'",
          ).get();
          if (has) db.exec("UPDATE cache SET valid = 0 WHERE valid != 0");
        } finally {
          db.close();
        }
      }
    }
    writing = false;
    for (const n of notes) log(`Note: ${n}`);
    log("");
    log("Done. Start Hune and check that you are still signed in.");
    log("To go back: close Hune, then rename the folders:");
    log(`  ${to}  ->  ${path.basename(to)}.migrated`);
    log(`  ${backup}  ->  ${path.basename(to)}`);
    return { plan, backup, primary };
  } catch (e) {
    if (writing && backup) {
      log(
        `Stopped while writing: Hune's profile is half copied. Restore the ` +
          `backup ${backup} (gecko/TESTER.md, 3m).`,
      );
    }
    throw e;
  } finally {
    Deno.removeSync(temp, { recursive: true });
  }
}

if (import.meta.main) {
  const args = parseArgs(Deno.args, {
    boolean: ["apply", "history", "tabs", "allow-newer", "help"],
    string: ["from", "to", "browser"],
    default: { browser: "zen" },
  });
  if (args.help) {
    console.log(
      "deno run -A hune/migrate-profile.ts [--apply] [--browser zen|firefox] " +
        "[--from <dir>] [--to <dir>] [--history] [--tabs] [--allow-newer]",
    );
    Deno.exit(0);
  }
  try {
    if (args.browser !== "zen" && args.browser !== "firefox") {
      throw new Refusal("--browser is zen or firefox.");
    }
    const browser = args.browser as Browser;
    const from = resolveProfile(args.from ?? profileRoot(browser));
    const to = resolveProfile(args.to ?? profileRoot("hune"));
    for (const [f, name] of [[from, NAMES[browser]], [to, "Hune"]] as const) {
      if (f.others) {
        console.log(
          `${name}: ${f.others} other profile(s) exist; using the one used ` +
            "last. Pass another with --from / --to.",
        );
      }
    }
    await migrate({
      from: from.dir,
      to: to.dir,
      browser,
      apply: args.apply,
      history: args.history,
      tabs: args.tabs,
      allowNewer: args["allow-newer"],
    });
  } catch (e) {
    if (e instanceof Refusal) {
      console.error(e.message);
      Deno.exit(2);
    }
    console.error(
      "Error: " + redact(e instanceof Error ? e.message : String(e)),
    );
    Deno.exit(1);
  }
}
