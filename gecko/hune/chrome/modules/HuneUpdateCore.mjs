// SPDX-License-Identifier: MPL-2.0
//
// The parts of Hune's updater (HuneUpdate.sys.mjs) that need no browser:
// the signed release manifest written by hune/release.ts, the order of
// versions, the file to download and the install script. Deno's unit tests
// import this same file (hune/update_test.ts).

/** A manifest is a few hundred bytes; anything far larger is refused. */
export const MANIFEST_MAX_BYTES = 64 * 1024;

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** @typedef {{ name: string, size: number, sha256: string }} ReleaseFile */
/**
 * @typedef {{ product: string, version: string, date: string,
 *   seq: number, files: ReleaseFile[], rollout?: number }} ReleaseBody
 *   seq: when the manifest was signed (UTC milliseconds), higher at every
 *   signing; the browser refuses one lower than the highest it has seen
 *   (checkSeq), so an older signed manifest cannot be served again
 *   rollout: the share of installs, 0 to 100, offered this release
 *   (staged rollout, docs/releases.md); absent means 100
 */

/**
 * The exact bytes that are signed: the body's JSON with sorted keys, as
 * `canonical` in hune/release.ts (the unit tests compare both).
 * @param {unknown} body
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function canonical(body) {
  /** @type {(v: unknown) => unknown} */
  const sortKeys = (v) =>
    Array.isArray(v)
      ? v.map(sortKeys)
      : v && typeof v === "object"
      ? Object.fromEntries(
        Object.keys(v).sort().map((
          k,
        ) => [k, sortKeys(/** @type {Record<string, unknown>} */ (v)[k])]),
      )
      : v;
  return new Uint8Array(
    new TextEncoder().encode(JSON.stringify(sortKeys(body))),
  );
}

/** @param {string} text */
function base64Bytes(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/**
 * Reads a manifest's text. Returns `{ body, signature }` or throws with the
 * reason: anything not shaped as hune/release.ts writes it is refused
 * before its signature is even checked.
 * @param {unknown} text
 * @returns {{ body: ReleaseBody, signature: string }}
 */
export function parseManifest(text) {
  if (typeof text !== "string" || text.length > MANIFEST_MAX_BYTES) {
    throw new Error("manifest too large");
  }
  const json = JSON.parse(text);
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new Error("manifest is not an object");
  }
  const { signature, ...body } = json;
  if (typeof signature !== "string" || !signature) {
    throw new Error("manifest has no signature");
  }
  if (body.product !== "hune") throw new Error("not a Hune manifest");
  if (typeof body.version !== "string" || !VERSION.test(body.version)) {
    throw new Error("manifest version not understood");
  }
  if (!Array.isArray(body.files) || !body.files.length) {
    throw new Error("manifest lists no file");
  }
  for (const f of body.files) {
    if (
      !f || typeof f.name !== "string" || !FILE_NAME.test(f.name) ||
      !Number.isSafeInteger(f.size) || f.size <= 0 ||
      typeof f.sha256 !== "string" || !SHA256.test(f.sha256)
    ) {
      throw new Error("manifest file entry not understood");
    }
  }
  if (
    body.rollout !== undefined &&
    !(Number.isInteger(body.rollout) && body.rollout >= 0 &&
      body.rollout <= 100)
  ) {
    throw new Error("manifest rollout not understood");
  }
  if (!Number.isSafeInteger(body.seq) || body.seq <= 0) {
    throw new Error("manifest seq not understood");
  }
  return { body, signature };
}

/**
 * Replay guard: a signed manifest whose `seq` is lower than the highest
 * this install has seen is an older manifest served again (a rollout
 * stopped at 0, then the earlier manifest at 100). Equal is the same
 * manifest read at another launch. Returns whether it is taken and the
 * text to keep.
 * @param {number} seq the manifest's signed seq
 * @param {string} saved the pref's value (hune.update.seq)
 * @returns {{ ok: boolean, saved: string }}
 */
export function checkSeq(seq, saved) {
  const seen = /^\d{1,16}$/.test(saved) ? Number(saved) : 0;
  if (seq < seen) return { ok: false, saved };
  return { ok: true, saved: String(seq) };
}

