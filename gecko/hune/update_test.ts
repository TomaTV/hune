// SPDX-License-Identifier: MPL-2.0
//
// Unit tests of the browser side of updates (hune/chrome/modules/
// HuneUpdateCore.mjs, the very file Hune loads): signed manifests from
// hune/release.ts accepted, anything else refused, version order, file
// choice, download check, install script.
//
//   deno test -A hune/update_test.ts

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { encodeBase64 } from "@std/encoding/base64";
import {
  canonical,
  changesText,
  checkDownload,
  checkSeq,
  compareVersions,
  hex,
  type IndexFile,
  type IndexPack,
  inRollout,
  INSTALL_SCRIPT,
  type InstalledFile,
  MAX_CHANGED_FILES,
  parseIndex,
  parseManifest,
  pickFile,
  pickIndex,
  planUpdate,
  type ReleaseIndex,
  rolloutDraw,
  safeRelativePath,
  safeScriptArgument,
  updateUrls,
  verifyManifest,
} from "./chrome/modules/HuneUpdateCore.mjs";
import {
  type PackFile,
  packListText,
} from "./chrome/modules/HunePacksCore.mjs";
import { buildModule } from "./apply.ts";
import {
  canonical as releaseCanonical,
  type ReleaseBody,
  sign,
  writeFileSet,
} from "./release.ts";

const BODY: ReleaseBody & { seq: number } = {
  product: "hune",
  version: "0.1.0-gecko.2",
  date: "2026-12-03T12:00:00.000Z",
  seq: 1_796_385_600_000,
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

Deno.test("replay: a manifest needs a signed seq, never lower than one seen", async () => {
  const ok = { ...BODY, signature: "x" };
  const { seq: _, ...noSeq } = ok;
  for (
    const bad of [
      noSeq,
      ...[0, -1, 1.5, "1", null, 2 ** 53].map((seq) => ({
        ...ok,
        seq,
      })),
    ]
  ) {
    assertThrows(() => parseManifest(JSON.stringify(bad)), Error, "seq");
  }
  // The highest seen is kept; equal is the same manifest read again.
  assertEquals(checkSeq(5, ""), { ok: true, saved: "5" });
  assertEquals(checkSeq(5, "5"), { ok: true, saved: "5" });
  assertEquals(checkSeq(6, "5"), { ok: true, saved: "6" });
  assertEquals(checkSeq(4, "5"), { ok: false, saved: "5" });
  assertEquals(checkSeq(BODY.seq, "garbage"), {
    ok: true,
    saved: String(BODY.seq),
  });
  // The seq is signed: lowering it by hand breaks the signature.
  const k = await keys();
  const signed = await sign(BODY, k.pkcs8);
  const { body, signature } = parseManifest(
    JSON.stringify({ ...signed, seq: BODY.seq + 1 }),
  );
  assertEquals(await verifyManifest(body, signature, k.pub), false);
});

Deno.test("the committed release key is an Ed25519 public key", async () => {
  const text = Deno.readTextFileSync(
    new URL("./release-public-key.txt", import.meta.url),
  );
  const module = buildModule("1.0.0", text);
  const key = /PUBLIC_KEY = "([^"]+)"/.exec(module)?.[1];
  assert(key, "release-public-key.txt holds no key: builds would not update");
  await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(atob(key), (c) => c.charCodeAt(0)),
    { name: "Ed25519" },
    false,
    ["verify"],
  );
});

Deno.test("a signed rollout share is read, anything else refused", async () => {
  const ok = { ...BODY, signature: "x" };
  for (const rollout of [0, 10, 100]) {
    assertEquals(
      parseManifest(JSON.stringify({ ...ok, rollout })).body.rollout,
      rollout,
    );
  }
  for (const rollout of [-1, 101, 12.5, "50", null, true]) {
    assertThrows(
      () => parseManifest(JSON.stringify({ ...ok, rollout })),
      Error,
      "rollout",
    );
  }
  // The share is signed: raising it by hand breaks the signature.
  const k = await keys();
  const signed = await sign({ ...BODY, rollout: 10 }, k.pkcs8);
  const { body, signature } = parseManifest(
    JSON.stringify({ ...signed, rollout: 100 }),
  );
  assertEquals(await verifyManifest(body, signature, k.pub), false);
  const good = parseManifest(JSON.stringify(signed));
  assert(await verifyManifest(good.body, good.signature, k.pub));
});

