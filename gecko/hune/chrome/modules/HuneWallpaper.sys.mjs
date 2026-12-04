// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck: plain JavaScript for Gecko (Services, IOUtils); the pure half is tested by hune/wallpaper_test.ts
//
// Wallpaper of the new tab page: colours, the photo pack and its rotation.
//
// The top half is pure logic with no browser global (tested under Deno by
// hune/wallpaper_test.ts); the bottom half wires it to prefs, the profile
// and the network.
//
// Photo collection, how it works:
//   - The pack is a folder of the profile (`hune-wallpapers/`) holding
//     `photos.json` and the pictures it lists. Nothing ships in the package
//     and nothing is downloaded until `hune.wallpaper.packUrl` is set: with
//     the pref empty (the default) this file makes no request at all.
//   - With a URL set, the first new tab page of a session checks it at most
//     once a week, in the background. The only host contacted is that one;
//     nothing about the user is sent (a plain GET, no cookie, no header
//     beyond the browser's own).
//   - One photo is picked per session (a new one at each launch, never the
//     previous one when there are several) and kept until Hune quits, so
//     the new tab never waits on the network.
//
// photos.json:
//   { "version": 1, "photos": [
//     { "id": "dune-01", "file": "dune-01.webp",
//       "photographer": "Name", "source": "Where it is from",
//       "license": "CC0 1.0", "creditUrl": "https://example.org/page" } ] }

export const PACK_DIR = "hune-wallpapers";
export const PACK_FILE = "photos.json";
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_PHOTOS = 200;
export const MAX_LIST_BYTES = 256 * 1024;
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024;

export const PREFS = {
  background: "hune.newtab.background",
  colour: "hune.newtab.background.colour",
  gradient: "hune.newtab.background.gradient",
  packUrl: "hune.wallpaper.packUrl",
  packChecked: "hune.wallpaper.packChecked",
  packUpdated: "hune.wallpaper.packUpdated",
  packError: "hune.wallpaper.packError",
  session: "hune.wallpaper.photos.session",
  current: "hune.wallpaper.photos.current",
};

/** Colours of .da/tokens.css that adapt to day and night (wallpaper.css). */
export const COLOURS = ["base", "sand", "honey", "rose", "sage"];
/** Gradients built from the same tokens (wallpaper.css). */
export const GRADIENTS = ["dusk", "dunes", "honey", "rose", "sage"];

const PICTURE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(webp|jpe?g|png|avif)$/i;
const MIME = {
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  avif: "image/avif",
};

// ------------------------------------------------------------------ colours