/**
 * Staged rollout without telemetry: each install draws a number from 1 to
 * 100 once per version, kept in a pref as `<version>:<n>`, and takes the
 * release only when that number is at most the signed `rollout`. Raising
 * the rollout later reaches the installs that drew a higher number; the
 * same install keeps its number for that version. Returns the number and
 * the text to keep.
 * @param {string} saved the pref's value (hune.update.rolloutDraw)
 * @param {string} version the release's version
 * @param {() => number} [random] in [0, 1)
 * @returns {{ draw: number, saved: string }}
 */
export function rolloutDraw(saved, version, random = Math.random) {
  const m = /^(.+):(\d{1,3})$/.exec(saved);
  if (m && m[1] === version) {
    const draw = Number(m[2]);
    if (draw >= 1 && draw <= 100) return { draw, saved };
  }
  const draw = Math.min(100, 1 + Math.floor(random() * 100));
  return { draw, saved: `${version}:${draw}` };
}

/**
 * Whether an install with this draw (1 to 100) takes the release: always
 * when the manifest has no rollout, never at 0.
 * @param {ReleaseBody} body
 * @param {number} draw
 */
export function inRollout(body, draw) {
  return draw <= (body.rollout ?? 100);
}

/**
 * True when `signature` is the Ed25519 signature of `body` by the key
 * (base64, 32 raw bytes). False for any other signature, key or body.
 * @param {ReleaseBody} body
 * @param {string} signature
 * @param {string} publicKey
 * @returns {Promise<boolean>}
 */
