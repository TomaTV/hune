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
 *   files: ReleaseFile[] }} ReleaseBody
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
  return { body, signature };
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
 * Bytes to lowercase hex.
 * @param {Uint8Array} bytes
 */
export function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Arguments of the install script must not hold "%" (cmd.exe expands it
 * on the command line) or a double quote.
 * @param {unknown} text
 */
export function safeScriptArgument(text) {
  return typeof text === "string" && text.length > 0 &&
    !/[%"\r\n]/.test(text);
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
 *   %1 pid of the Hune that asked   %2 install folder   %3 verified zip
 *   %4 its sha256   %5 profile folder   %6 log file   %7 new version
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
  'move "%OLD%" "%APP%" >nul 2>&1',
  "goto bad_swap",
  ":installed",
  'call :log "installed"',
  'if exist "%OLD%\\unins000.exe" call :installer',
  'rd /s /q "%NEW%" 2>nul',
  'del /q "%ZIP%" 2>nul',
  'start "" "%APP%\\hune.exe" -profile "%PROFILE%"',
  "%SYS%\\PING.EXE -n 4 127.0.0.1 >nul",
  'rd /s /q "%OLD%" 2>nul',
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
  ":installer",
  'copy /y "%OLD%\\unins???.*" "%APP%\\" >nul 2>&1',
  `set "KEY=HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{${INSTALLER_APP_ID}}_is1"`,
  'set "LOC="',
  `for /f "tokens=1,2,*" %%a in ('%SYS%\\reg.exe query "%KEY%" /v InstallLocation 2^>nul') do if /i "%%a"=="InstallLocation" set "LOC=%%c"`,
  'if /i "%LOC%"=="%APP%\\" %SYS%\\reg.exe add "%KEY%" /v DisplayVersion /d "%VER%" /f >nul 2>&1',
  "exit /b 0",
  ":log",
  '>>"%LOG%" echo %~1',
  "exit /b 0",
  "",
].join("\r\n");
