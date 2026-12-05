// SPDX-License-Identifier: MPL-2.0
//
// Hune's optional packs (docs/light.md "Optional packs"): files a light
// package leaves out (`package.ts --packs`: WebGPU's shader compiler, the
// local AI libraries), fetched once into the install folder.
//
// At the first launch, once the first window is up and the browser is idle
// ("browser-idle-startup", hune.manifest), every pack file this build
// lists (HuneBuild.mjs PACKS, with its size and SHA-256) that is not in the
// install folder is downloaded in the background from
// `<hune.packs.baseUrl><sha256>.dll`, checked against the build's SHA-256
// and only then renamed into place (HunePacksCore.mjs). It serves from the
// next start (WebGPU's compiler is looked for when the GPU process
// starts). A failure is one warning line per file in the browser console
// ("[hune-packs]") and is tried again at the next start. Once every file is there, no
// request is made. A full package (the default) lists no pack and makes
// no request. An install for all users (Program Files) cannot be written
// by Hune: its setup fetched the packs (hune/installer/hune.iss), and Hune
// asks for nothing; a pack the setup could not fetch stays missing until
// the next upgrade.
//
// The SHA-256 of files already there is checked once per build and
// install folder (hune.packs.checked); otherwise only their size.

import { PACKS } from "resource://hune-modules/HuneBuild.mjs";
import { hex } from "resource://hune-modules/HuneUpdateCore.mjs";
import { ensurePacks, PART } from "resource://hune-modules/HunePacksCore.mjs";

const TAG = "[hune-packs]";
const PREF_BASE = "hune.packs.baseUrl";
const PREF_CHECKED = "hune.packs.checked";
const CHUNK = 4 * 1024 * 1024;

let started = false;

function installDir() {
  return Services.dirsvc.get("XREExeF", Ci.nsIFile).parent.path;
}

function sha256Hasher() {
  const hash = Cc["@mozilla.org/security/hash;1"].createInstance(
    Ci.nsICryptoHash,
  );
  hash.init(Ci.nsICryptoHash.SHA256);
  return {
    update(bytes) {
      hash.update(bytes, bytes.length);
    },
    finish() {
      const binary = hash.finish(false);
      return Promise.resolve(
        hex(Uint8Array.from(binary, (c) => c.charCodeAt(0))),
      );
    },
  };
}

/** HunePacksCore's file interface over the install folder. */
function folderIO(root) {
  const at = (rel) => PathUtils.join(root, rel);
  return {
    async size(rel) {
      try {
        const info = await IOUtils.stat(at(rel));
        return info.type === "regular" ? info.size : -1;
      } catch {
        return null;
      }
    },
    async sha256(rel) {
      const hash = sha256Hasher();
      const { size } = await IOUtils.stat(at(rel));
      for (let offset = 0; offset < size; offset += CHUNK) {
        hash.update(
          await IOUtils.read(at(rel), {
            offset,
            maxBytes: Math.min(CHUNK, size - offset),
          }),
        );
      }
      return hash.finish();
    },
    hasher: sha256Hasher,
    async write(rel, bytes) {
      await IOUtils.write(at(rel), bytes);
    },
    async append(rel, bytes) {
      await IOUtils.write(at(rel), bytes, { mode: "append" });
    },
    async move(from, to) {
      await IOUtils.move(at(from), at(to));
    },
    async remove(rel) {
      await IOUtils.remove(at(rel), { ignoreAbsent: true });
    },
    async parts() {
      const out = [];
      for (const child of await IOUtils.getChildren(root)) {
        const name = PathUtils.filename(child);
        if (!name.endsWith(PART)) continue;
        const info = await IOUtils.stat(child);
        out.push({ name, age: Date.now() - (info.lastModified ?? 0) });
      }
      return out;
    },
  };
}

export const HunePacks = {
  /** "browser-idle-startup" (hune.manifest): once per launch. */
  startup() {
    if (started) return;
    started = true;
    this.run().catch((e) => console.error(`${TAG} ${e}`));
  },

  async run() {
    if (!PACKS.length) return null;
    const root = installDir();
    const key = `${root}|${PACKS.map((f) => f.sha256).join(",")}`;
    const result = await ensurePacks({
      files: PACKS,
      base: Services.prefs.getStringPref(PREF_BASE, ""),
      io: folderIO(root),
      fetch: (url, init) => fetch(url, init),
      checkHashes: Services.prefs.getStringPref(PREF_CHECKED, "") !== key,
    });
    if (result.skipped) {
      console.warn(`${TAG} packs not fetched: ${result.skipped}`);
    }
    // A warning, not an error: Hune works without its packs, and the
    // download is tried again at the next start.
    for (const f of result.failed) {
      console.warn(
        `${TAG} ${f.path} not installed (${f.reason}); tried again at the next start`,
      );
    }
    if (result.installed.length) {
      console.info(
        `${TAG} installed, used from the next start: ${
          result.installed.join(", ")
        }`,
      );
    }
    if (!result.skipped && !result.failed.length) {
      Services.prefs.setStringPref(PREF_CHECKED, key);
    }
    return result;
  },
};
