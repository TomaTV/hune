// SPDX-License-Identifier: MPL-2.0
//
// Unit tests of Hune's optional packs: the browser side
// (hune/chrome/modules/HunePacksCore.mjs, the very file Hune loads) and the
// packaging side (hune/packs.ts).
//
//   deno test -A hune/packs_test.ts

import { assert, assertEquals, assertThrows } from "@std/assert";
import * as path from "@std/path";
import {
  ensurePacks,
  type PackFile,
  type PackIO,
  packListText,
  packUrl,
  parsePackList,
  PART,
} from "./chrome/modules/HunePacksCore.mjs";
import { hex } from "./chrome/modules/HuneUpdateCore.mjs";
import { takeOutPacks } from "./packs.ts";
import { buildModule } from "./apply.ts";

async function sha256(data: Uint8Array): Promise<string> {
  return hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new Uint8Array(data)),
    ),
  );
}

/** PackIO over a real folder, as HunePacks.sys.mjs does with IOUtils. */
function folderIO(root: string): PackIO {
  const at = (p: string) => path.join(root, p);
  return {
    size(p) {
      try {
        const st = Deno.statSync(at(p));
        return Promise.resolve(st.isFile ? st.size : -1);
      } catch {
        return Promise.resolve(null);
      }
    },
    sha256: async (p) => await sha256(Deno.readFileSync(at(p))),
    hasher() {
      const parts: Uint8Array[] = [];
      return {
        update: (b) => void parts.push(b.slice()),
        finish: async () => {
          const all = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
          let o = 0;
          for (const b of parts) {
            all.set(b, o);
            o += b.length;
          }
          return await sha256(all);
        },
      };
    },
    write: (p, b) => Deno.writeFile(at(p), b),
    append: (p, b) => Deno.writeFile(at(p), b, { append: true }),
    move: (a, b) => Deno.rename(at(a), at(b)),
    remove: async (p) => {
      try {
        await Deno.remove(at(p));
      } catch (e) {
        if (!(e instanceof Deno.errors.NotFound)) throw e;
      }
    },
    parts: () =>
      Promise.resolve(
        [...Deno.readDirSync(root)]
          .filter((e) => e.isFile && e.name.endsWith(PART))
          .map((e) => ({
            name: e.name,
            age: Date.now() -
              (Deno.statSync(at(e.name)).mtime?.getTime() ?? 0),
          })),
      ),
  };
}

const BASE = "https://dl.hunebrowser.app/packs/";

/** A pack of one file, and a fake server that serves `served` for it. */
async function fixture(served?: Uint8Array) {
  const root = Deno.makeTempDirSync({ prefix: "hune-packs-" });
  const data = new TextEncoder().encode("dxcompiler bytes ".repeat(1000));
  const file: PackFile = {
    pack: "webgpu",
    path: "dxcompiler.dll",
    size: data.length,
    sha256: await sha256(data),
  };
  const body = served ?? data;
  const urls: string[] = [];
  const fetch = (url: string) => {
    urls.push(url);
    return Promise.resolve(new Response(new Uint8Array(body)));
  };
  return { root, data, file, urls, fetch, io: folderIO(root) };
}

function exists(p: string): boolean {
  try {
    Deno.statSync(p);
    return true;
  } catch {
    return false;
  }
}