Deno.test("rollout draw: once per version, from 1 to 100", () => {
  const first = rolloutDraw("", "1.1.0", () => 0.42);
  assertEquals(first, { draw: 43, saved: "1.1.0:43" });
  // Kept for the same version, whatever the random source says now.
  assertEquals(rolloutDraw(first.saved, "1.1.0", () => 0.99), first);
  // A new version draws again.
  assertEquals(rolloutDraw(first.saved, "1.2.0", () => 0), {
    draw: 1,
    saved: "1.2.0:1",
  });
  assertEquals(rolloutDraw("", "1.1.0", () => 0.999999).draw, 100);
  // Anything not written by Hune is drawn again.
  for (const saved of ["1.1.0:0", "1.1.0:101", "1.1.0:x", "garbage", "1.1.0"]) {
    assertEquals(rolloutDraw(saved, "1.1.0", () => 0.5).saved, "1.1.0:51");
  }
  // A pre-release version keeps its draw too.
  assertEquals(
    rolloutDraw("0.1.0-gecko.2:7", "0.1.0-gecko.2", () => 0.5).draw,
    7,
  );
});

Deno.test("rollout: the share of installs that take the release", () => {
  assert(inRollout(BODY, 100)); // no rollout field: everyone
  assert(inRollout({ ...BODY, rollout: 100 }, 100));
  assert(inRollout({ ...BODY, rollout: 10 }, 10));
  assert(!inRollout({ ...BODY, rollout: 10 }, 11));
  assert(!inRollout({ ...BODY, rollout: 0 }, 1));
  // Over many installs, the share is about what was signed.
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let taken = 0;
  for (let i = 0; i < 10_000; i++) {
    const { draw } = rolloutDraw("", "1.1.0", random);
    if (inRollout({ ...BODY, rollout: 25 }, draw)) taken++;
  }
  assert(taken > 2300 && taken < 2700, `${taken} of 10000 at 25 %`);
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
  assert(safeScriptArgument("C:\\Users\\Thérèse\\AppData\\Local\\Hune"));
  // Quoted by Firefox (a space): & and parentheses are safe inside quotes.
  assert(safeScriptArgument("C:\\Users\\R&D Team\\Hune (2)"));
  for (
    const bad of [
      "",
      "C:\\100%\\Hune",
      'C:\\a"b',
      "a\nb",
      "C:\\Users\\R&D\\Hune",
      "C:\\Users\\a^b",
      "C:\\Users\\a|b",
      "C:\\x(2)\\Hune",
    ]
  ) {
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

// The real script, run by cmd.exe on a throwaway install folder (Windows
// only). hune.exe is a copy of Windows' systray.exe: a program without a
// window that exits at once, so "start hune.exe" shows nothing.
const WINDOWS = Deno.build.os === "windows";

async function sha256Hex(file: string): Promise<string> {
  return hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", Deno.readFileSync(file)),
    ),
  );
}

/** A folder with a space and an accent, an install, a newer zip. */
async function scriptFixture(
  oldFiles: Record<string, string> = {},
  newFiles: Record<string, string> = {},
) {
  const sys = `${Deno.env.get("SystemRoot") ?? "C:\\Windows"}\\System32`;
  const base = Deno.makeTempDirSync({ prefix: "hune update " });
  const app = `${base}\\Mes programmes é\\Hune`;
  Deno.mkdirSync(app, { recursive: true });
  Deno.copyFileSync(`${sys}\\systray.exe`, `${app}\\hune.exe`);
  Deno.writeTextFileSync(`${app}\\version.txt`, "old");
  // What the installer leaves next to hune.exe (hune/installer/hune.iss).
  Deno.copyFileSync(`${sys}\\systray.exe`, `${app}\\unins000.exe`);
  Deno.writeTextFileSync(`${app}\\unins000.dat`, "uninstall log");
  for (const [name, text] of Object.entries(oldFiles)) {
    Deno.writeTextFileSync(`${app}\\${name}`, text);
  }
  const stage = `${base}\\stage`;
  Deno.mkdirSync(`${stage}\\Hune`, { recursive: true });
  Deno.copyFileSync(`${sys}\\systray.exe`, `${stage}\\Hune\\hune.exe`);
  Deno.writeTextFileSync(`${stage}\\Hune\\version.txt`, "new");
  for (const [name, text] of Object.entries(newFiles)) {
    Deno.writeTextFileSync(`${stage}\\Hune\\${name}`, text);
  }
  const zip = `${base}\\Hune-0.1.0-gecko.2-windows-x86_64-portable.zip`;
  const tar = await new Deno.Command(`${sys}\\tar.exe`, {
    args: ["-a", "-c", "-f", zip, "-C", stage, "Hune"],
  }).output();
  assert(tar.success, "tar");
  const script = `${base}\\hune-update.cmd`;
  Deno.writeTextFileSync(script, INSTALL_SCRIPT);
  const log = `${base}\\install.log`;
  const run = async (sha: string) => {
    // 999999 is never a Windows process id (they are multiples of 4).
    const line = [
      `"${script}"`,
      "999999",
      `"${app}"`,
      `"${zip}"`,
      sha,
      `"${base}\\profile"`,
      `"${log}"`,
      "0.1.0-gecko.2",
    ].join(" ");
    const out = await new Deno.Command(`${sys}\\cmd.exe`, {
      args: ["/d", "/c", `"${line}"`],
      windowsRawArguments: true,
      stdout: "piped",
      stderr: "piped",
    }).output();
    return {
      code: out.code,
      log: Deno.readTextFileSync(log).trim().split(/\r?\n/),
      version: Deno.readTextFileSync(`${app}\\version.txt`),
    };
  };
  return { base, app, zip, run };
}

function exists(file: string): boolean {
  try {
    Deno.statSync(file);
    return true;
  } catch {
    return false;
  }
}

Deno.test({
  name: "install script: replaces a folder with a space and an accent",
  ignore: !WINDOWS,
  async fn() {
    const f = await scriptFixture();
    try {
      const r = await f.run(await sha256Hex(f.zip));
      assertEquals(r.log, ["start", "installed"]);
      assertEquals(r.code, 0);
      assertEquals(r.version, "new");
      // The installer's uninstaller is not in the zip: carried over.
      assertEquals(
        Deno.readTextFileSync(`${f.app}\\unins000.dat`),
        "uninstall log",
      );
      assertEquals(exists(`${f.app}.old`), false);
      assertEquals(exists(`${f.app}.update`), false);
      assertEquals(exists(f.zip), false);
    } finally {
      Deno.removeSync(f.base, { recursive: true });
    }
  },
});

Deno.test({
  name: "install script: a wrong SHA-256 changes nothing",
  ignore: !WINDOWS,
  async fn() {
    const f = await scriptFixture();
    try {
      const r = await f.run("0".repeat(64));
      assertEquals(r.log, [
        "start",
        "failed: the zip does not match the signed manifest, nothing changed",
      ]);
      assertEquals(r.code, 1);
      assertEquals(r.version, "old");
      assertEquals(exists(`${f.app}.update`), false);
    } finally {
      Deno.removeSync(f.base, { recursive: true });
    }
  },
});

Deno.test({
  name: "install script: an old folder that cannot be deleted changes nothing",
  ignore: !WINDOWS,
  async fn() {
    const f = await scriptFixture();
    const old = `${f.app}.old`;
    // A leftover of an earlier attempt whose hune.exe rd cannot remove:
    // another process holds it open without sharing it (as a Hune still
    // running from it would). A sharing violation stops administrators
    // too, unlike a deny ACL (the CI runner is an administrator).
    Deno.mkdirSync(old);
    Deno.copyFileSync(`${f.app}\\hune.exe`, `${old}\\hune.exe`);
    const holder = new Deno.Command("powershell", {
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$f = [IO.File]::Open($env:HUNE_LOCK, 'Open', 'Read', 'None'); " +
        "[Console]::Out.WriteLine('open'); [Console]::In.ReadLine() | Out-Null; $f.Close()",
      ],
      env: { HUNE_LOCK: `${old}\\hune.exe` },
      stdin: "piped",
      stdout: "piped",
    }).spawn();
    const reader = holder.stdout.getReader();
    const first = await reader.read();
    assertEquals(new TextDecoder().decode(first.value).trim(), "open");
    try {
      const r = await f.run(await sha256Hex(f.zip));
      assertEquals(r.log, [
        "start",
        "failed: could not replace the install folder, nothing changed",
      ]);
      assertEquals(r.code, 1);
      assertEquals(r.version, "old");
      assertEquals(exists(`${f.app}\\Hune`), false);
      assertEquals(exists(`${f.app}.update`), false);
    } finally {
      const writer = holder.stdin.getWriter();
      await writer.write(new TextEncoder().encode("\n"));
      await writer.close();
      reader.releaseLock();
      await holder.stdout.cancel();
      await holder.status;
      Deno.removeSync(f.base, { recursive: true });
    }
  },
});

