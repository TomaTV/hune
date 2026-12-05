// SPDX-License-Identifier: MPL-2.0
//
// Optional packs, packaging side (docs/light.md "Optional packs"): with
// `package.ts --packs`, the files below leave the Windows package. Each one
// is written gzip-compressed to <out>/<sha256>.gz (the SHA-256 of the
// uncompressed file), the folder to copy into the bucket behind
// hune.packs.baseUrl. Their size and SHA-256 go into the build itself:
// HuneBuild.mjs (PACKS, read by HunePacks.sys.mjs) and hune-packs.txt next
// to hune.exe (read by the install script and the installer). The browser
// downloads them at its first start (hune/chrome/modules/HunePacks.sys.mjs).
//
// DevTools stay in the package: without them the first window never
// finishes starting (docs/light.md, "Optional packs, step 0").

import * as path from "@std/path";
import { existsSync } from "@std/fs";
import { encodeHex } from "@std/encoding/hex";
import { buildModule } from "./apply.ts";
import { gzip } from "./release.ts";
import {
  PACK_LIST,
  type PackFile,
  packListText,
} from "./chrome/modules/HunePacksCore.mjs";

/** The files of each pack, at the top of the Windows install folder. */
export const PACK_FILES: Record<string, string[]> = {
  // WebGPU's shader compiler, loaded by the GPU process when a page asks
  // for WebGPU; without it pages see no adapter until the next start.
  webgpu: ["dxcompiler.dll"],
  // Local AI (ONNX runtime, llama.cpp), loaded on demand by the inference
  // process; off in Hune today (browser.ml.enable = false).
  ai: ["onnxruntime.dll", "mozinference.dll"],
};

/**
 * Takes every pack file out of `binDir` into `out` (emptied first), and
 * writes the list into the build. Throws when a file is missing: a light
 * package must never lose a pack silently.
 */
export async function takeOutPacks(
  binDir: string,
  out: string,
  version: string,
  publicKey: string,
): Promise<PackFile[]> {
  if (existsSync(out)) Deno.removeSync(out, { recursive: true });
  Deno.mkdirSync(out, { recursive: true });
  const files: PackFile[] = [];
  for (const [pack, names] of Object.entries(PACK_FILES)) {
    for (const name of names) {
      const file = path.join(binDir, name);
      if (!existsSync(file)) throw new Error(`pack file missing: ${name}`);
      const data = Deno.readFileSync(file);
      const sha256 = encodeHex(
        new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
      );
      Deno.writeFileSync(path.join(out, `${sha256}.gz`), await gzip(data));
      Deno.removeSync(file);
      files.push({ pack, path: name, size: data.length, sha256 });
    }
  }
  Deno.writeTextFileSync(path.join(binDir, PACK_LIST), packListText(files));
  Deno.writeTextFileSync(
    path.join(binDir, "hune", "modules", "HuneBuild.mjs"),
    buildModule(version, publicKey, files),
  );
  return files;
}