Deno.test("CA-02 : a pack whose SHA-256 is the build's is installed", async () => {
  const f = await fixture();
  try {
    const r = await ensurePacks({
      files: [f.file],
      base: BASE,
      io: f.io,
      fetch: f.fetch,
    });
    assertEquals(r.installed, ["dxcompiler.dll"]);
    assertEquals(r.failed, []);
    assertEquals(f.urls, [`${BASE}${f.file.sha256}.dll`]);
    assertEquals(
      Deno.readFileSync(path.join(f.root, "dxcompiler.dll")),
      f.data,
    );
    assertEquals(
      [...Deno.readDirSync(f.root)].map((e) => e.name),
      ["dxcompiler.dll"],
    );
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("CA-02 : a pack with another SHA-256 is refused, nothing written", async () => {
  // Same size, one byte differs: only the SHA-256 tells them apart.
  const other = new TextEncoder().encode("dxcompiler bytes ".repeat(1000));
  other[0] = 0x44;
  const f = await fixture(other);
  try {
    const r = await ensurePacks({
      files: [f.file],
      base: BASE,
      io: f.io,
      fetch: f.fetch,
    });
    assertEquals(r.installed, []);
    assertEquals(r.failed, [{
      path: "dxcompiler.dll",
      reason: "SHA-256 differs from the build",
    }]);
    assertEquals([...Deno.readDirSync(f.root)], []);
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("CA-02 : a larger download is cut off, nothing written", async () => {
  const f = await fixture(
    new TextEncoder().encode("dxcompiler bytes ".repeat(2000)),
  );
  try {
    const r = await ensurePacks({
      files: [f.file],
      base: BASE,
      io: f.io,
      fetch: f.fetch,
    });
    assertEquals(r.failed[0].reason, "larger than the build says");
    assertEquals([...Deno.readDirSync(f.root)], []);
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("CA-02 : a network failure installs nothing, the next start tries again", async () => {
  const f = await fixture();
  try {
    let calls = 0;
    const down = () => {
      calls++;
      return Promise.reject(new TypeError("NetworkError"));
    };
    const r = await ensurePacks({
      files: [f.file],
      base: BASE,
      io: f.io,
      fetch: down,
    });
    assertEquals(calls, 1);
    assertEquals(r.installed, []);
    assertEquals(r.failed.length, 1);
    assertEquals([...Deno.readDirSync(f.root)], []);
    const notFound = () => Promise.resolve(new Response("", { status: 404 }));
    const r404 = await ensurePacks({
      files: [f.file],
      base: BASE,
      io: f.io,
      fetch: notFound,
    });
    assertEquals(r404.failed, [{ path: "dxcompiler.dll", reason: "HTTP 404" }]);
    assertEquals([...Deno.readDirSync(f.root)], []);
    // Nothing remembered the failure: the next start downloads it.
    const again = await ensurePacks({
      files: [f.file],
      base: BASE,
      io: f.io,
      fetch: f.fetch,
    });
    assertEquals(again.installed, ["dxcompiler.dll"]);
    assertEquals(f.urls.length, 1);
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("CA-02 : packs already there make no request", async () => {
  const f = await fixture();
  try {
    Deno.writeFileSync(path.join(f.root, "dxcompiler.dll"), f.data);
    for (const checkHashes of [false, true]) {
      const r = await ensurePacks({
        files: [f.file],
        base: BASE,
        io: f.io,
        fetch: f.fetch,
        checkHashes,
      });
      assertEquals(r.present, ["dxcompiler.dll"]);
      assertEquals(r.requests, 0);
    }
    assertEquals(f.urls, []);
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("CA-02 : a file of another build is replaced when hashes are checked", async () => {
  const f = await fixture();
  try {
    const old = f.data.slice();
    old[1] = 0x45;
    Deno.writeFileSync(path.join(f.root, "dxcompiler.dll"), old);
    const r = await ensurePacks({
      files: [f.file],
      base: BASE,
      io: f.io,
      fetch: f.fetch,
      checkHashes: true,
    });
    assertEquals(r.installed, ["dxcompiler.dll"]);
    assertEquals(
      Deno.readFileSync(path.join(f.root, "dxcompiler.dll")),
      f.data,
    );
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("CA-02 : an address that is not https makes no request", async () => {
  const f = await fixture();
  try {
    for (
      const base of [
        "",
        "http://dl.hunebrowser.app/packs/",
        "ftp://dl.hunebrowser.app/packs/",
        "file:///C:/packs/",
        "not a url",
      ]
    ) {
      const r = await ensurePacks({
        files: [f.file],
        base,
        io: f.io,
        fetch: f.fetch,
      });
      assertEquals(r.skipped, "hune.packs.baseUrl is not an https address");
      assertEquals(r.requests, 0, base);
    }
    assertEquals(f.urls, []);
    assertEquals([...Deno.readDirSync(f.root)], []);
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("CA-02 : a folder that cannot be written makes no request", async () => {
  const f = await fixture();
  try {
    const io: PackIO = {
      ...f.io,
      write: () => Promise.reject(new Deno.errors.PermissionDenied("denied")),
    };
    const r = await ensurePacks({
      files: [f.file],
      base: BASE,
      io,
      fetch: f.fetch,
    });
    assertEquals(r.skipped, "the install folder cannot be written");
    assertEquals(f.urls, []);
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("two Hune on the same folder never write into each other's download", async () => {
  const f = await fixture();
  try {
    // Both start at once: each writes its own part, both install the same
    // checked bytes.
    const [a, b] = await Promise.all([
      ensurePacks({ files: [f.file], base: BASE, io: f.io, fetch: f.fetch }),
      ensurePacks({ files: [f.file], base: BASE, io: f.io, fetch: f.fetch }),
    ]);
    assertEquals([a.failed, b.failed], [[], []]);
    assertEquals(
      Deno.readFileSync(path.join(f.root, "dxcompiler.dll")),
      f.data,
    );
    assertEquals(
      [...Deno.readDirSync(f.root)].map((e) => e.name),
      ["dxcompiler.dll"],
    );
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("a download left by a closed Hune is removed after an hour", async () => {
  const f = await fixture();
  try {
    Deno.writeFileSync(path.join(f.root, "dxcompiler.dll"), f.data);
    const old = path.join(f.root, `dxcompiler.dll.0ld0ld00${PART}`);
    const fresh = path.join(f.root, `dxcompiler.dll.fre5h000${PART}`);
    Deno.writeTextFileSync(old, "half");
    Deno.writeTextFileSync(fresh, "half");
    const twoHoursAgo = new Date(Date.now() - 2 * 3600_000);
    Deno.utimeSync(old, twoHoursAgo, twoHoursAgo);
    const r = await ensurePacks({
      files: [f.file],
      base: BASE,
      io: f.io,
      fetch: f.fetch,
    });
    assertEquals(r.requests, 0);
    assertEquals(exists(old), false);
    // Maybe another Hune's download in progress: left alone.
    assert(exists(fresh));
  } finally {
    Deno.removeSync(f.root, { recursive: true });
  }
});

Deno.test("pack addresses: the file's SHA-256 under the base", () => {
  const file: PackFile = {
    pack: "ai",
    path: "onnxruntime.dll",
    size: 3,
    sha256: "c".repeat(64),
  };
  assertEquals(packUrl(BASE, file), `${BASE}${"c".repeat(64)}.dll`);
  assertEquals(
    packUrl("https://dl.hunebrowser.app/packs", file),
    `${BASE}${"c".repeat(64)}.dll`,
  );
  // http on this computer only, for the end-to-end test (hune/qa.ts).
  assertEquals(
    packUrl("http://127.0.0.1:8123/", file),
    `http://127.0.0.1:8123/${"c".repeat(64)}.dll`,
  );
  assertEquals(packUrl("http://example.org/", file), null);
});

Deno.test("pack list: written and read back, anything else refused", () => {
  const files: PackFile[] = [
    {
      pack: "webgpu",
      path: "dxcompiler.dll",
      size: 10,
      sha256: "a".repeat(64),
    },
    { pack: "ai", path: "onnxruntime.dll", size: 20, sha256: "b".repeat(64) },
  ];
  const text = packListText(files);
  assertEquals(
    text,
    `webgpu ${"a".repeat(64)} 10 dxcompiler.dll\r\nai ${
      "b".repeat(64)
    } 20 onnxruntime.dll\r\n`,
  );
  assertEquals(parsePackList(text), files);
  for (
    const bad of [
      `webgpu ${"a".repeat(64)} 10 sub/dxcompiler.dll`,
      `webgpu ${"a".repeat(64)} 10 ..\\x.dll`,
      `webgpu ${"a".repeat(64)} 10 x.dll extra`,
      `webgpu ${"a".repeat(64)} -1 x.dll`,
      `webgpu ${"A".repeat(64)} 10 x.dll`,
      `webgpu ${"a".repeat(64)} 10 x.dll.hune-part`,
      `Web ${"a".repeat(64)} 10 x.dll`,
      `webgpu ${"a".repeat(64)} 10 x.dll\r\nai ${"b".repeat(64)} 1 X.DLL`,
    ]
  ) {
    assertThrows(() => parsePackList(bad), Error, undefined, bad);
  }
});

Deno.test("package --packs: files out, named by SHA-256, list in the build", async () => {
  const bin = Deno.makeTempDirSync({ prefix: "hune-packs-bin-" });
  const out = Deno.makeTempDirSync({ prefix: "hune-packs-out-" });
  try {
    Deno.mkdirSync(path.join(bin, "hune", "modules"), { recursive: true });
    const content: Record<string, string> = {
      "dxcompiler.dll": "gpu ".repeat(500),
      "onnxruntime.dll": "onnx ".repeat(300),
      "mozinference.dll": "llama ".repeat(200),
      "xul.dll": "stays",
    };
    for (const [name, text] of Object.entries(content)) {
      Deno.writeTextFileSync(path.join(bin, name), text);
    }
    Deno.writeTextFileSync(path.join(out, "stale.gz"), "old");
    const files = await takeOutPacks(bin, out, "0.1.0-gecko.1", "NONE-YET");
    assertEquals(files.map((f) => [f.pack, f.path]), [
      ["webgpu", "dxcompiler.dll"],
      ["ai", "onnxruntime.dll"],
      ["ai", "mozinference.dll"],
    ]);
    assert(exists(path.join(bin, "xul.dll")));
    for (const f of files) {
      assertEquals(exists(path.join(bin, f.path)), false);
      const data = new TextEncoder().encode(content[f.path]);
      assertEquals(f.size, data.length);
      assertEquals(f.sha256, await sha256(data));
      // As it is (the installer cannot unpack gzip), named by its SHA-256.
      assertEquals(
        Deno.readFileSync(path.join(out, `${f.sha256}.dll`)),
        data,
      );
    }
    assertEquals(
      [...Deno.readDirSync(out)].map((e) => e.name).sort(),
      files.map((f) => `${f.sha256}.dll`).sort(),
    );
    assertEquals(
      parsePackList(Deno.readTextFileSync(path.join(bin, "hune-packs.txt"))),
      files,
    );
    assertEquals(
      Deno.readTextFileSync(path.join(bin, "hune", "modules", "HuneBuild.mjs")),
      buildModule("0.1.0-gecko.1", "NONE-YET", files),
    );
    // Same files, same names: a build that does not change the runtime
    // uploads nothing new.
    for (const [name, text] of Object.entries(content)) {
      Deno.writeTextFileSync(path.join(bin, name), text);
    }
    const again = await takeOutPacks(bin, out, "0.1.0-gecko.1", "NONE-YET");
    assertEquals(again, files);
  } finally {
    Deno.removeSync(bin, { recursive: true });
    Deno.removeSync(out, { recursive: true });
  }
});

Deno.test("package --packs: a missing pack file stops the build", async () => {
  const bin = Deno.makeTempDirSync({ prefix: "hune-packs-bin-" });
  const out = Deno.makeTempDirSync({ prefix: "hune-packs-out-" });
  try {
    Deno.mkdirSync(path.join(bin, "hune", "modules"), { recursive: true });
    Deno.writeTextFileSync(path.join(bin, "dxcompiler.dll"), "x");
    let error = "";
    try {
      await takeOutPacks(bin, out, "0.1.0-gecko.1", "NONE-YET");
    } catch (e) {
      error = String(e);
    }
    assert(error.includes("onnxruntime.dll"), error);
  } finally {
    Deno.removeSync(bin, { recursive: true });
    Deno.removeSync(out, { recursive: true });
  }
});

Deno.test("build module: no pack in a full package", () => {
  const text = buildModule("0.1.0-gecko.1", "NONE-YET");
  assert(text.includes("export const PACKS = [];"), text);
});