// --- Optional packs across updates (CA-04) ---------------------------------

async function textSha(text: string): Promise<string> {
  return hex(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new Uint8Array(new TextEncoder().encode(text)),
      ),
    ),
  );
}

async function packList(files: Record<string, string>): Promise<string> {
  const list: PackFile[] = [];
  for (const [path, text] of Object.entries(files)) {
    list.push({
      pack: "webgpu",
      path,
      size: new TextEncoder().encode(text).length,
      sha256: await textSha(text),
    });
  }
  return packListText(list);
}

Deno.test({
  name:
    "CA-04 : zip update keeps the pack files of the release, never another build's",
  ignore: !WINDOWS,
  async fn() {
    // The release lists three pack files: the old folder has the first
    // with the right bytes, the second with another build's bytes of the
    // same size, the third not at all.
    const list = await packList({
      "dxcompiler.dll": "compiler v2",
      "onnxruntime.dll": "onnx v2",
      "mozinference.dll": "llama v2",
    });
    const f = await scriptFixture(
      { "dxcompiler.dll": "compiler v2", "onnxruntime.dll": "onnx v1" },
      { "hune-packs.txt": list },
    );
    try {
      const r = await f.run(await sha256Hex(f.zip));
      assertEquals(r.log, ["start", "installed"]);
      assertEquals(r.version, "new");
      assertEquals(
        Deno.readTextFileSync(`${f.app}\\dxcompiler.dll`),
        "compiler v2",
      );
      assertEquals(exists(`${f.app}\\onnxruntime.dll`), false);
      assertEquals(exists(`${f.app}\\mozinference.dll`), false);
      assertEquals(exists(`${f.app}.old`), false);
    } finally {
      Deno.removeSync(f.base, { recursive: true });
    }
  },
});

