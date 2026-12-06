// SPDX-License-Identifier: MPL-2.0
// deno test hune/release_test.ts
import { assert, assertEquals, assertThrows } from "@std/assert";
import { encodeBase64 } from "@std/encoding/base64";
import { fromFileUrl } from "@std/path";
import { parseManifest } from "./chrome/modules/HuneUpdateCore.mjs";
import {
  canonical,
  initialRollout,
  type ReleaseBody,
  sign,
  type SignedRelease,
  stampSeq,
  verify,
  withRollout,
} from "./release.ts";

const body: ReleaseBody = {
  product: "hune",
  version: "0.1.0-gecko.1",
  date: "2026-12-02T23:00:00.000Z",
  files: [{ name: "Hune.zip", size: 3, sha256: "a".repeat(64) }],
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

Deno.test("initial rollout: a security release starts at 100", () => {
  const why = ["security commit: security: fix"];
  assertEquals(initialRollout("1.1.0", "", why), 100);
  assertEquals(initialRollout("2.0.0", "Hune 2.0.0", why), 100);
  assertEquals(initialRollout("1.1.0", "rollout: 100", why), 100);
  // A lower share asked for a security release is a mistake, said plainly.
  assertThrows(
    () => initialRollout("1.1.0", "rollout: 10", why),
    Error,
    "security release starts at 100",
  );
  assertThrows(() => initialRollout("1.0.2", "rollout: 0", why));
  assertThrows(() => initialRollout("1.0.2", "rollout: 101", why));
});

Deno.test("seq: every signature orders after the previous one", () => {
  assertEquals(stampSeq(body, 1000).seq, 1000);
  assertEquals(stampSeq({ ...body, seq: 999 }, 1000).seq, 1000);
  // Signed again within the same millisecond, or with a clock behind.
  assertEquals(stampSeq({ ...body, seq: 1000 }, 1000).seq, 1001);
  assertEquals(stampSeq({ ...body, seq: 5000 }, 1000).seq, 5001);
});

async function cli(args: string[], key?: string) {
  const out = await new Deno.Command(Deno.execPath(), {
    args: [
      "run",
      "-A",
      fromFileUrl(new URL("./release.ts", import.meta.url)),
      ...args,
    ],
    env: key ? { HUNE_RELEASE_KEY: key } : {},
    stdout: "piped",
    stderr: "piped",
  }).output();
  return {
    code: out.code,
    stdout: new TextDecoder().decode(out.stdout),
    stderr: new TextDecoder().decode(out.stderr),
  };
}

Deno.test("release.ts sign stamps seq; signed again, it is higher", async () => {
  const k = await pair();
  const dir = await Deno.makeTempDir({ prefix: "hune-release-test-" });
  try {
    const bodyFile = `${dir}/body.json`;
    // A fresh copy: "tampered manifest fails" changes body.files in place.
    await Deno.writeTextFile(
      bodyFile,
      JSON.stringify({
        ...body,
        files: [{ ...body.files[0], sha256: "a".repeat(64) }],
      }),
    );
    const before = Date.now();
    const first = await cli(["sign", bodyFile], encodeBase64(k.priv));
    assertEquals(first.code, 0, first.stderr);
    const signed = JSON.parse(first.stdout) as SignedRelease;
    assert(signed.seq! >= before && signed.seq! <= Date.now());
    assert(await verify(signed, k.pub));
    // What the browser reads (HuneUpdateCore.mjs) accepts it.
    assertEquals(parseManifest(first.stdout).body.seq, signed.seq);
    // The rollout workflow: new share, signed again, seq higher.
    const releaseFile = `${dir}/hune-release.json`;
    await Deno.writeTextFile(releaseFile, first.stdout);
    const raised = await cli(["rollout", releaseFile, "50"]);
    assertEquals(raised.code, 0, raised.stderr);
    await Deno.writeTextFile(bodyFile, raised.stdout);
    const again = await cli(["sign", bodyFile], encodeBase64(k.priv));
    const resigned = JSON.parse(again.stdout) as SignedRelease;
    assert(resigned.seq! > signed.seq!);
    assertEquals(resigned.rollout, 50);
    assert(await verify(resigned, k.pub));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
