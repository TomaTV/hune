// SPDX-License-Identifier: MPL-2.0
//
// Release manifests for Hune on Gecko (G11, docs/releases.md).
//
// A release is a portable zip and an installer attached to a GitHub
// release, plus `hune-release.json`: version, file names, sizes, SHA-256
// and an Ed25519 signature over the manifest body. Hune (later) fetches the
// manifest, checks the signature with the public key it ships, and only
// then offers the download. The private key lives only in the CI secret
// HUNE_RELEASE_KEY (base64 PKCS#8); nothing here logs it.
//
//   deno run -A hune/release.ts keygen                 # prints a new key pair
//   deno run -A hune/release.ts manifest <version> <file>... > body.json
//   HUNE_RELEASE_KEY=... deno run -A hune/release.ts sign body.json > hune-release.json
//   deno run -A hune/release.ts verify hune-release.json <public-key-b64>
//   deno run -A hune/release.ts files <version> <Hune folder> <out folder>
//   deno run -A hune/release.ts rollout hune-release.json <0-100> > body.json
//   deno run -A hune/release.ts initial-rollout <version> [tag message file] [<previous tag or -> <ref>]
//
// `manifest --rollout <n>` and `rollout` set the signed share of installs
// offered the release (staged rollout, docs/releases.md); `rollout` takes a
// published manifest and prints its body with the new share, to sign again.
// `initial-rollout` with the previous tag and the ref also looks for a
// security release (securityReasons in notes.ts), which starts at 100.
//
// `sign` stamps `seq` with the signing time (UTC milliseconds, always above
// the body's previous seq): the browser refuses a manifest signed before
// the newest one it has seen, so an old signed manifest cannot be replayed.
//
// `files` writes the per-file set for updates that download only changed
// files (docs/releases.md): every file of the folder compressed on its own
// as <out>/files/<sha256>.gz (one copy per content), and the list
// <out>/Hune-<version>-windows-x86_64-files.json.gz (path, size, SHA-256,
// compressed size of each file). The list goes into the manifest with the
// zip, so its SHA-256 is signed. It prints the list's path.

import { decodeBase64, encodeBase64 } from "@std/encoding/base64";
import * as path from "@std/path";
import { existsSync } from "@std/fs";
import { PACK_LIST, parsePackList } from "./chrome/modules/HunePacksCore.mjs";
import {
  type IndexFile,
  parseIndex,
  type ReleaseIndex,
  safeRelativePath,
} from "./chrome/modules/HuneUpdateCore.mjs";
import { collect, securityReasons } from "./notes.ts";

export interface ReleaseFile {
  name: string;
  size: number;
  sha256: string;
}

export interface ReleaseBody {
  product: "hune";
  version: string;
  date: string;
  files: ReleaseFile[];
  /** Share of installs offered the release, 0 to 100 (absent: 100). */
  rollout?: number;
  /**
   * Signing time in UTC milliseconds, set by `sign` (stampSeq); the browser
   * refuses a manifest with a lower seq than one it has seen. Absent only
   * in a body not signed yet.
   */
  seq?: number;
}

/**
 * The share a new release starts at (docs/releases.md, "Staged rollout"):
 * a security release (`security` holds why, see securityReasons in
 * notes.ts) starts at 100, and a `rollout:` line under 100 in its tag
 * message is an error; otherwise a line `rollout: <0-100>` in the tag's
 * message wins; otherwise a patch release (x.y.Z, Z > 0: fixes) or a
 * pre-release goes to every install at once and a minor or major one to
 * 10 % first.
 */
export function initialRollout(
  version: string,
  tagMessage = "",
  security: string[] = [],
): number {
  const asked = /^rollout:\s*(\d{1,3})\s*$/im.exec(tagMessage);
  if (asked && Number(asked[1]) > 100) {
    throw new Error(`rollout ${asked[1]} is not between 0 and 100`);
  }
  if (security.length) {
    if (asked && Number(asked[1]) !== 100) {
      throw new Error(
        `a security release starts at 100 (${
          security.join("; ")
        }): remove "rollout: ${asked[1]}" from the tag message`,
      );
    }
    return 100;
  }
  if (asked) return Number(asked[1]);
  const m = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(version);
  if (!m) throw new Error(`version not understood: ${version}`);
  return Number(m[3]) > 0 || m[4] ? 100 : 10;
}