Deno.test({
  name: "CA-04 : zip update of a full release keeps its own pack files",
  ignore: !WINDOWS,
  async fn() {
    // The new release has the file itself: the old copy is not moved over.
    const f = await scriptFixture(
      { "dxcompiler.dll": "compiler v1" },
      { "dxcompiler.dll": "compiler v2" },
    );
    try {
      const r = await f.run(await sha256Hex(f.zip));
      assertEquals(r.log, ["start", "installed"]);
      assertEquals(
        Deno.readTextFileSync(`${f.app}\\dxcompiler.dll`),
        "compiler v2",
      );
    } finally {
      Deno.removeSync(f.base, { recursive: true });
    }
  },
});

Deno.test("CA-04 : per-file update keeps pack files with the release's SHA-256", () => {
  const list = index([entry("hune.exe"), entry("version.txt", SHA_B, 3)]);
  list.packs = [
    { path: "dxcompiler.dll", size: 7, sha256: SHA_A },
    { path: "onnxruntime.dll", size: 5, sha256: SHA_B },
  ];
  const plan = planUpdate(
    list,
    installed([
      ["hune.exe", 10, SHA_A],
      ["version.txt", 3, SHA_A],
      ["dxcompiler.dll", 7, SHA_A],
      // Another build's file, same size: removed, fetched again.
      ["onnxruntime.dll", 5, SHA_A],
      ["mozinference.dll", 9, SHA_A],
    ]),
    1_000_000,
  );
  assertEquals(plan.mode, "files");
  assertEquals(plan.put.map((f) => f.path), ["version.txt"]);
  assertEquals(plan.remove.sort(), ["mozinference.dll", "onnxruntime.dll"]);
});

Deno.test("CA-04 : the per-file list carries the pack list, checked", async () => {
  const root = Deno.makeTempDirSync({ prefix: "hune-packs-release-" });
  const out = Deno.makeTempDirSync({ prefix: "hune-packs-release-out-" });
  try {
    Deno.writeTextFileSync(`${root}/hune.exe`, "exe");
    const packs = await packList({ "dxcompiler.dll": "compiler" });
    Deno.writeTextFileSync(`${root}/hune-packs.txt`, packs);
    const { list } = await writeFileSet("0.1.0-gecko.2", root, out);
    assertEquals(list.packs, [{
      path: "dxcompiler.dll",
      size: 8,
      sha256: await textSha("compiler"),
    }]);
    assertEquals(
      list.files.map((f) => f.path),
      ["hune-packs.txt", "hune.exe"],
    );
    const text = (packs: unknown) =>
      JSON.stringify({ ...list, packs: packs as IndexPack[] });
    assertEquals(
      parseIndex(text(list.packs), "0.1.0-gecko.2").packs,
      list.packs,
    );
    for (
      const bad of [
        "dxcompiler.dll",
        [{ path: "sub/x.dll", size: 1, sha256: SHA_A }],
        [{ path: "x.dll", size: 0, sha256: SHA_A }],
        [{ path: "x.dll", size: 1, sha256: "x" }],
        // A file both in the release and in a pack.
        [{ path: "hune.exe", size: 1, sha256: SHA_A }],
      ]
    ) {
      assertThrows(() => parseIndex(text(bad), "0.1.0-gecko.2"));
    }
  } finally {
    Deno.removeSync(root, { recursive: true });
    Deno.removeSync(out, { recursive: true });
  }
});

