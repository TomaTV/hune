// SPDX-License-Identifier: MPL-2.0
// deno test hune/release_test.ts
import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  canonical,
  initialRollout,
  type ReleaseBody,
  sign,
  verify,
  withRollout,
} from "./release.ts";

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

Deno.test("initial rollout: patches at once, minors and majors at 10 %", () => {
  assertEquals(initialRollout("1.0.1"), 100);
  assertEquals(initialRollout("1.2.13"), 100);
  assertEquals(initialRollout("1.1.0"), 10);
  assertEquals(initialRollout("2.0.0"), 10);
  assertEquals(initialRollout("1.1.0-beta.2"), 100);
  assertEquals(initialRollout("0.1.0-gecko.3"), 100);
});

Deno.test("initial rollout: a rollout line in the tag message wins", () => {
  assertEquals(initialRollout("1.1.0", "Hune 1.1.0\n\nrollout: 100\n"), 100);
  assertEquals(initialRollout("1.0.2", "Rollout: 25"), 25);
  assertEquals(initialRollout("1.0.2", "rollout: 0"), 0);
  assertEquals(initialRollout("1.1.0", "a rollout: 50 in a sentence"), 10);
  assertThrows(() => initialRollout("1.0.2", "rollout: 101"));
  assertThrows(() => initialRollout("v1.0.2"));
});

Deno.test("a new rollout share is signed again and the old one no longer verifies", async () => {
  const k = await pair();
  const signed = await sign({ ...body, rollout: 10 }, k.priv);
  const raised = withRollout(signed, 50);
  assertEquals(raised.rollout, 50);
  assertEquals("signature" in raised, false);
  assertEquals(raised.files, body.files);
  assertEquals(
    await verify({ ...raised, signature: signed.signature }, k.pub),
    false,
  );
  assert(await verify(await sign(raised, k.priv), k.pub));
  for (const bad of [-1, 101, 12.5, NaN]) {
    assertThrows(() => withRollout(signed, bad));
  }
});