export async function verifyManifest(body, signature, publicKey) {
  let key;
  let sig;
  try {
    const raw = base64Bytes(publicKey);
    sig = base64Bytes(signature);
    if (raw.length !== 32 || sig.length !== 64) return false;
    key = await crypto.subtle.importKey(
      "raw",
      raw,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
  } catch {
    return false;
  }
  return crypto.subtle.verify("Ed25519", key, sig, canonical(body));
}

/**
 * Semantic version order (semver.org 11): -1, 0 or 1.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareVersions(a, b) {
  const pa = VERSION.exec(a);
  const pb = VERSION.exec(b);
  if (!pa || !pb) throw new Error(`version not understood: ${pa ? b : a}`);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d) return Math.sign(d);
  }
  const ra = pa[4];
  const rb = pb[4];
  if (ra === rb) return 0;
  if (ra === undefined) return 1; // 1.0.0 > 1.0.0-beta
  if (rb === undefined) return -1;
  const xa = ra.split(".");
  const xb = rb.split(".");
  for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
    if (xa[i] === undefined) return -1;
    if (xb[i] === undefined) return 1;
    if (xa[i] === xb[i]) continue;
    const na = /^\d+$/.test(xa[i]);
    const nb = /^\d+$/.test(xb[i]);
    if (na && nb) return Math.sign(Number(xa[i]) - Number(xb[i]));
    if (na) return -1;
    if (nb) return 1;
    return xa[i] < xb[i] ? -1 : 1;
  }
  return 0;
}

/**
 * The portable zip of this platform in a manifest, or null.
 * @param {ReleaseBody} body
 * @param {string} [target]
 * @returns {ReleaseFile | null}
 */
export function pickFile(body, target = "windows") {
  return body.files.find((f) =>
    f.name.endsWith(`-${target}-x86_64-portable.zip`)
  ) ?? null;
}

/**
 * Whether a downloaded file is the one the signed manifest describes:
 * same size and same SHA-256 (lowercase hex). Returns the reason it is
 * not, or "" when it is.
 * @param {ReleaseFile} file
 * @param {number} size
 * @param {string} sha256
 * @returns {string}
 */
export function checkDownload(file, size, sha256) {
  if (size !== file.size) return `size ${size}, expected ${file.size}`;
  if (sha256 !== file.sha256) return "sha256 differs from the manifest";
  return "";
}

/**
 * The per-file list of this platform in a manifest (written by
 * `release.ts files`), or null. Its SHA-256 in the signed manifest is what
 * makes the list, and every file hash in it, trusted.
 * @param {ReleaseBody} body
 * @param {string} [target]
 * @returns {ReleaseFile | null}
 */
export function pickIndex(body, target = "windows") {
  return body.files.find((f) =>
    f.name.endsWith(`-${target}-x86_64-files.json.gz`)
  ) ?? null;
}

/** The per-file list is about 2 MB for 13,000 files; far larger is refused. */
export const INDEX_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Above either limit, the full zip is downloaded instead of single files
 * (a runtime update changes most of the folder). The install script copies
 * one file per line; the zip is one download and one unpack.
 */
export const MAX_CHANGED_FILES = 2000;
export const MAX_CHANGED_RATIO = 0.5;

const SEGMENT = /^[A-Za-z0-9_+@-][A-Za-z0-9._+@-]*$/;
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(\.|$)/i;

/**
 * A path inside the install folder as the per-file list writes it:
 * relative, "/" between folders, no "." or ".." part, no drive, no space
 * and none of the characters cmd.exe or Windows treat specially. Every
 * file of the package passes (12,958 files checked on 0.1.0-gecko.1).
 * @param {unknown} path
 */
export function safeRelativePath(path) {
  if (typeof path !== "string" || !path || path.length > 200) return false;
  return path.split("/").every((part) =>
    SEGMENT.test(part) && !part.endsWith(".") && !DEVICE.test(part)
  );
}

/**
 * Installer files next to hune.exe (hune/installer/hune.iss), kept.
 * @param {string} path
 */
export function installerFile(path) {
  return /^unins\d{3}\.[A-Za-z]+$/.test(path);
}

/**
 * @typedef {{ path: string, size: number, sha256: string,
 *   compressed: number }} IndexFile
 * @typedef {{ path: string, size: number, sha256: string }} IndexPack
 *   a file of an optional pack (HunePacksCore.mjs): not in the release,
 *   kept when the install folder has it with this SHA-256
 * @typedef {{ product: string, version: string, target: string,
 *   files: IndexFile[], packs?: IndexPack[] }} ReleaseIndex
 */

/**
 * Reads the per-file list. Throws with the reason when it is not shaped as
 * `release.ts files` writes it, is for another version, or holds a path
 * that is not a plain relative path (see safeRelativePath), the same path
 * twice (Windows ignores case), or a file where another entry needs a
 * folder.
 * @param {unknown} text
 * @param {string} version
 * @returns {ReleaseIndex}
 */
export function parseIndex(text, version) {
  if (typeof text !== "string" || text.length > INDEX_MAX_BYTES) {
    throw new Error("file list too large");
  }
  const json = JSON.parse(text);
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new Error("file list is not an object");
  }
  if (json.product !== "hune") throw new Error("not a Hune file list");
  if (json.version !== version) {
    throw new Error(`file list is for ${json.version}, not ${version}`);
  }
  if (json.target !== "windows") throw new Error("file list target unknown");
  if (!Array.isArray(json.files) || !json.files.length) {
    throw new Error("file list is empty");
  }
  const seen = new Set();
  for (const f of json.files) {
    if (
      !f || !safeRelativePath(f.path) ||
      !Number.isSafeInteger(f.size) || f.size < 0 ||
      !Number.isSafeInteger(f.compressed) || f.compressed <= 0 ||
      typeof f.sha256 !== "string" || !SHA256.test(f.sha256)
    ) {
      throw new Error(`file list entry not understood: ${f?.path}`);
    }
    const key = f.path.toLowerCase();
    if (seen.has(key)) throw new Error(`file listed twice: ${f.path}`);
    seen.add(key);
  }
  if (json.packs !== undefined && !Array.isArray(json.packs)) {
    throw new Error("file list packs not understood");
  }
  for (const p of json.packs ?? []) {
    if (
      !p || !safeRelativePath(p.path) || p.path.includes("/") ||
      !Number.isSafeInteger(p.size) || p.size <= 0 ||
      typeof p.sha256 !== "string" || !SHA256.test(p.sha256)
    ) {
      throw new Error(`file list pack entry not understood: ${p?.path}`);
    }
    const key = p.path.toLowerCase();
    if (seen.has(key)) throw new Error(`file listed twice: ${p.path}`);
    seen.add(key);
  }
  for (const key of seen) {
    const parts = key.split("/");
    for (let i = 1; i < parts.length; i++) {
      if (seen.has(parts.slice(0, i).join("/"))) {
        throw new Error(`a file is listed where a folder is needed: ${key}`);
      }
    }
  }
  if (!json.files.some((/** @type {IndexFile} */ f) => f.path === "hune.exe")) {
    throw new Error("file list has no hune.exe");
  }
  return json;
}