// --- Updates that download only changed files ------------------------------

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function entry(path: string, sha256 = SHA_A, size = 10): IndexFile {
  return { path, size, sha256, compressed: 5 };
}

function index(files: IndexFile[], version = "0.1.0-gecko.2"): ReleaseIndex {
  return { product: "hune", version, target: "windows", files };
}

function installed(
  files: [string, number, string?][],
): Map<string, InstalledFile> {
  return new Map(
    files.map(([path, size, sha256]) => [
      path.toLowerCase(),
      { path, size, sha256 },
    ]),
  );
}

Deno.test("the per-file list is found in the manifest", () => {
  const list = {
    name: "Hune-0.1.0-gecko.2-windows-x86_64-files.json.gz",
    size: 10,
    sha256: SHA_A,
  };
  assertEquals(pickIndex({ ...BODY, files: [BODY.files[0], list] }), list);
  assertEquals(pickIndex(BODY), null);
  // A manifest that lists it is still shaped as release.ts writes it.
  parseManifest(
    JSON.stringify({ ...BODY, files: [BODY.files[0], list], signature: "x" }),
  );
});

Deno.test("paths: relative, inside the folder, nothing cmd.exe reads", () => {
  for (
    const ok of [
      "hune.exe",
      "browser/omni.ja",
      "browser/chrome/x/cc-logo-amex@2x.png",
      "a/1994562-MSTP+MSTG_on_window_shim_test-page.json",
      "a/b.c/d",
    ]
  ) assert(safeRelativePath(ok), ok);
  for (
    const bad of [
      "",
      "..",
      "../hune.exe",
      "a/../../hune.exe",
      "./hune.exe",
      "/hune.exe",
      "C:/Windows/x.dll",
      "C:hune.exe",
      "a\\b",
      "a//b",
      "a/",
      "a b",
      "a%b",
      "a^b",
      "a&b",
      'a"b',
      "a!b",
      "name.",
      ".hidden",
      "con",
      "nul.txt",
      "a/COM1.dll",
      "lpt9",
      "x".repeat(201),
      "\u00e9t\u00e9",
    ]
  ) assertEquals(safeRelativePath(bad), false, bad);
});

Deno.test("a per-file list is checked before it is used", () => {
  const good = index([entry("hune.exe"), entry("browser/omni.ja", SHA_B, 0)]);
  assertEquals(
    parseIndex(JSON.stringify(good), "0.1.0-gecko.2").files.length,
    2,
  );
  const bad: [unknown, string][] = [
    [{ ...good, product: "floorp" }, "product"],
    [{ ...good, target: "linux" }, "target"],
    [{ ...good, files: [] }, "empty"],
    [index([entry("browser/omni.ja")]), "no hune.exe"],
    [index([entry("hune.exe"), entry("../evil.dll")]), "parent path"],
    [index([entry("hune.exe"), entry("C:/evil.dll")]), "absolute path"],
    [index([entry("hune.exe"), entry("HUNE.EXE")]), "twice"],
    [index([entry("hune.exe"), entry("a"), entry("a/b")]), "file and folder"],
    [index([entry("hune.exe", "abc")]), "sha256"],
    [index([entry("hune.exe", SHA_A, -1)]), "size"],
    [index([{ ...entry("hune.exe"), compressed: 0 }]), "compressed"],
  ];
  for (const [json, why] of bad) {
    assertThrows(
      () => parseIndex(JSON.stringify(json), "0.1.0-gecko.2"),
      Error,
      undefined,
      why,
    );
  }
  // Another version's list (an older one replayed) is refused.
  assertThrows(() => parseIndex(JSON.stringify(good), "0.1.0-gecko.3"));
  assertThrows(() => parseIndex("x".repeat(33 * 1024 * 1024), "1.0.0"));
});

