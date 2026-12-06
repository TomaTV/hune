// SPDX-License-Identifier: MPL-2.0
//
// Privacy check (G2): start a packaged Hune on an empty profile, leave it
// idle for N seconds, and list every host it tried to reach, from Gecko's
// own network log (MOZ_LOG nsHttp + nsHostResolver). Compare the result
// with gecko/docs/connections.md.
//
//   deno run -A hune/netlog.ts [--target linux] [--seconds 120] [--headless]
//
// On Linux without --headless it needs an X display (DISPLAY, e.g. Xvfb).
// Writes _dist/hune-netlog/{moz.log*,hosts.json}.

import * as path from "@std/path";
import { isolatedEnv } from "./qa-sandbox.ts";
import { existsSync } from "@std/fs";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const OUT = path.join(ROOT, "_dist", "hune-netlog");

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : fallback;
}

const target = arg(
  "--target",
  Deno.build.os === "windows" ? "windows" : "linux",
);
const seconds = Number(arg("--seconds", "120"));
const binDir = path.join(ROOT, "_dist", "hune-package", target, "Hune");
const exe = path.join(binDir, target === "windows" ? "hune.exe" : "hune-bin");

if (existsSync(OUT)) Deno.removeSync(OUT, { recursive: true });
Deno.mkdirSync(OUT, { recursive: true });
const profile = Deno.makeTempDirSync({ prefix: "hune-netlog-profile-" });
const home = Deno.makeTempDirSync({ prefix: "hune-netlog-home-" });
const logFile = path.join(OUT, "moz.log");

const args = ["--no-remote", "--profile", profile];
if (Deno.args.includes("--headless")) args.unshift("--headless");
const child = new Deno.Command(exe, {
  args,
  env: {
    ...isolatedEnv(),
    HOME: home,
    MOZ_LOG: "timestamp,nsHttp:3,nsHostResolver:3",
    MOZ_LOG_FILE: logFile,
    MOZ_CRASHREPORTER_DISABLE: "1",
  },
  stdout: "null",
  stderr: "null",
}).spawn();
console.log(`[netlog] ${exe} running for ${seconds} s (profile ${profile})`);
await new Promise((r) => setTimeout(r, seconds * 1000));
try {
  child.kill("SIGTERM");
} catch { /* gone */ }
await child.status;

const hosts = new Map<string, { count: number; first: string }>();
const add = (host: string, line: string) => {
  host = host.toLowerCase();
  if (!host || host === "localhost" || host.startsWith("127.")) return;
  const h = hosts.get(host);
  if (h) h.count++;
  else hosts.set(host, { count: 1, first: line.slice(0, 300) });
};
for (const f of Deno.readDirSync(OUT)) {
  if (!f.name.startsWith("moz.log")) continue;
  const text = Deno.readTextFileSync(path.join(OUT, f.name));
  for (const line of text.split("\n")) {
    // nsHttpChannel / nsHttpTransaction URIs
    for (const m of line.matchAll(/\b(?:https?|wss?):\/\/([a-z0-9.-]+)/gi)) {
      add(m[1], line);
    }
    // DNS resolutions
    const r = line.match(/Resolving host \[([a-z0-9.-]+)\]/i) ??
      line.match(/ResolveHost\(?\s*\[?host[= ]\[?([a-z0-9.-]+)/i);
    if (r) add(r[1], line);
  }
}
const result = [...hosts.entries()]
  .sort((a, b) => b[1].count - a[1].count)
  .map(([host, v]) => ({ host, count: v.count, example: v.first }));
Deno.writeTextFileSync(
  path.join(OUT, "hosts.json"),
  JSON.stringify(result, null, 2),
);
console.log(`[netlog] ${result.length} host(s) contacted or resolved:`);
for (const r of result) {
  console.log(`  ${r.count.toString().padStart(5)}  ${r.host}`);
}
