// SPDX-License-Identifier: MPL-2.0
//
// Release manifests for Hune on Gecko (G11, docs/releases.md).
//
// A release is a portable zip (and later an installer) attached to a GitHub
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

import { decodeBase64, encodeBase64 } from "@std/encoding/base64";
import * as path from "@std/path";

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
    const [version, ...files] = rest;
    const body: ReleaseBody = {
      product: "hune",
      version,
      date: new Date().toISOString(),
      files: await Promise.all(files.map(describe)),
    };
    console.log(JSON.stringify(body, null, 2));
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
      JSON.stringify(await sign(body, decodeBase64(secret)), null, 2),
    );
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
    "usage: release.ts keygen | manifest <version> <file>... | sign <body.json> | verify <release.json> <public-key>",
  );
  return 2;
}

if (import.meta.main) Deno.exit(await main(Deno.args));
