// SPDX-License-Identifier: MPL-2.0
//
// The parts of Hune's optional packs (HunePacks.sys.mjs) that need no
// browser: the pack list a build carries, the download address, and the
// download itself through a small file interface. Deno's unit tests import
// this same file (hune/packs_test.ts).
//
// A pack is a set of files the package left out (`package.ts --packs`,
// docs/light.md "Optional packs"). Each file is trusted by its size and
// SHA-256, written into the build at packaging (HuneBuild.mjs PACKS, and
// hune-packs.txt next to hune.exe for the install script and the
// installer): no key is needed, and a file of another build is never
// installed. Each file is served as it is at
// `<hune.packs.baseUrl><sha256><extension>` (`<sha256>.dll`): the same
// files for the browser and for the installer, which fetches them itself
// in an install for all users (hune/installer/hune.iss) and cannot unpack
// gzip.

import { allowedUrl } from "./HuneUpdateCore.mjs";

const SHA256 = /^[0-9a-f]{64}$/;
const PACK = /^[a-z][a-z0-9-]*$/;
/** A file at the top of the install folder (nothing else is supported). */
const ROOT_FILE = /^[A-Za-z0-9][A-Za-z0-9_+-]*(\.[A-Za-z0-9_+-]+)+$/;

/** Name of the pack list next to hune.exe. */
export const PACK_LIST = "hune-packs.txt";
/** A download in progress: `<file>.hune-part`, renamed once checked. */
export const PART = ".hune-part";
/** Chunks written to disk while a pack file is downloaded. */
const CHUNK = 4 * 1024 * 1024;

/**
 * @typedef {{ pack: string, path: string, size: number, sha256: string }}
 *   PackFile `path`: a file at the top of the install folder
 */

/**
 * Whether `f` is a pack file entry as package.ts writes it.
 * @param {unknown} f
 * @returns {f is PackFile}
 */
export function validPackFile(f) {
  const e = /** @type {Record<string, unknown>} */ (f);
  return !!e && typeof e === "object" &&
    typeof e.pack === "string" && PACK.test(e.pack) &&
    typeof e.path === "string" && ROOT_FILE.test(e.path) &&
    !e.path.toLowerCase().endsWith(PART) &&
    Number.isSafeInteger(e.size) && /** @type {number} */ (e.size) > 0 &&
    typeof e.sha256 === "string" && SHA256.test(e.sha256);
}

/**
 * hune-packs.txt: one line per file, `<pack> <sha256> <size> <path>`,
 * ASCII, CRLF (the install script reads it with `for /f`).
 * @param {PackFile[]} files
 */
export function packListText(files) {
  for (const f of files) {
    if (!validPackFile(f)) throw new Error(`pack entry not understood`);
  }
  return [...files.map((f) => `${f.pack} ${f.sha256} ${f.size} ${f.path}`), ""]
    .join("\r\n");
}

/**
 * Reads hune-packs.txt; throws on any line not shaped as packListText
 * writes it, or on the same file twice.
 * @param {string} text
 * @returns {PackFile[]}
 */
export function parsePackList(text) {
  /** @type {PackFile[]} */
  const out = [];
  const seen = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const [pack, sha256, size, path, ...rest] = line.split(" ");
    const f = { pack, path, size: Number(size), sha256 };
    if (rest.length || !/^\d+$/.test(size ?? "") || !validPackFile(f)) {
      throw new Error(`pack list line not understood: ${line.slice(0, 80)}`);
    }
    if (seen.has(path.toLowerCase())) {
      throw new Error(`pack file listed twice: ${path}`);
    }
    seen.add(path.toLowerCase());
    out.push(f);
  }
  return out;
}

/**
 * Where a pack file is downloaded from, or null when the base address is
 * not https (or http on this computer, for tests: allowedUrl).
 * @param {string} base hune.packs.baseUrl
 * @param {PackFile} file
 */
export function packUrl(base, file) {
  if (!base) return null;
  const root = base.endsWith("/") ? base : `${base}/`;
  if (!allowedUrl(root)) return null;
  return new URL(packName(file), root).href;
}

/**
 * The name a pack file is served under: its SHA-256 and its extension.
 * @param {PackFile} file
 */
export function packName(file) {
  return `${file.sha256}${file.path.slice(file.path.lastIndexOf("."))}`;
}

/**
 * What ensurePacks needs from the install folder; every path is relative
 * to it.
 * @typedef {{
 *   size(path: string): Promise<number | null>,
 *   sha256(path: string): Promise<string>,
 *   hasher(): { update(bytes: Uint8Array): void, finish(): Promise<string> },
 *   write(path: string, bytes: Uint8Array): Promise<void>,
 *   append(path: string, bytes: Uint8Array): Promise<void>,
 *   move(from: string, to: string): Promise<void>,
 *   remove(path: string): Promise<void>,
 *   parts(): Promise<{ name: string, age: number }[]>,
 * }} PackIO `size`: null when there is no such file; `parts`: the files
 *   at the top of the folder whose name ends with PART, and their age in
 *   milliseconds
 */