/** "#RRGGBB" (any case) to [r, g, b], or null. */
export function parseHex(value) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(value ?? "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Text colours of the day and night themes (.da/tokens.css --text).
const DAY_TEXT = parseHex("#2B2118");
const NIGHT_TEXT = parseHex("#F3EADF");

/**
 * Which theme's text reads best on a free colour: "day" (dark text) or
 * "night" (light text). The page takes that theme whatever the system says,
 * so the text stays readable on a colour the user picked.
 */
export function inkFor(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  return contrast(rgb, DAY_TEXT) >= contrast(rgb, NIGHT_TEXT) ? "day" : "night";
}

/** A stored colour: a token name, a "#RRGGBB", or the default token. */
export function readColour(value) {
  const v = String(value ?? "").trim();
  if (COLOURS.includes(v)) return { token: v };
  const rgb = parseHex(v);
  if (rgb) return { hex: v.toLowerCase(), ink: inkFor(v) };
  return { token: COLOURS[0] };
}

export function readGradient(value) {
  return GRADIENTS.includes(value) ? value : GRADIENTS[0];
}

// ------------------------------------------------------------------- photos

function text(value, what) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${what} must be a non-empty string`);
  }
  return value.trim();
}

function validatePhoto(p, i, seen) {
  const at = `photos[${i}]`;
  if (!p || typeof p !== "object") throw new Error(`${at} is not an object`);
  const photo = {
    id: text(p.id, `${at}.id`),
    file: text(p.file, `${at}.file`),
    photographer: text(p.photographer, `${at}.photographer`),
    source: text(p.source, `${at}.source`),
    license: text(p.license, `${at}.license`),
    creditUrl: text(p.creditUrl, `${at}.creditUrl`),
  };
  if (seen.has(photo.id)) throw new Error(`${at}.id "${photo.id}" is repeated`);
  seen.add(photo.id);
  if (!PICTURE.test(photo.file) || photo.file === PACK_FILE) {
    throw new Error(
      `${at}.file "${photo.file}" must be a plain file name ending in ` +
        ".webp, .jpg, .png or .avif",
    );
  }
  let url;
  try {
    url = new URL(photo.creditUrl);
  } catch (_) {
    throw new Error(`${at}.creditUrl is not a URL`);
  }
  if (url.protocol !== "https:") {
    throw new Error(`${at}.creditUrl must be an https address`);
  }
  return photo;
}

/** Reads photos.json. Throws with the reason when it is not a valid pack. */
export function parsePhotos(source) {
  let data;
  try {
    data = JSON.parse(source);
  } catch (e) {
    throw new Error(`photos.json is not valid JSON: ${e.message}`);
  }
  if (!data || data.version !== 1 || !Array.isArray(data.photos)) {
    throw new Error('photos.json must be {"version": 1, "photos": [...]}');
  }
  if (data.photos.length > MAX_PHOTOS) {
    throw new Error(`photos.json lists more than ${MAX_PHOTOS} photos`);
  }
  const seen = new Set();
  return data.photos.map((p, i) => validatePhoto(p, i, seen));
}

export function mimeOf(file) {
  return MIME[file.split(".").pop().toLowerCase()] ??
    "application/octet-stream";
}

/** A random photo, never `lastId` unless it is the only one. */
export function pickPhoto(photos, lastId = "", random = Math.random) {
  if (!photos.length) return null;
  const others = photos.filter((p) => p.id !== lastId);
  const pool = others.length ? others : photos;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

/**
 * The photo of this session. `state` is {session, current} as kept in prefs:
 * the same session keeps its photo, a new one picks another.
 */
export function sessionPhoto(photos, state, sessionKey, random = Math.random) {
  if (state.session === sessionKey) {
    const kept = photos.find((p) => p.id === state.current);
    if (kept) return { photo: kept, state };
  }
  const photo = pickPhoto(photos, state.current, random);
  if (!photo) return { photo: null, state };
  return { photo, state: { session: sessionKey, current: photo.id } };
}

/**
 * Whether the pack should be fetched now: "off" without an https address,
 * "fresh" when it was checked in the last week, "due" otherwise.
 */
export function packCheck({ url, lastChecked, now }) {
  let parsed;
  try {
    parsed = new URL(String(url ?? "").trim());
  } catch (_) {
    return "off";
  }
  if (parsed.protocol !== "https:") return "off";
  if (lastChecked && lastChecked <= now && now - lastChecked < WEEK_MS) {
    return "fresh";
  }
  return "due";
}

/**
 * Fetches the pack when it is due. `deps` carries every effect, so a test
 * runs it with fakes: fetchFn(url) -> Response, listLocal() -> file names,
 * writeFile(name, bytes), removeFile(name), setChecked(ms).
 * Returns {status: "off" | "fresh" | "updated", added, removed}; throws when
 * the pack cannot be fetched or read, leaving the old pack as it was (the
 * list is written last, after every picture).
 */
/**
 * The body of `response`, read as it arrives and given up past `max`
 * bytes: a server that sends no length (or lies) cannot make Hune hold
 * more than that in memory.
 * @param {Response} response
 * @param {number} max
 * @param {string} what for the error message
 */
export async function readCapped(response, max, what) {
  if (Number(response.headers.get("content-length") ?? 0) > max) {
    throw new Error(`${what} is too large`);
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new Error(`${what} is too large`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

export async function refreshPack(deps) {
  const url = String(deps.url ?? "").trim();
  const due = packCheck({ url, lastChecked: deps.lastChecked, now: deps.now });
  if (due !== "due") return { status: due, added: 0, removed: 0 };
  // Recorded first: a failing address is not retried at every launch.
  deps.setChecked(deps.now);

  const listResponse = await deps.fetchFn(url);
  if (!listResponse.ok) {
    throw new Error(`${url} answered ${listResponse.status}`);
  }
  const listBytes = await readCapped(
    listResponse,
    MAX_LIST_BYTES,
    "photos.json",
  );
  const listText = new TextDecoder().decode(listBytes);
  const photos = parsePhotos(listText);

  const local = new Set(await deps.listLocal());
  let added = 0;
  for (const photo of photos) {
    if (local.has(photo.file)) continue;
    const pictureUrl = new URL(photo.file, url);
    if (pictureUrl.protocol !== "https:") {
      throw new Error(`${photo.file} is not served over https`);
    }
    const response = await deps.fetchFn(pictureUrl.href);
    if (!response.ok) {
      throw new Error(`${pictureUrl.href} answered ${response.status}`);
    }
    let bytes;
    try {
      bytes = await readCapped(response, MAX_PICTURE_BYTES, photo.file);
    } catch {
      throw new Error(`${photo.file} is empty or larger than 10 MB`);
    }
    if (!bytes.length) {
      throw new Error(`${photo.file} is empty or larger than 10 MB`);
    }
    await deps.writeFile(photo.file, bytes);
    added++;
  }
  await deps.writeFile(PACK_FILE, listBytes);

  const wanted = new Set([PACK_FILE, ...photos.map((p) => p.file)]);
  let removed = 0;
  for (const name of local) {
    if (wanted.has(name)) continue;
    await deps.removeFile(name);
    removed++;
  }
  return { status: "updated", added, removed };
}

// ------------------------------------------------------- browser: the pack

const prefs = () => Services.prefs;
const packDir = () => PathUtils.join(PathUtils.profileDir, PACK_DIR);

async function listLocal() {
  try {
    const paths = await IOUtils.getChildren(packDir());
    return paths.map((p) => PathUtils.filename(p));
  } catch (e) {
    if (e.name === "NotFoundError") return [];
    throw e;
  }
}

/**
 * The pack on disk: {state: "ok" | "empty" | "error", photos, error}.
 * "empty" is a real answer (no pack, or none of its pictures present);
 * "error" means photos.json exists and cannot be used.
 */
export async function loadPack() {
  let source;
  try {
    source = await IOUtils.readUTF8(PathUtils.join(packDir(), PACK_FILE));
  } catch (e) {
    if (e.name === "NotFoundError") return { state: "empty", photos: [] };
    return { state: "error", photos: [], error: String(e.message ?? e) };
  }
  try {
    const listed = parsePhotos(source);
    const present = new Set(await listLocal());
    const photos = listed.filter((p) => present.has(p.file));
    return { state: photos.length ? "ok" : "empty", photos };
  } catch (e) {
    return { state: "error", photos: [], error: String(e.message ?? e) };
  }
}

function sessionKey() {
  // The browser's start time: the same value in every process of a run.
  return String(Services.startup.getStartupInfo().process.getTime());
}

/** The photo of this session and its bytes, or null when the pack is empty. */
export async function currentPhoto() {
  const pack = await loadPack();
  if (pack.state !== "ok") return null;
  const p = prefs();
  const { photo, state } = sessionPhoto(
    pack.photos,
    {
      session: p.getStringPref(PREFS.session, ""),
      current: p.getStringPref(PREFS.current, ""),
    },
    sessionKey(),
  );
  if (!photo) return null;
  p.setStringPref(PREFS.session, state.session);
  p.setStringPref(PREFS.current, state.current);
  const bytes = await IOUtils.read(PathUtils.join(packDir(), photo.file));
  return { photo, bytes, mime: mimeOf(photo.file) };
}

let inflight = null;

/**
 * Checks the pack's address when due (see the top of the file). Safe to call
 * from every new tab page: one run at a time, nothing at all without an
 * address. A failure is logged and kept in hune.wallpaper.packError for the
 * settings page.
 */
export function maybeRefreshPack() {
  inflight ??= (async () => {
    const p = prefs();
    try {
      const result = await refreshPack({
        url: p.getStringPref(PREFS.packUrl, ""),
        now: Date.now(),
        lastChecked: Number(p.getStringPref(PREFS.packChecked, "0")),
        fetchFn: (u) =>
          fetch(u, {
            credentials: "omit",
            cache: "no-store",
            referrerPolicy: "no-referrer",
            signal: AbortSignal.timeout(30000),
          }),
        listLocal,
        writeFile: async (name, bytes) => {
          await IOUtils.makeDirectory(packDir(), { ignoreExisting: true });
          // Written aside, then renamed: a crash mid-write leaves no
          // half picture that would never be fetched again.
          const target = PathUtils.join(packDir(), name);
          await IOUtils.write(target, bytes, { tmpPath: `${target}.part` });
        },
        removeFile: (name) => IOUtils.remove(PathUtils.join(packDir(), name)),
        setChecked: (ms) => p.setStringPref(PREFS.packChecked, String(ms)),
      });
      if (result.status === "updated") {
        p.setStringPref(PREFS.packError, "");
        p.setStringPref(PREFS.packUpdated, String(Date.now()));
      }
      return result;
    } catch (e) {
      console.error("[HuneWallpaper] pack update failed", e);
      p.setStringPref(PREFS.packError, String(e.message ?? e));
      return { status: "error", added: 0, removed: 0 };
    }
  })();
  return inflight;
}