Deno.test("plan: only what differs is downloaded, extra files removed", () => {
  const list = index([
    entry("hune.exe", SHA_A, 10),
    entry("browser/omni.ja", SHA_A, 10),
    entry("new/file.txt", SHA_A, 10),
    entry("same-size.txt", SHA_B, 10),
  ]);
  const plan = planUpdate(
    list,
    installed([
      ["hune.exe", 10, SHA_A], // same
      ["browser/omni.ja", 11], // size differs: not hashed
      ["same-size.txt", 10, SHA_A], // same size, other content
      ["gone.dll", 4],
      ["unins000.exe", 4], // the installer's, kept
      ["unins000.dat", 4],
    ]),
    1000,
  );
  assertEquals(plan.mode, "files");
  assertEquals(plan.put.map((f) => f.path), [
    "browser/omni.ja",
    "new/file.txt",
    "same-size.txt",
  ]);
  assertEquals(plan.remove, ["gone.dll"]);
  assertEquals(plan.bytes, 15);
  assertEquals(
    changesText(plan),
    [
      "del - - gone.dll",
      `put ${SHA_A} 10 browser\\omni.ja`,
      `put ${SHA_A} 10 new\\file.txt`,
      `put ${SHA_B} 10 same-size.txt`,
      "",
    ].join("\r\n"),
  );
  // The script's input never holds a path the list would refuse, even
  // from a plan made some other way.
  for (
    const bad of [
      { ...plan, remove: ["..\\..\\Windows\\x.dll"] },
      { ...plan, remove: ["C:/x"] },
      { ...plan, put: [entry("../evil.dll")] },
      { ...plan, put: [entry("a b")] },
      { ...plan, put: [entry("ok.txt", "abc")] },
    ]
  ) assertThrows(() => changesText(bad));
  // Case differs on disk: same file.
  const same = planUpdate(
    index([entry("hune.exe")]),
    installed([["Hune.EXE", 10, SHA_A]]),
    1000,
  );
  assertEquals([same.put.length, same.remove.length], [0, 0]);
});

Deno.test("plan: the full zip when too much changed", () => {
  const many = index([
    entry("hune.exe"),
    ...Array.from({ length: MAX_CHANGED_FILES }, (_, i) => entry(`f/${i}`)),
  ]);
  assertEquals(planUpdate(many, new Map(), 1e9).mode, "zip");
  // Changed files weigh more than half the zip.
  assertEquals(
    planUpdate(index([entry("hune.exe")]), new Map(), 9).mode,
    "zip",
  );
  assertEquals(
    planUpdate(index([entry("hune.exe")]), new Map(), 10).mode,
    "files",
  );
  // A file on disk with a name the script cannot take: the zip swaps all.
  assertEquals(
    planUpdate(
      index([entry("hune.exe")]),
      installed([["hune.exe", 10, SHA_A], ["my notes.txt", 3]]),
      1000,
    ).mode,
    "zip",
  );
  // A symbolic link or junction anywhere in the folder: never followed,
  // the zip replaces the whole folder.
  const linked = installed([["hune.exe", 10, SHA_A], ["browser", 0]]);
  linked.get("browser")!.link = true;
  assertEquals(
    planUpdate(index([entry("hune.exe")]), linked, 1000).mode,
    "zip",
  );
  // A folder on disk where the release has a file, and the reverse.
  assertEquals(
    planUpdate(
      index([entry("hune.exe"), entry("a")]),
      installed([["a/b", 3]]),
      1000,
    ).mode,
    "zip",
  );
  assertEquals(
    planUpdate(
      index([entry("hune.exe"), entry("a/b")]),
      installed([["a", 3]]),
      1000,
    ).mode,
    "zip",
  );
});

Deno.test("update addresses: base URL, else the GitHub manifest", () => {
  const gh =
    "https://github.com/hune-browser/hune/releases/latest/download/hune-release.json";
  assertEquals(updateUrls("", gh), { manifest: gh, files: "" });
  assertEquals(updateUrls("https://hunebrowser.app/updates", gh), {
    manifest: "https://hunebrowser.app/updates/hune-release.json",
    files: "https://hunebrowser.app/updates/files/",
  });
  assertEquals(
    updateUrls("http://127.0.0.1:8123/u/", gh)?.files,
    "http://127.0.0.1:8123/u/files/",
  );
  assertEquals(updateUrls("http://hunebrowser.app/updates/", gh), null);
  assertEquals(updateUrls("file:///C:/updates/", gh), null);
  assertEquals(updateUrls("", "http://example.com/x.json"), null);
});

