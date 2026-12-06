// SPDX-License-Identifier: MPL-2.0
//
// The updater's check (hune/chrome/modules/HuneUpdate.sys.mjs, the very
// file Hune loads) run in Deno with the browser's services replaced by
// small fakes: a replayed manifest (signed before one already seen) is
// refused, and an install left out of a staged rollout removes a copy it
// had already downloaded. Its resource:// imports are pointed at the real
// HuneUpdateCore.mjs and at stand-ins for the build module (a test key)
// and the wallpaper module (readCapped).
//
//   deno test -A hune/update_check_test.ts

import { assert, assertEquals } from "@std/assert";
import { encodeBase64 } from "@std/encoding/base64";
import { toFileUrl } from "@std/path";
import { type ReleaseBody, sign } from "./release.ts";

const SOURCE = new URL("./chrome/modules/HuneUpdate.sys.mjs", import.meta.url);
const CORE = new URL("./chrome/modules/HuneUpdateCore.mjs", import.meta.url);
const PROFILE = "C:\\profile";
const UPDATE_DIR = `${PROFILE}\\hune-update`;
const SEQ = 1_800_000_000_000;

interface Updater {
  check(): Promise<void>;
  readonly state: { status: string };
}

interface Run {
  prefs: Map<string, string | boolean>;
  removed: string[];
  fetched: string[];
  errors: string[];
}

async function keys() {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ]) as CryptoKeyPair;
  return {
    pkcs8: new Uint8Array(
      await crypto.subtle.exportKey("pkcs8", pair.privateKey),
    ),
    pub: encodeBase64(
      new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
    ),
  };
}

function body(version: string, seq: number, rollout?: number): ReleaseBody {
  const b: ReleaseBody = {
    product: "hune",
    version,
    date: "2026-12-06T12:00:00.000Z",
    seq,
    files: [{
      name: `Hune-${version}-windows-x86_64-portable.zip`,
      size: 1234,
      sha256: "a".repeat(64),
    }],
  };
  if (rollout !== undefined) b.rollout = rollout;
  return b;
}

let copies = 0;

/** A fresh copy of the updater (its state is per module), built for 1.0.0. */
async function loadUpdater(dir: string, publicKey: string): Promise<Updater> {
  const n = ++copies;
  const build = `${dir}/HuneBuild-${n}.mjs`;
  Deno.writeTextFileSync(
    build,
    `export const VERSION = "1.0.0";\nexport const PUBLIC_KEY = ${
      JSON.stringify(publicKey)
    };\nexport const PACKS = [];\n`,
  );
  const wallpaper = `${dir}/HuneWallpaper-${n}.mjs`;
  Deno.writeTextFileSync(
    wallpaper,
    "export async function readCapped(res) { return new Uint8Array(await res.arrayBuffer()); }\n",
  );
  let text = Deno.readTextFileSync(SOURCE);
  for (
    const [from, to] of [
      ["resource://hune-modules/HuneBuild.mjs", toFileUrl(build).href],
      [
        "resource://hune-modules/HuneWallpaper.sys.mjs",
        toFileUrl(wallpaper).href,
      ],
      ["resource://hune-modules/HuneUpdateCore.mjs", CORE.href],
    ]
  ) {
    assert(text.includes(`"${from}"`), `HuneUpdate.sys.mjs imports ${from}`);
    text = text.replaceAll(`"${from}"`, `"${to}"`);
  }
  const file = `${dir}/HuneUpdate-${n}.sys.mjs`;
  Deno.writeTextFileSync(file, text);
  const module = await import(toFileUrl(file).href);
  return module.HuneUpdate as Updater;
}

/** Browser globals the check uses, faked; returns what it did. */
function fakeBrowser(manifest: string, prefs: Record<string, string>): Run {
  const run: Run = {
    prefs: new Map(Object.entries(prefs)),
    removed: [],
    fetched: [],
    errors: [],
  };
  const g = globalThis as unknown as Record<string, unknown>;
  g.ChromeUtils = {
    defineESModuleGetters(lazy: Record<string, unknown>) {
      lazy.AppConstants = { platform: "win" };
    },
  };
  g.Services = {
    prefs: {
      getBoolPref: (name: string, fallback: boolean) =>
        run.prefs.has(name) ? run.prefs.get(name) : fallback,
      getStringPref: (name: string, fallback: string) =>
        run.prefs.has(name) ? run.prefs.get(name) : fallback,
      setStringPref: (name: string, value: string) =>
        run.prefs.set(name, value),
      clearUserPref: (name: string) => run.prefs.delete(name),
    },
    locale: { appLocaleAsBCP47: "en-US" },
    wm: { getEnumerator: () => [] },
  };
  g.PathUtils = {
    profileDir: PROFILE,
    join: (...parts: string[]) => parts.join("\\"),
    filename: (p: string) => p.split("\\").at(-1),
  };
  g.IOUtils = {
    exists: () => Promise.resolve(false),
    remove: (p: string) => {
      run.removed.push(p);
      return Promise.resolve();
    },
  };
  g.fetch = (url: string) => {
    run.fetched.push(String(url));
    return Promise.resolve(new Response(manifest));
  };
  return run;
}

async function check(
  release: ReleaseBody,
  prefs: Record<string, string>,
): Promise<Run & { status: string }> {
  const dir = Deno.makeTempDirSync({ prefix: "hune-update-check-" });
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const realInfo = console.info;
  try {
    const k = await keys();
    const text = JSON.stringify(await sign(release, k.pkcs8));
    const run = fakeBrowser(text, {
      "hune.update.baseUrl": "https://dl.example.org/updates/",
      "hune.update.manifest": "",
      ...prefs,
    });
    console.error = (...a: unknown[]) => run.errors.push(a.join(" "));
    console.info = () => {};
    const updater = await loadUpdater(dir, k.pub);
    await updater.check();
    return { ...run, status: updater.state.status };
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    console.info = realInfo;
    Deno.removeSync(dir, { recursive: true });
  }
}

Deno.test("held back by a staged rollout: a copy already downloaded is removed", async () => {
  // Drawn 80 for 1.1.0, which is now at 0 % (stopped) or 10 %.
  for (const rollout of [0, 10]) {
    const run = await check(body("1.1.0", SEQ, rollout), {
      "hune.update.rolloutDraw": "1.1.0:80",
    });
    assertEquals(run.status, "idle");
    assertEquals(run.removed, [UPDATE_DIR], `rollout ${rollout}`);
    assertEquals(run.fetched.length, 1, "only the manifest was read");
  }
});

Deno.test("replay: a manifest signed before one already seen is refused", async () => {
  const older = await check(body("1.1.0", SEQ, 100), {
    "hune.update.seq": String(SEQ + 1),
  });
  assertEquals(older.status, "failed");
  assert(older.errors.some((e) => e.includes("signed before one already")));
  assertEquals(older.prefs.get("hune.update.seq"), String(SEQ + 1));
  assertEquals(older.fetched.length, 1, "nothing downloaded");
  assertEquals(older.removed, []);

  // The same manifest again (equal seq) is fine; a newer one raises it.
  const same = await check(body("0.9.0", SEQ), {
    "hune.update.seq": String(SEQ),
  });
  assertEquals(same.status, "idle");
  const newer = await check(body("0.9.0", SEQ + 5), {
    "hune.update.seq": String(SEQ),
  });
  assertEquals(newer.status, "idle");
  assertEquals(newer.prefs.get("hune.update.seq"), String(SEQ + 5));
  // A first check keeps what it saw.
  const first = await check(body("0.9.0", SEQ), {});
  assertEquals(first.prefs.get("hune.update.seq"), String(SEQ));
});