/**
 * @typedef {{ path: string, size: number, sha256?: string,
 *   link?: boolean }} InstalledFile `link`: a symbolic link or junction
 *   (any reparse point), never followed
 * @typedef {{ mode: "files" | "zip", reason: string, put: IndexFile[],
 *   remove: string[], bytes: number }} UpdatePlan
 */

/**
 * What to change in the install folder to reach the release: files of the
 * list that are missing or differ (`put`), files on disk the list does not
 * have (`remove`, the installer's unins000.* excepted). `installed` maps
 * each lowercase relative path on disk to its path, size, and SHA-256 when
 * it was hashed (Hune hashes only files whose size matches the list).
 * Mode "zip" (download the full zip instead) when the change is too large
 * or a path on disk cannot be handled file by file.
 * @param {ReleaseIndex} index
 * @param {Map<string, InstalledFile>} installed
 * @param {number} zipSize
 * @returns {UpdatePlan}
 */
export function planUpdate(index, installed, zipSize) {
  /** @type {UpdatePlan} */
  const plan = { mode: "files", reason: "", put: [], remove: [], bytes: 0 };
  const listed = new Set(index.files.map((f) => f.path.toLowerCase()));
  const packs = new Map(
    (index.packs ?? []).map((p) => [p.path.toLowerCase(), p]),
  );
  const folders = new Set();
  for (const [key, file] of installed) {
    // Copying a file in through a link would write outside the folder.
    if (file.link) {
      return {
        ...plan,
        mode: "zip",
        reason: `a link in the folder: ${file.path}`,
      };
    }
    const parts = key.split("/");
    for (let i = 1; i < parts.length; i++) {
      folders.add(parts.slice(0, i).join("/"));
    }
    if (listed.has(key) || installerFile(file.path)) continue;
    // A pack file of the release (same SHA-256) stays; one of another
    // build is removed, and the new Hune fetches it again.
    const pack = packs.get(key);
    if (pack && file.size === pack.size && file.sha256 === pack.sha256) {
      continue;
    }
    if (!safeRelativePath(file.path)) {
      return { ...plan, mode: "zip", reason: `unexpected file ${file.path}` };
    }
    plan.remove.push(file.path);
  }
  for (const f of index.files) {
    const key = f.path.toLowerCase();
    const have = installed.get(key);
    if (have && have.size === f.size && have.sha256 === f.sha256) continue;
    const parts = key.split("/");
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      if (installed.has(parent) && !listed.has(parent)) {
        return {
          ...plan,
          mode: "zip",
          reason: `a file is in the way: ${f.path}`,
        };
      }
    }
    if (folders.has(key)) {
      return {
        ...plan,
        mode: "zip",
        reason: `a folder is in the way: ${f.path}`,
      };
    }
    plan.put.push(f);
    plan.bytes += f.compressed;
  }
  if (plan.put.length + plan.remove.length > MAX_CHANGED_FILES) {
    return { ...plan, mode: "zip", reason: "too many changed files" };
  }
  if (plan.bytes > zipSize * MAX_CHANGED_RATIO) {
    return { ...plan, mode: "zip", reason: "changed files weigh too much" };
  }
  return plan;
}

/**
 * The list the install script reads in "files" mode: removals first, then
 * one line per file to put, its staged copy named by its SHA-256 (ASCII,
 * CRLF, Windows separators). Hune keeps its SHA-256 and passes it to the
 * script, which checks it before reading a line.
 *   del - - <path>
 *   put <sha256> <size> <path>
 * @param {UpdatePlan} plan
 */
export function changesText(plan) {
  for (const path of plan.remove) {
    if (!safeRelativePath(path)) throw new Error(`unsafe path ${path}`);
  }
  for (const f of plan.put) {
    if (
      !safeRelativePath(f.path) || !SHA256.test(f.sha256) ||
      !Number.isSafeInteger(f.size) || f.size < 0
    ) {
      throw new Error(`unsafe entry ${f.path}`);
    }
  }
  const win = (/** @type {string} */ p) => p.replaceAll("/", "\\");
  return [
    ...plan.remove.map((p) => `del - - ${win(p)}`),
    ...plan.put.map((f) => `put ${f.sha256} ${f.size} ${win(f.path)}`),
    "",
  ].join("\r\n");
}