Deno.test("release.ts files: every file compressed alone, list checked", async () => {
  const root = Deno.makeTempDirSync({ prefix: "hune files " });
  try {
    const app = `${root}/Hune`;
    Deno.mkdirSync(`${app}/browser/fonts`, { recursive: true });
    Deno.writeTextFileSync(`${app}/hune.exe`, "exe");
    Deno.writeTextFileSync(`${app}/browser/a.css`, "same");
    Deno.writeTextFileSync(`${app}/browser/fonts/b.css`, "same");
    Deno.writeTextFileSync(`${app}/empty.txt`, "");
    const out = `${root}/out`;
    const { index: file, list } = await writeFileSet("0.1.0-gecko.2", app, out);
    assert(file.endsWith("Hune-0.1.0-gecko.2-windows-x86_64-files.json.gz"));
    assertEquals(list.files.map((f) => f.path), [
      "browser/a.css",
      "browser/fonts/b.css",
      "empty.txt",
      "hune.exe",
    ]);
    // Same content, one object.
    assertEquals([...Deno.readDirSync(`${out}/files`)].length, 3);
    const unzip = async (data: Uint8Array) =>
      new Uint8Array(
        await new Response(
          new Blob([new Uint8Array(data)]).stream().pipeThrough(
            new DecompressionStream("gzip"),
          ),
        ).arrayBuffer(),
      );
    for (const f of list.files) {
      const gz = Deno.readFileSync(`${out}/files/${f.sha256}.gz`);
      assertEquals(gz.length, f.compressed);
      const data = await unzip(gz);
      assertEquals(data.length, f.size);
      assertEquals(
        hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data))),
        f.sha256,
      );
    }
    const text = new TextDecoder().decode(await unzip(Deno.readFileSync(file)));
    assertEquals(parseIndex(text, "0.1.0-gecko.2"), list);
    // What a per-file update cannot reproduce stops the release.
    Deno.mkdirSync(`${app}/empty-folder`);
    await assertRejects(() => writeFileSet("0.1.0-gecko.2", app, out));
    Deno.removeSync(`${app}/empty-folder`);
    Deno.writeTextFileSync(`${app}/a b.txt`, "x");
    await assertRejects(() => writeFileSet("0.1.0-gecko.2", app, out));
  } finally {
    Deno.removeSync(root, { recursive: true });
  }
});

// The real script in "files" mode, on a throwaway install folder (Windows).
async function filesFixture(putOrder?: string[]) {
  const sys = `${Deno.env.get("SystemRoot") ?? "C:\\Windows"}\\System32`;
  const base = Deno.makeTempDirSync({ prefix: "hune update " });
  const app = `${base}\\Mes programmes é\\Hune`;
  Deno.mkdirSync(`${app}\\sub`, { recursive: true });
  Deno.copyFileSync(`${sys}\\systray.exe`, `${app}\\hune.exe`);
  Deno.writeTextFileSync(`${app}\\version.txt`, "old");
  Deno.writeTextFileSync(`${app}\\gone.txt`, "bye");
  Deno.writeTextFileSync(`${app}\\sub\\old.txt`, "x");
  Deno.copyFileSync(`${sys}\\systray.exe`, `${app}\\unins000.exe`);
  Deno.writeTextFileSync(`${app}\\unins000.dat`, "uninstall log");
  // Empty folders the update has nothing to do with: never removed.
  Deno.mkdirSync(`${app}\\keep-empty`);
  Deno.mkdirSync(`${app}\\added\\keep-too`, { recursive: true });
  const before = snapshot(app);
  // The release: version.txt changed, two files added, two removed.
  const files: Record<string, string> = {
    "added/deep/new.txt": "hello",
    "empty.txt": "",
    "version.txt": "new",
  };
  const stage = `${base}\\profile\\hune-update\\files`;
  Deno.mkdirSync(stage, { recursive: true });
  const put: IndexFile[] = [];
  for (const path of putOrder ?? Object.keys(files)) {
    const data = new Uint8Array(new TextEncoder().encode(files[path]));
    const sha256 = hex(
      new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
    );
    Deno.writeFileSync(`${stage}\\${sha256}`, data);
    put.push({ path, size: data.length, sha256, compressed: 1 });
  }
  const list = changesText({
    mode: "files",
    reason: "",
    put,
    remove: ["gone.txt", "sub/old.txt"],
    bytes: 0,
  });
  Deno.writeTextFileSync(`${stage}\\changes.txt`, list);
  const listSha = hex(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new Uint8Array(new TextEncoder().encode(list)),
      ),
    ),
  );
  const script = `${base}\\hune-update.cmd`;
  Deno.writeTextFileSync(script, INSTALL_SCRIPT);
  const log = `${base}\\install.log`;
  const run = async (sha = listSha) => {
    const line = [
      `"${script}"`,
      "999999",
      `"${app}"`,
      `"${stage}"`,
      sha,
      `"${base}\\profile"`,
      `"${log}"`,
      "0.1.0-gecko.2",
      "files",
    ].join(" ");
    const out = await new Deno.Command(`${sys}\\cmd.exe`, {
      args: ["/d", "/c", `"${line}"`],
      windowsRawArguments: true,
      stdout: "piped",
      stderr: "piped",
    }).output();
    return {
      code: out.code,
      log: Deno.readTextFileSync(log).trim().split(/\r?\n/),
    };
  };
  return { base, app, stage, put, before, run };
}

