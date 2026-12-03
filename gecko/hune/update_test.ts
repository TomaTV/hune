// SPDX-License-Identifier: MPL-2.0
//
// Unit tests of the browser side of updates (hune/chrome/modules/
// HuneUpdateCore.mjs, the very file Hune loads): signed manifests from
// hune/release.ts accepted, anything else refused, version order, file
// choice, download check, install script.
//
//   deno test -A hune/update_test.ts

import { assert, assertEquals, assertThrows } from "@std/assert";
import { encodeBase64 } from "@std/encoding/base64";
import {
  canonical,
  checkDownload,
  compareVersions,
  hex,
  INSTALL_SCRIPT,
  parseManifest,
  pickFile,
  safeScriptArgument,
  verifyManifest,
} from "./chrome/modules/HuneUpdateCore.mjs";
import { buildModule } from "./apply.ts";
import {
  canonical as releaseCanonical,
  type ReleaseBody,
  sign,
} from "./release.ts";

const BODY: ReleaseBody = {
  product: "hune",
  version: "0.1.0-gecko.2",
  date: "2026-12-03T12:00:00.000Z",
  files: [{
    name: "Hune-0.1.0-gecko.2-windows-x86_64-portable.zip",
    size: 1234,
    sha256: "a".repeat(64),
  }],
};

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

Deno.test("canonical form is the one release.ts signs", () => {
  assertEquals(canonical(BODY), releaseCanonical(BODY));
  const { files, version, ...rest } = BODY;
  const shuffled = { files, version, ...rest };
  assertEquals(canonical(shuffled), releaseCanonical(BODY));
});

Deno.test("a manifest signed by release.ts is accepted", async () => {
  const k = await keys();
  const text = JSON.stringify(await sign(BODY, k.pkcs8));
  const { body, signature } = parseManifest(text);
  assert(await verifyManifest(body, signature, k.pub));
});

Deno.test("a changed manifest is refused", async () => {
  const k = await keys();
  const signed = await sign(BODY, k.pkcs8);
  for (
    const tampered of [
      { ...signed, version: "9.9.9" },
      {
        ...signed,
        files: [{ ...BODY.files[0], sha256: "b".repeat(64) }],
      },
      { ...signed, extra: "x" },
    ]
  ) {
    const { body, signature } = parseManifest(JSON.stringify(tampered));
    assertEquals(await verifyManifest(body, signature, k.pub), false);
  }
});

Deno.test("another key, a broken signature or key are refused", async () => {
  const k = await keys();
  const other = await keys();
  const signed = await sign(BODY, k.pkcs8);
  const { body, signature } = parseManifest(JSON.stringify(signed));
  assertEquals(await verifyManifest(body, signature, other.pub), false);
  assertEquals(await verifyManifest(body, "AAAA", k.pub), false);
  assertEquals(await verifyManifest(body, "not base64!", k.pub), false);
  assertEquals(await verifyManifest(body, signature, ""), false);
  assertEquals(await verifyManifest(body, signature, "AAAA"), false);
});

Deno.test("manifests not shaped as release.ts writes them are refused", () => {
  const ok = { ...BODY, signature: "x" };
  const bad = [
    "not json",
    "[]",
    JSON.stringify(BODY), // no signature
    JSON.stringify({ ...ok, product: "floorp" }),
    JSON.stringify({ ...ok, version: "latest" }),
    JSON.stringify({ ...ok, files: [] }),
    JSON.stringify({ ...ok, files: [{ ...BODY.files[0], name: "../x.zip" }] }),
    JSON.stringify({ ...ok, files: [{ ...BODY.files[0], name: "a\\b.zip" }] }),
    JSON.stringify({ ...ok, files: [{ ...BODY.files[0], size: -1 }] }),
    JSON.stringify({ ...ok, files: [{ ...BODY.files[0], sha256: "abc" }] }),
    JSON.stringify({ ...ok, pad: "x".repeat(70_000) }),
  ];
  for (const text of bad) assertThrows(() => parseManifest(text));
  assertEquals(parseManifest(JSON.stringify(ok)).body, BODY);
});

Deno.test("version order", () => {
  const ordered = [
    "0.1.0-gecko.1",
    "0.1.0-gecko.2",
    "0.1.0-gecko.10",
    "0.1.0",
    "0.1.1",
    "0.2.0",
    "1.0.0-alpha",
    "1.0.0-alpha.1",
    "1.0.0-beta",
    "1.0.0",
    "10.0.0",
  ];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = 0; j < ordered.length; j++) {
      assertEquals(
        compareVersions(ordered[i], ordered[j]),
        Math.sign(i - j),
        `${ordered[i]} vs ${ordered[j]}`,
      );
    }
  }
  assertThrows(() => compareVersions("1.0", "1.0.0"));
});

Deno.test("the Windows zip is picked", () => {
  const body = {
    ...BODY,
    files: [
      { ...BODY.files[0], name: "Hune-1-linux-x86_64-portable.zip" },
      BODY.files[0],
    ],
  };
  assertEquals(pickFile(body, "windows"), BODY.files[0]);
  assertEquals(pickFile({ ...BODY, files: [body.files[0]] }, "windows"), null);
});

Deno.test("a download with another sha256 or size is refused", async () => {
  const data = new Uint8Array(new TextEncoder().encode("hune update test"));
  const sha = hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
  );
  const file = { name: "x.zip", size: data.length, sha256: sha };
  assertEquals(checkDownload(file, data.length, sha), "");
  assert(checkDownload(file, data.length, "0".repeat(64)));
  assert(checkDownload(file, data.length + 1, sha));
  assert(checkDownload({ ...file, sha256: "a".repeat(64) }, data.length, sha));
});

Deno.test("install script: ASCII, CRLF, paths only as arguments", () => {
  assert(/^[\x20-\x7e\r\n]*$/.test(INSTALL_SCRIPT));
  assert(!INSTALL_SCRIPT.replaceAll("\r\n", "").includes("\n"));
  assert(!/[A-Za-z]:\\Users/.test(INSTALL_SCRIPT));
  assert(safeScriptArgument("C:\\Users\\x y\\AppData\\Roaming\\Hune"));
  for (const bad of ["", "C:\\100%\\Hune", 'C:\\a"b', "a\nb"]) {
    assertEquals(safeScriptArgument(bad), false);
  }
});

Deno.test("build module: no key means no updates, a bad key fails", () => {
  assert(
    buildModule("0.1.0-gecko.1", "NONE-YET\n").includes(
      'PUBLIC_KEY = "";',
    ),
  );
  const key = encodeBase64(new Uint8Array(32).fill(7));
  assert(buildModule("0.1.0-gecko.1", key).includes(key));
  assertThrows(() => buildModule("0.1.0-gecko.1", "AAAA"));
  assertThrows(() => buildModule("latest", key));
});