function checkRollout(rollout: number): number {
  if (!Number.isInteger(rollout) || rollout < 0 || rollout > 100) {
    throw new Error(`rollout ${rollout} is not an integer from 0 to 100`);
  }
  return rollout;
}

/** The body of a signed manifest with another rollout share, to sign again. */
export function withRollout(
  release: SignedRelease,
  rollout: number,
): ReleaseBody {
  const { signature: _, ...body } = release;
  return { ...body, rollout: checkRollout(rollout) };
}

/**
 * The body with `seq` set to the signing time, above any seq it had (a
 * manifest signed again, or a clock behind): every new signature orders
 * after the previous one.
 */
export function stampSeq(body: ReleaseBody, now = Date.now()): ReleaseBody {
  return { ...body, seq: Math.max(now, (body.seq ?? 0) + 1) };
}

export interface SignedRelease extends ReleaseBody {
  signature: string; // base64 Ed25519 over canonical(body)
}

/** A copy backed by a plain ArrayBuffer, as WebCrypto's types want. */
function bytes(u: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(u);
}

/** The exact bytes that are signed: the body's JSON with sorted keys. */
export function canonical(body: ReleaseBody): Uint8Array<ArrayBuffer> {
  const sortKeys = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sortKeys)
      : v && typeof v === "object"
      ? Object.fromEntries(
        Object.keys(v as Record<string, unknown>).sort().map((
          k,
        ) => [k, sortKeys((v as Record<string, unknown>)[k])]),
      )
      : v;
  return bytes(new TextEncoder().encode(JSON.stringify(sortKeys(body))));
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes(data));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function describe(file: string): Promise<ReleaseFile> {
  const data = await Deno.readFile(file);
  return {
    name: path.basename(file),
    size: data.byteLength,
    sha256: await sha256Hex(data),
  };
}

export async function sign(
  body: ReleaseBody,
  pkcs8: Uint8Array,
): Promise<SignedRelease> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    bytes(pkcs8),
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("Ed25519", key, canonical(body));
  return { ...body, signature: encodeBase64(new Uint8Array(sig)) };
}

export async function verify(
  release: SignedRelease,
  publicRaw: Uint8Array,
): Promise<boolean> {
  const { signature, ...body } = release;
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(publicRaw),
    { name: "Ed25519" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "Ed25519",
    key,
    bytes(decodeBase64(signature)),
    canonical(body as ReleaseBody),
  );
}

export async function gzip(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(
    await new Response(
      new Blob([bytes(data)]).stream().pipeThrough(
        new CompressionStream("gzip"),
      ),
    ).arrayBuffer(),
  );
}

/** Relative paths ("/") of every file under `root`, sorted. */
function walk(root: string, prefix = ""): string[] {
  const out: string[] = [];
  const entries = [...Deno.readDirSync(path.join(root, prefix))]
    .sort((a, b) => a.name < b.name ? -1 : 1);
  if (!entries.length) {
    // Not representable in a list of files: the zip would have it, an
    // update file by file would not.
    throw new Error(`empty folder in the package: ${prefix}`);
  }
  for (const e of entries) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory) out.push(...walk(root, rel));
    else if (e.isFile) out.push(rel);
    else throw new Error(`not a file or folder: ${rel}`);
  }
  return out;
}

/**
 * The per-file set of a package folder (see the top of this file). Throws
 * when a path cannot be updated file by file (safeRelativePath), so a
 * release never ships a list the browser would refuse.
 */
export async function writeFileSet(
  version: string,
  root: string,
  out: string,
  target = "windows",
): Promise<{ index: string; list: ReleaseIndex }> {
  Deno.mkdirSync(path.join(out, "files"), { recursive: true });
  const files: IndexFile[] = [];
  for (const rel of walk(root)) {
    if (!safeRelativePath(rel)) {
      throw new Error(`path not supported by per-file updates: ${rel}`);
    }
    const data = await Deno.readFile(path.join(root, rel));
    const sha256 = await sha256Hex(data);
    const gz = path.join(out, "files", `${sha256}.gz`);
    let compressed: number;
    try {
      compressed = Deno.statSync(gz).size;
    } catch {
      const packed = await gzip(data);
      Deno.writeFileSync(gz, packed);
      compressed = packed.byteLength;
    }
    files.push({ path: rel, size: data.byteLength, sha256, compressed });
  }
  // A light package (package.ts --packs): its pack files are not in the
  // release, and an update keeps the ones the install folder has with the
  // same SHA-256 (HuneUpdateCore.mjs planUpdate).
  const packList = path.join(root, PACK_LIST);
  const list: ReleaseIndex = { product: "hune", version, target, files };
  if (existsSync(packList)) {
    list.packs = parsePackList(Deno.readTextFileSync(packList)).map((p) => ({
      path: p.path,
      size: p.size,
      sha256: p.sha256,
    }));
  }
  const text = JSON.stringify(list);
  parseIndex(text, version); // what the browser will check
  const index = path.join(
    out,
    `Hune-${version}-${target}-x86_64-files.json.gz`,
  );
  Deno.writeFileSync(index, await gzip(new TextEncoder().encode(text)));
  return { index, list };
}

