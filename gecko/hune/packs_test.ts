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
import { gzip } from "./release.ts";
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
  const body = await gzip(served ?? data);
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
    assertEquals(f.urls, [`${BASE}${f.file.sha256}.gz`]);
    assertEquals(
      Deno.readFileSync(path.join(f.root, "dxcompiler.dll")),
      f.data,
    );
    assertEquals(exists(path.join(f.root, `dxcompiler.dll${PART}`)), false);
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
    assertEquals(r.failed[0].reason, "unpacks larger than the build says");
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

Deno.test("pack addresses: the file's SHA-256 under the base", () => {
  const file: PackFile = {
    pack: "ai",
    path: "onnxruntime.dll",
    size: 3,
    sha256: "c".repeat(64),
  };
  assertEquals(packUrl(BASE, file), `${BASE}${"c".repeat(64)}.gz`);
  assertEquals(
    packUrl("https://dl.hunebrowser.app/packs", file),
    `${BASE}${"c".repeat(64)}.gz`,
  );
  // http on this computer only, for the end-to-end test (hune/qa.ts).
  assertEquals(
    packUrl("http://127.0.0.1:8123/", file),
    `http://127.0.0.1:8123/${"c".repeat(64)}.gz`,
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

Deno.test("package --packs: files out, gzip named by SHA-256, list in the build", async () => {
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
      const gz = Deno.readFileSync(path.join(out, `${f.sha256}.gz`));
      const back = new Uint8Array(
        await new Response(
          new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer(),
      );
      assertEquals(back, data);
    }
    assertEquals(
      [...Deno.readDirSync(out)].map((e) => e.name).sort(),
      files.map((f) => `${f.sha256}.gz`).sort(),
    );
    assertEquals(
      parsePackList(Deno.readTextFileSync(path.join(bin, "hune-packs.txt"))),
      files,
    );
    assertEquals(
      Deno.readTextFileSync(path.join(bin, "hune", "modules", "HuneBuild.mjs")),
      buildModule("0.1.0-gecko.1", "NONE-YET", files),
    );
    // Same files, same SHA-256 and same bytes: a build that does not change
    // the runtime uploads nothing new.
    const gzBefore = Deno.readFileSync(path.join(out, `${files[0].sha256}.gz`));
    for (const [name, text] of Object.entries(content)) {
      Deno.writeTextFileSync(path.join(bin, name), text);
    }
    await takeOutPacks(bin, out, "0.1.0-gecko.1", "NONE-YET");
    assertEquals(
      Deno.readFileSync(path.join(out, `${files[0].sha256}.gz`)),
      gzBefore,
    );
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