/** Every file under `dir`: relative path → content. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (sub: string) => {
    for (const e of Deno.readDirSync(`${dir}${sub}`)) {
      const rel = `${sub}\\${e.name}`;
      if (e.isDirectory) walk(rel);
      else {
        out[rel.slice(1)] = e.name.endsWith(".exe")
          ? "(exe)"
          : Deno.readTextFileSync(`${dir}${rel}`);
      }
    }
  };
  walk("");
  return out;
}

/** Holds `file` open without sharing until the returned function is called. */
async function holdOpen(file: string): Promise<() => Promise<void>> {
  const holder = new Deno.Command("powershell", {
    args: [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$f = [IO.File]::Open($env:HUNE_LOCK, 'Open', 'Read', 'None'); " +
      "[Console]::Out.WriteLine('open'); [Console]::In.ReadLine() | Out-Null; $f.Close()",
    ],
    env: { HUNE_LOCK: file },
    stdin: "piped",
    stdout: "piped",
  }).spawn();
  const reader = holder.stdout.getReader();
  const first = await reader.read();
  assertEquals(new TextDecoder().decode(first.value).trim(), "open");
  return async () => {
    const writer = holder.stdin.getWriter();
    await writer.write(new TextEncoder().encode("\n"));
    await writer.close();
    reader.releaseLock();
    await holder.stdout.cancel();
    await holder.status;
  };
}

Deno.test({
  name: "install script, files: changes only the listed files",
  ignore: !WINDOWS,
  async fn() {
    const f = await filesFixture();
    try {
      const r = await f.run();
      assertEquals(r.log, ["start", "installed"]);
      assertEquals(r.code, 0);
      assertEquals(snapshot(f.app), {
        "added\\deep\\new.txt": "hello",
        "empty.txt": "",
        "hune.exe": "(exe)",
        "unins000.dat": "uninstall log",
        "unins000.exe": "(exe)",
        "version.txt": "new",
      });
      // The folder the removed file left is gone too; nothing downloaded
      // or set aside is left.
      assertEquals(exists(`${f.app}\\sub`), false);
      assert(exists(`${f.app}\\keep-empty`));
      assert(exists(`${f.app}\\added\\keep-too`));
      assertEquals(exists(`${f.app}.old`), false);
      assertEquals(exists(f.stage), false);
    } finally {
      Deno.removeSync(f.base, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "install script, files: a list or file that does not match changes nothing",
  ignore: !WINDOWS,
  async fn() {
    for (const tamper of ["list", "file"]) {
      const f = await filesFixture();
      try {
        let sha;
        if (tamper === "list") sha = "0".repeat(64);
        else Deno.writeTextFileSync(`${f.stage}\\${f.put[0].sha256}`, "hell");
        const r = await f.run(sha);
        assertEquals(r.log, [
          "start",
          "failed: the update files do not match the signed manifest, nothing changed",
        ], tamper);
        assertEquals(r.code, 1);
        assertEquals(snapshot(f.app), f.before);
        assertEquals(exists(f.stage), false);
        assertEquals(exists(`${f.app}.old`), false);
      } finally {
        Deno.removeSync(f.base, { recursive: true });
      }
    }
  },
});

Deno.test({
  name: "install script, files: a file that cannot be replaced rolls back",
  ignore: !WINDOWS,
  async fn() {
    // version.txt last: two removals and two additions are done, then its
    // move fails (held open, as by a program still running from it).
    const f = await filesFixture([
      "added/deep/new.txt",
      "empty.txt",
      "version.txt",
    ]);
    const release = await holdOpen(`${f.app}\\version.txt`);
    try {
      const r = await f.run();
      assertEquals(r.log, [
        "start",
        "failed: could not replace the install files, nothing changed",
      ]);
      assertEquals(r.code, 1);
    } finally {
      await release();
    }
    try {
      assertEquals(snapshot(f.app), f.before);
      // The folder the added file needed is gone again; the empty folders
      // that were there before stay.
      assertEquals(exists(`${f.app}\\added\\deep`), false);
      assert(exists(`${f.app}\\added\\keep-too`));
      assert(exists(`${f.app}\\keep-empty`));
      assertEquals(exists(`${f.app}.old`), false);
      assertEquals(exists(f.stage), false);
    } finally {
      Deno.removeSync(f.base, { recursive: true });
    }
  },
});
