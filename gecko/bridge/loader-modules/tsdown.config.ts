// SPDX-License-Identifier: MPL-2.0

import { defineConfig } from "tsdown";
import { genJarmnPlugin } from "#libs/vite-plugin-gen-jarmn/plugin.ts";

export default defineConfig({
  entry: ["link-modules/**/*.mts"],
  outDir: "_dist",
  format: "esm",
  target: "esnext",
  external: /^resource:\/\/|^chrome:\/\//,
  plugins: [genJarmnPlugin("resource", "noraneko", "resource")],
  // Hune: tools/src/builder.ts passes --env.MODE=production for release
  // builds, which compiles the dev-server code out (hune/devurls.ts).
  define: { "import.meta.env.MODE": JSON.stringify("development") },
});