/**
 * @typedef {{ installed: string[], present: string[],
 *   failed: { path: string, reason: string }[], skipped: string,
 *   requests: number }} PackResult
 */

/**
 * Streams `url` into `part`, never more than the file's size written (a
 * longer answer is cut off at once): returns the size and SHA-256 of what
 * was written.
 * @param {(url: string, init: RequestInit) => Promise<Response>} fetchFn
 * @param {string} url
 * @param {PackFile} file
 * @param {string} part
 * @param {PackIO} io
 */
async function downloadPart(fetchFn, url, file, part, io) {
  const res = await fetchFn(url, {
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader();
  const hash = io.hasher();
  let total = 0;
  /** @type {Uint8Array[]} */
  let pending = [];
  let pendingBytes = 0;
  const flush = async () => {
    if (!pendingBytes) return;
    const buffer = new Uint8Array(pendingBytes);
    let offset = 0;
    for (const chunk of pending) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
    await io.append(part, buffer);
    pending = [];
    pendingBytes = 0;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > file.size) {
      await reader.cancel().catch(() => {});
      throw new Error("larger than the build says");
    }
    hash.update(value);
    pending.push(value);
    pendingBytes += value.length;
    if (pendingBytes >= CHUNK) await flush();
  }
  await flush();
  return { size: total, sha256: await hash.finish() };
}

/** A download left by a Hune that was closed or crashed, after this long. */
export const STALE_PART_MS = 60 * 60 * 1000;

/**
 * Removes the `.hune-part` files at the top of the install folder that are
 * older than STALE_PART_MS (another Hune may be writing a newer one). Best
 * effort: a folder that cannot be listed or written is left as it is.
 * @param {PackIO} io
 */
async function removeStaleParts(io) {
  try {
    for (const p of await io.parts()) {
      if (p.name.endsWith(PART) && p.age > STALE_PART_MS) {
        await io.remove(p.name).catch(() => {});
      }
    }
  } catch {
    // listed again at the next start
  }
}

/**
 * Puts every pack file of this build in the install folder. A file there
 * with the build's size counts as present (with `checkHashes`, its SHA-256
 * is checked too, and a file of another build is replaced). A missing file
 * is downloaded to `<path>.<id>.hune-part` (`<id>` unique to this call),
 * checked (size and SHA-256 of the build) and only then renamed. Any failure leaves the file as it was, is
 * reported in `failed` and is tried again by the next call (the next
 * start); nothing is remembered. No request at all when every file is
 * present, when the address is not https, or when the folder cannot be
 * written.
 * @param {{ files: PackFile[], base: string, io: PackIO,
 *   fetch: (url: string, init: RequestInit) => Promise<Response>,
 *   checkHashes?: boolean }} options
 * @returns {Promise<PackResult>}
 */
export async function ensurePacks(
  { files, base, io, fetch: fetchFn, checkHashes = false },
) {
  /** @type {PackResult} */
  const result = {
    installed: [],
    present: [],
    failed: [],
    skipped: "",
    requests: 0,
  };
  await removeStaleParts(io);
  /** @type {PackFile[]} */
  const missing = [];
  for (const f of files) {
    const size = await io.size(f.path);
    let ok = size === f.size;
    if (ok && checkHashes) {
      try {
        ok = (await io.sha256(f.path)) === f.sha256;
      } catch {
        ok = false;
      }
    }
    if (ok) result.present.push(f.path);
    else missing.push(f);
  }
  if (!missing.length) return result;
  if (!missing.every((f) => packUrl(base, f))) {
    result.skipped = "hune.packs.baseUrl is not an https address";
    return result;
  }
  // A name of this call only: two Hune running from the same folder (two
  // profiles) never write into each other's download.
  const unique = crypto.randomUUID().slice(0, 8);
  for (const f of missing) {
    const part = `${f.path}.${unique}${PART}`;
    try {
      await io.write(part, new Uint8Array(0));
    } catch {
      // An install for all users (Program Files) cannot be written: its
      // package keeps every pack (docs/light.md).
      result.skipped = "the install folder cannot be written";
      return result;
    }
    let reason = "";
    try {
      result.requests++;
      const h = await downloadPart(
        fetchFn,
        /** @type {string} */ (packUrl(base, f)),
        f,
        part,
        io,
      );
      if (h.size !== f.size) reason = `size ${h.size}, expected ${f.size}`;
      else if (h.sha256 !== f.sha256) reason = "SHA-256 differs from the build";
      else await io.move(part, f.path);
    } catch (e) {
      reason = String(/** @type {Error} */ (e)?.message ?? e);
    }
    if (reason) {
      await io.remove(part).catch(() => {});
      result.failed.push({ path: f.path, reason });
    } else {
      result.installed.push(f.path);
    }
  }
  return result;
}