async function main(args: string[]): Promise<number> {
  const [cmd, ...rest] = args;
  if (cmd === "keygen") {
    const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
      "sign",
      "verify",
    ]) as CryptoKeyPair;
    const priv = new Uint8Array(
      await crypto.subtle.exportKey("pkcs8", pair.privateKey),
    );
    const pub = new Uint8Array(
      await crypto.subtle.exportKey("raw", pair.publicKey),
    );
    console.log(`public  ${encodeBase64(pub)}`);
    console.log(
      `private ${encodeBase64(priv)}  (CI secret HUNE_RELEASE_KEY only)`,
    );
    return 0;
  }
  if (cmd === "manifest" && rest.length >= 2) {
    const r = rest.indexOf("--rollout");
    const rollout = r >= 0 ? checkRollout(Number(rest[r + 1])) : undefined;
    if (r >= 0) rest.splice(r, 2);
    const [version, ...files] = rest;
    const body: ReleaseBody = {
      product: "hune",
      version,
      date: new Date().toISOString(),
      files: await Promise.all(files.map(describe)),
    };
    if (rollout !== undefined) body.rollout = rollout;
    console.log(JSON.stringify(body, null, 2));
    return 0;
  }
  if (cmd === "rollout" && rest.length === 2) {
    const release = JSON.parse(
      await Deno.readTextFile(rest[0]),
    ) as SignedRelease;
    console.log(JSON.stringify(withRollout(release, Number(rest[1])), null, 2));
    return 0;
  }
  if (
    cmd === "initial-rollout" && (rest.length <= 2 || rest.length === 4) &&
    rest.length >= 1
  ) {
    const message = rest[1] ? await Deno.readTextFile(rest[1]) : "";
    const security = rest.length === 4
      ? securityReasons(collect(rest[2], rest[3]), message)
      : [];
    for (const why of security) console.error(`security release: ${why}`);
    console.log(initialRollout(rest[0], message, security));
    return 0;
  }
  if (cmd === "sign" && rest.length === 1) {
    const secret = Deno.env.get("HUNE_RELEASE_KEY");
    if (!secret) {
      console.error("HUNE_RELEASE_KEY is not set");
      return 2;
    }
    const body = JSON.parse(await Deno.readTextFile(rest[0])) as ReleaseBody;
    console.log(
      JSON.stringify(await sign(stampSeq(body), decodeBase64(secret)), null, 2),
    );
    return 0;
  }
  if (cmd === "files" && rest.length === 3) {
    const [version, root, out] = rest;
    const { index, list } = await writeFileSet(version, root, out);
    const packed = list.files.reduce((n, f) => n + f.compressed, 0);
    console.error(
      `${list.files.length} files, ${
        (packed / 1e6).toFixed(1)
      } MB compressed one by one`,
    );
    console.log(index);
    return 0;
  }
  if (cmd === "verify" && rest.length === 2) {
    const release = JSON.parse(
      await Deno.readTextFile(rest[0]),
    ) as SignedRelease;
    const ok = await verify(release, decodeBase64(rest[1]));
    console.log(ok ? "signature ok" : "SIGNATURE INVALID");
    return ok ? 0 : 1;
  }
  console.error(
    "usage: release.ts keygen | manifest <version> [--rollout <0-100>] <file>... | sign <body.json> | verify <release.json> <public-key> | files <version> <Hune folder> <out folder> | rollout <release.json> <0-100> | initial-rollout <version> [tag message file] [<previous tag or -> <ref>]",
  );
  return 2;
}

if (import.meta.main) Deno.exit(await main(Deno.args));
