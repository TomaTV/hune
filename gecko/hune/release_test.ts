// SPDX-License-Identifier: MPL-2.0
// deno test hune/release_test.ts
import { assert, assertEquals } from "@std/assert";
import { canonical, type ReleaseBody, sign, verify } from "./release.ts";

const body: ReleaseBody = {
  product: "hune",
  version: "0.1.0-gecko.1",
  date: "2026-12-02T23:00:00.000Z",
  files: [{ name: "Hune.zip", size: 3, sha256: "ab" }],
};

async function pair() {
  const p = await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ]) as CryptoKeyPair;
  return {
    priv: new Uint8Array(await crypto.subtle.exportKey("pkcs8", p.privateKey)),
    pub: new Uint8Array(await crypto.subtle.exportKey("raw", p.publicKey)),
  };
}

Deno.test("canonical form ignores key order", () => {
  const shuffled = {
    files: body.files,
    version: body.version,
    date: body.date,
    product: "hune",
  } as ReleaseBody;
  assertEquals(canonical(shuffled), canonical(body));
});

Deno.test("signed manifest verifies", async () => {
  const k = await pair();
  assert(await verify(await sign(body, k.priv), k.pub));
});

Deno.test("tampered manifest fails", async () => {
  const k = await pair();
  const signed = await sign(body, k.priv);
  signed.files[0].sha256 = "cd";
  assert(!(await verify(signed, k.pub)));
});

Deno.test("another key fails", async () => {
  const a = await pair();
  const b = await pair();
  assert(!(await verify(await sign(body, a.priv), b.pub)));
});