/**
 * Where updates come from. `base` (hune.update.baseUrl) set: the manifest,
 * the zip, the per-file list and `files/<sha256>.gz` are all under it.
 * Empty: the manifest address (hune.update.manifest, the latest GitHub
 * release) and the zip next to it, no per-file update (GitHub releases
 * cannot hold 13,000 files).
 * @param {string} base
 * @param {string} manifest
 * @returns {{ manifest: string, files: string } | null} null when an
 *   address is not https (or http on this computer, for tests)
 */
export function updateUrls(base, manifest) {
  if (base) {
    const root = base.endsWith("/") ? base : `${base}/`;
    if (!allowedUrl(root)) return null;
    return {
      manifest: new URL("hune-release.json", root).href,
      files: new URL("files/", root).href,
    };
  }
  if (!allowedUrl(manifest)) return null;
  return { manifest, files: "" };
}

/**
 * https, or http on this computer only (tests).
 * @param {string} text
 */
export function allowedUrl(text) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(url.hostname));
  } catch {
    return false;
  }
}

/**
 * Bytes to lowercase hex.
 * @param {Uint8Array} bytes
 */
export function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Arguments of the install script must not hold "%" (cmd.exe expands it
 * on the command line), a double quote, or & | < > ^ ( ): Firefox quotes an
 * argument only when it holds a space or a tab, and cmd.exe cuts an
 * unquoted line at those (a Windows user named "R&D" would have their install folder
 * cut in two). Hune then offers the installer instead (HuneUpdate.sys.mjs).
 * @param {unknown} text
 */
export function safeScriptArgument(text) {
  if (typeof text !== "string" || !text.length || /[%"\r\n]/.test(text)) {
    return false;
  }
  // Quoted (it holds a space or a tab): the rest is safe inside quotes.
  return /[ \t]/.test(text) || !/[&|<>^()]/.test(text);
}

/**
 * The installer's AppId (hune/installer/hune.iss, HuneAppId): its uninstall
 * key is `<AppId>_is1`.
 */
export const INSTALLER_APP_ID = "B4E19A20-D627-4B9B-AA4E-DCB279E2A1D9";

/**
 * The install script, run by Hune when the user restarts to update
 * (HuneUpdate.restartToUpdate). A running program's folder cannot be
 * replaced on Windows, so it waits for Hune to exit, checks the zip's
 * SHA-256 again, unpacks it next to the install folder (same drive), then
 * swaps the folders by renaming them and starts the new Hune with the same
 * profile. Any failure leaves the old folder in place and starts it again.
 * Paths come as arguments, never inside the script text; the script logs
 * fixed messages only (no path), which Hune shows in its console at the
 * next start.
 *
 * A folder the installer made (hune/installer/hune.iss) holds its
 * uninstaller (unins000.*), which the zip does not have: it is copied into the
 * new folder, and the version Windows shows in Installed apps is updated
 * when the per-user uninstall key points at this folder.
 *
 * A light release (hune-packs.txt in the zip) gets the old folder's
 * optional pack files that have the size and SHA-256 that list gives
 * (HunePacksCore.mjs); the others are fetched again by the new Hune.
 *
 *   %1 pid of the Hune that asked   %2 install folder   %3 verified zip
 *   %4 its sha256   %5 profile folder   %6 log file   %7 new version
 *
 * "files" mode (8th argument): %3 is the staging folder that holds the
 * changed files, each named by its SHA-256, and changes.txt (changesText),
 * %4 the SHA-256 of changes.txt. The script checks that list, then that
 * every staged file is there with its size (Hune checked each SHA-256
 * just before it quit), then, line by line, moves the installed file
 * aside into `<folder>.old` (same relative path) and copies the staged one
 * in. Any failure moves every file back and removes the files it added.
 * unins000.* is never listed, so it stays. The staging folder is deleted
 * at the end, whatever happened.
 */
export const INSTALL_SCRIPT = [
  "@echo off",
  "rem Hune update (hune/chrome/modules/HuneUpdateCore.mjs). Do not edit.",
  "setlocal EnableExtensions DisableDelayedExpansion",
  "rem Windows commands by their full path: never taken from PATH or from",
  "rem the folder the script was started in.",
  'set "SYS=%SystemRoot%\\System32"',
  'cd /d "%SYS%"',
  'set "PID=%~1"',
  'set "APP=%~2"',
  'set "ZIP=%~3"',
  'set "SHA=%~4"',
  'set "PROFILE=%~5"',
  'set "LOG=%~6"',
  'set "VER=%~7"',
  'set "NEW=%~2.update"',
  'set "OLD=%~2.old"',
  'call :log "start"',
  "set /a N=0",
  ":wait",
  '%SYS%\\tasklist.exe /FI "PID eq %PID%" /NH 2>nul | %SYS%\\find.exe " %PID% " >nul',
  "if errorlevel 1 goto gone",
  "set /a N+=1",
  "if %N% geq 120 goto still_running",
  "%SYS%\\PING.EXE -n 2 127.0.0.1 >nul",
  "goto wait",
  ":gone",
  'if /i "%~8"=="files" goto files',
  'set "H="',
  'for /f "skip=1 delims=" %%h in (\'%SYS%\\certutil.exe -hashfile "%ZIP%" SHA256\') do if not defined H set "H=%%h"',
  "if not defined H goto bad_zip",
  'set "H=%H: =%"',
  'if /i not "%H%"=="%SHA%" goto bad_zip',
  'if exist "%NEW%" rd /s /q "%NEW%"',
  'mkdir "%NEW%" 2>nul',
  'if not exist "%NEW%" goto bad_unpack',
  '%SYS%\\tar.exe -xf "%ZIP%" -C "%NEW%"',
  "if errorlevel 1 goto bad_unpack",
  'if not exist "%NEW%\\Hune\\hune.exe" goto bad_unpack',
  'if exist "%OLD%" rd /s /q "%OLD%"',
  "rem A leftover that cannot be deleted would make the next test see its",
  "rem hune.exe and believe the install folder was moved.",
  'if exist "%OLD%" goto bad_swap',
  "set /a N=0",
  ":swap",
  'move "%APP%" "%OLD%" >nul 2>&1',
  'if exist "%OLD%\\hune.exe" goto swapped',
  "set /a N+=1",
  "if %N% geq 30 goto bad_swap",
  "%SYS%\\PING.EXE -n 2 127.0.0.1 >nul",
  "goto swap",
  ":swapped",
  'move "%NEW%\\Hune" "%APP%" >nul 2>&1',
  'if exist "%APP%\\hune.exe" goto installed',
  "rem The new folder did not go in (an antivirus scanning it?): the old",
  "rem one goes back, retried, and checked.",
  'if exist "%APP%" rd /s /q "%APP%" 2>nul',
  "set /a N=0",
  ":swap_back",
  'move "%OLD%" "%APP%" >nul 2>&1',
  'if exist "%APP%\\hune.exe" goto bad_swap',
  "set /a N+=1",
  "if %N% geq 30 goto bad_swap_back",
  "%SYS%\\PING.EXE -n 2 127.0.0.1 >nul",
  "goto swap_back",
  ":bad_swap_back",
  'call :log "failed: the old install folder could not be put back, it is the .old folder next to it, Hune starts from there"',
  'rd /s /q "%NEW%" 2>nul',
  'start "" "%OLD%\\hune.exe" -profile "%PROFILE%"',
  "exit /b 1",
  ":installed",
  'call :log "installed"',
  'if exist "%OLD%\\unins000.exe" call :installer',
  'if exist "%APP%\\hune-packs.txt" call :packs',
  'rd /s /q "%NEW%" 2>nul',
  'del /q "%ZIP%" 2>nul',
  "rem Everything is cleaned up before Hune starts: started from Hune, this",
  "rem script can be ended as soon as the new Hune starts (seen 2026-12-03).",
  'rd /s /q "%OLD%" 2>nul',
  'start "" "%APP%\\hune.exe" -profile "%PROFILE%"',
  "exit /b 0",
  ":still_running",
  'call :log "failed: Hune did not exit within 2 minutes, nothing changed"',
  "exit /b 1",
  ":bad_zip",
  'call :log "failed: the zip does not match the signed manifest, nothing changed"',
  'del /q "%ZIP%" 2>nul',
  "goto relaunch",
  ":bad_unpack",
  'call :log "failed: could not unpack the update next to the install folder, nothing changed"',
  'rd /s /q "%NEW%" 2>nul',
  "goto relaunch",
  ":bad_swap",
  'call :log "failed: could not replace the install folder, nothing changed"',
  'rd /s /q "%NEW%" 2>nul',
  "goto relaunch",
  ":relaunch",
  'start "" "%APP%\\hune.exe" -profile "%PROFILE%"',
  "exit /b 1",
  ":files",
  'set "STAGE=%~3"',
  'set "LIST=%~3\\changes.txt"',
  'set "ADDED=%~3\\added.txt"',
  'set "H="',
  'if exist "%LIST%" for /f "skip=1 delims=" %%h in (\'%SYS%\\certutil.exe -hashfile "%LIST%" SHA256\') do if not defined H set "H=%%h"',
  "if not defined H goto bad_files",
  'set "H=%H: =%"',
  'if /i not "%H%"=="%SHA%" goto bad_files',
  'set "BAD="',
  'for /f "usebackq tokens=1-3,* delims= " %%a in ("%LIST%") do if "%%a"=="put" call :staged %%b %%c',
  "if defined BAD goto bad_files",
  'if exist "%OLD%" rd /s /q "%OLD%"',
  'if exist "%OLD%" goto bad_files_swap',
  'mkdir "%OLD%" 2>nul',
  'if not exist "%OLD%" goto bad_files_swap',
  "set /a DONE=0",
  'for /f "usebackq tokens=1-3,* delims= " %%a in ("%LIST%") do (',
  '  set "OP=%%a"',
  '  set "H=%%b"',
  '  set "REL=%%d"',
  "  call :apply",
  "  if errorlevel 1 goto files_rollback",
  "  set /a DONE+=1",
  ")",
  'if not exist "%APP%\\hune.exe" goto files_rollback',
  'call :log "installed"',
  'if exist "%APP%\\unins000.exe" call :version',
  'for /f "usebackq tokens=1-3,* delims= " %%a in ("%LIST%") do if "%%a"=="del" (',
  '  set "P=%APP%\\%%d"',
  "  call :prune",
  ")",
  'rd /s /q "%STAGE%" 2>nul',
  'rd /s /q "%OLD%" 2>nul',
  'start "" "%APP%\\hune.exe" -profile "%PROFILE%"',
  "exit /b 0",
  ":files_rollback",
  "set /a LIMIT=DONE+1",
  "set /a I=0",
  'set "RB="',
  'for /f "usebackq tokens=1-3,* delims= " %%a in ("%LIST%") do (',
  '  set "REL=%%d"',
  "  set /a I+=1",
  "  call :restore",
  ")",
  'if exist "%ADDED%" for /f "usebackq delims=" %%r in ("%ADDED%") do (',
  '  set "REL=%%r"',
  "  call :unadd",
  ")",
  "if defined RB goto bad_rollback",
  'rd /s /q "%OLD%" 2>nul',
  'call :log "failed: could not replace the install files, nothing changed"',
  'rd /s /q "%STAGE%" 2>nul',
  "goto relaunch",
  ":bad_rollback",
  'call :log "failed: could not put the old files back, reinstall Hune"',
  'rd /s /q "%STAGE%" 2>nul',
  "goto relaunch",
  ":bad_files",
  'call :log "failed: the update files do not match the signed manifest, nothing changed"',
  'rd /s /q "%STAGE%" 2>nul',
  "goto relaunch",
  ":bad_files_swap",
  'call :log "failed: could not replace the install files, nothing changed"',
  'rd /s /q "%STAGE%" 2>nul',
  "goto relaunch",
  ":staged",
  'if not exist "%STAGE%\\%~1" set "BAD=1"',
  'for %%f in ("%STAGE%\\%~1") do if not "%%~zf"=="%~2" set "BAD=1"',
  "exit /b 0",
  ":apply",
  "rem A folder where the list has a file: not handled file by file.",
  'for %%f in ("%APP%\\%REL%") do set "ATTR=%%~af-"',
  'if "%ATTR:~0,1%"=="d" exit /b 1',
  'if not exist "%APP%\\%REL%" goto apply_new',
  'set "P=%OLD%\\%REL%"',
  "call :parent",
  "set /a T=0",
  ":apply_move",
  'move /y "%APP%\\%REL%" "%OLD%\\%REL%" >nul 2>&1',
  'if not exist "%APP%\\%REL%" goto apply_put',
  "set /a T+=1",
  "if %T% geq 10 exit /b 1",
  "%SYS%\\PING.EXE -n 2 127.0.0.1 >nul",
  "goto apply_move",
  ":apply_new",
  'if "%OP%"=="del" exit /b 0',
  '>>"%ADDED%" echo %REL%',
  ":apply_put",
  'if "%OP%"=="del" exit /b 0',
  'set "P=%APP%\\%REL%"',
  "call :parent",
  'copy /y /b "%STAGE%\\%H%" "%APP%\\%REL%" >nul 2>&1',
  "if errorlevel 1 exit /b 1",
  'if not exist "%APP%\\%REL%" exit /b 1',
  "exit /b 0",
  "rem Paths never go through call arguments (call doubles carets).",
  ":parent",
  'for %%f in ("%P%") do if not exist "%%~dpf" mkdir "%%~dpf" 2>nul',
  "exit /b 0",
  ":restore",
  "if %I% gtr %LIMIT% exit /b 0",
  'if not exist "%OLD%\\%REL%" exit /b 0',
  'move /y "%OLD%\\%REL%" "%APP%\\%REL%" >nul 2>&1',
  'if exist "%OLD%\\%REL%" set "RB=1"',
  "exit /b 0",
  "rem The folders above %P% that it left empty, up to the install folder;",
  "rem any other folder, empty or not, is left alone.",
  ":prune",
  'for %%f in ("%P%") do set "P=%%~dpf"',
  'set "P=%P:~0,-1%"',
  'if /i "%P%"=="%APP%" exit /b 0',
  'rd "%P%" >nul 2>&1',
  'for %%f in ("%P%") do set "ATTR=%%~af-"',
  'if "%ATTR:~0,1%"=="d" exit /b 0',
  "goto prune",
  ":unadd",
  'del /f /q "%APP%\\%REL%" >nul 2>&1',
  'if exist "%APP%\\%REL%" set "RB=1"',
  'set "P=%APP%\\%REL%"',
  "call :prune",
  "exit /b 0",
  ":installer",
  'copy /y "%OLD%\\unins???.*" "%APP%\\" >nul 2>&1',
  ":version",
  `set "KEY=HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{${INSTALLER_APP_ID}}_is1"`,
  'set "LOC="',
  `for /f "tokens=1,2,*" %%a in ('%SYS%\\reg.exe query "%KEY%" /v InstallLocation 2^>nul') do if /i "%%a"=="InstallLocation" set "LOC=%%c"`,
  'if /i "%LOC%"=="%APP%\\" %SYS%\\reg.exe add "%KEY%" /v DisplayVersion /d "%VER%" /f >nul 2>&1',
  "exit /b 0",
  "rem Pack files of the new release (hune-packs.txt, HunePacksCore.mjs)",
  "rem that the old folder has with the same size and SHA-256 move into the",
  "rem new one; any other goes with the old folder and Hune fetches it again.",
  ":packs",
  'for /f "usebackq tokens=1-3,* delims= " %%a in ("%APP%\\hune-packs.txt") do (',
  '  set "H=%%b"',
  '  set "SZ=%%c"',
  '  set "REL=%%d"',
  "  call :pack",
  ")",
  "exit /b 0",
  ":pack",
  'if exist "%APP%\\%REL%" exit /b 0',
  'if not exist "%OLD%\\%REL%" exit /b 0',
  'set "G=-"',
  'for %%f in ("%OLD%\\%REL%") do set "G=%%~zf"',
  'if not "%G%"=="%SZ%" exit /b 0',
  'set "G="',
  'for /f "skip=1 delims=" %%h in (\'%SYS%\\certutil.exe -hashfile "%OLD%\\%REL%" SHA256\') do if not defined G set "G=%%h"',
  "if not defined G exit /b 0",
  'set "G=%G: =%"',
  'if /i not "%G%"=="%H%" exit /b 0',
  'move /y "%OLD%\\%REL%" "%APP%\\%REL%" >nul 2>&1',
  "exit /b 0",
  ":log",
  '>>"%LOG%" echo %~1',
  "exit /b 0",
  "",
].join("\r\n");
