// SPDX-License-Identifier: MPL-2.0
//
// Two Gecko builds compared in one session, runs alternated so both see
// the same machine load (docs/light.md, "Floorp modules at start and in
// every page"). Headless, throwaway profiles.
//   - next start: one warm profile per build, `sessionRestored` minus
//     process creation, the order swapped every round;
//   - memory: 10 tabs of a local page that never changes (two sites, three
//     iframes each), private bytes of the profile's processes 15 s after
//     they loaded, on the second start of a new profile.
//
//   deno run -A hune/compare.ts <exeA> <exeB> [--starts 12] [--mem-runs 4]
// Run it at low priority so the PC stays usable:
//   cmd /c start /belownormal /b /wait deno run -A hune/compare.ts ...

import { MarionetteClient } from "../tools/src/browser_connector.ts";
import { endGuard, launchHune, startGuard } from "./qa-sandbox.ts";

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 && Deno.args[i + 1] ? Deno.args[i + 1] : fallback;
}

const exes = Deno.args.filter((a) => !a.startsWith("--")).slice(0, 2);
if (exes.length !== 2) throw new Error("two browser executables are needed");
const starts = Number(arg("--starts", "12"));
const memRuns = Number(arg("--mem-runs", "4"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const text = "<p>" + "Wind over the dunes. ".repeat(200) + "</p>";
const server = Deno.serve(
  { hostname: "127.0.0.1", port: 0, onListen() {} },
  (req) =>
    new Response(
      new URL(req.url).pathname.startsWith("/f")
        ? `<!doctype html><input>${text}`
        : `<!doctype html><title>t</title><input>${text}` +
          '<iframe src="/f1"></iframe><iframe src="/f2"></iframe>' +
          '<iframe src="/f3"></iframe>',
      { headers: { "content-type": "text/html" } },
    ),
);
const urls = Array.from(
  { length: 10 },
  (_, i) =>
    `http://${i % 2 ? "localhost" : "127.0.0.1"}:${server.addr.port}/p${i}`,
);

const guard = await startGuard();

interface Browser {
  child: Deno.ChildProcess;
  m: MarionetteClient;
}

async function start(
  exe: string,
  profile: string,
  port: number,
): Promise<Browser & { ms: number }> {
  Deno.writeTextFileSync(
    `${profile}/user.js`,
    `user_pref("marionette.port", ${port});\n`,
  );
  const { child } = launchHune(exe, {
    args: ["--headless", "--marionette", "--no-remote", "-profile", profile],
    env: {
      MOZ_CRASHREPORTER_DISABLE: "1",
      MOZ_HEADLESS: "1",
      MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1",
    },
  });
  let m: MarionetteClient | null = null;
  for (let i = 0; i < 300 && !m; i++) {
    try {
      (await Deno.connect({ hostname: "127.0.0.1", port })).close();
      m = await MarionetteClient.connect(port);
    } catch {
      await sleep(200);
    }
  }
  if (!m) throw new Error(`Marionette did not open port ${port}`);
  await m.setContext("chrome");
  for (let i = 0; i < 150; i++) {
    const ms = await m.executeScript(
      "const s = Services.startup.getStartupInfo();" +
        "return s.sessionRestored && s.process ? " +
        "s.sessionRestored - s.process : 0;",
    );
    if (ms > 0) return { child, m, ms };
    await sleep(200);
  }
  throw new Error("sessionRestored never came");
}

async function quit(b: Browser): Promise<void> {
  try {
    await b.m.send("Marionette:Quit", { flags: ["eForceQuit"] });
  } catch {
    // The connection closes as the browser quits.
  }
  await b.child.status;
  await sleep(2000);
}

async function memoryMB(profile: string): Promise<number> {
  const ps = `
$all = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CommandLine,PrivatePageCount
$ids = @($all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${profile}') } | ForEach-Object { $_.ProcessId })
do { $before = $ids.Count; $ids = @($ids + @($all | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId })) | Sort-Object -Unique } while ($ids.Count -gt $before)
($all | Where-Object { $ids -contains $_.ProcessId } | Measure-Object PrivatePageCount -Sum).Sum`;
  const o = await new Deno.Command("powershell", {
    args: ["-NoProfile", "-Command", ps],
    stdout: "piped",
  }).output();
  return Math.round(Number(new TextDecoder().decode(o.stdout).trim()) / 1e6);
}

const order = (round: number) => (round % 2 ? [1, 0] : [0, 1]);
const result = exes.map((exe) => ({
  exe,
  nextStartMs: [] as number[],
  memory10LocalTabsMB: [] as number[],
}));

const warm = exes.map(() => Deno.makeTempDirSync({ prefix: "hune-compare-" }));
for (const i of [0, 1]) {
  const b = await start(exes[i], warm[i], 2960 + i);
  await sleep(12000); // first-run work settles
  await quit(b);
  await quit(await start(exes[i], warm[i], 2960 + i)); // caches written
}
for (let r = 0; r < starts; r++) {
  for (const i of order(r)) {
    const b = await start(exes[i], warm[i], 2960 + i);
    result[i].nextStartMs.push(b.ms);
    await quit(b);
  }
}
for (const p of warm) Deno.removeSync(p, { recursive: true });

for (let r = 0; r < memRuns; r++) {
  for (const i of order(r)) {
    const profile = Deno.makeTempDirSync({ prefix: "hune-compare-" });
    let b = await start(exes[i], profile, 2960 + i);
    await sleep(12000);
    await quit(b);
    b = await start(exes[i], profile, 2960 + i);
    await sleep(3000);
    await b.m.executeScript(
      "for (const u of arguments[0]) gBrowser.addTrustedTab(u);" +
        "gBrowser.selectedTab = gBrowser.tabs[gBrowser.tabs.length - 1];",
      [urls],
    );
    for (let k = 0; k < 60; k++) {
      const busy = await b.m.executeScript(
        "return gBrowser.tabs.filter(t => t.hasAttribute('busy')).length;",
      );
      if (!busy) break;
      await sleep(500);
    }
    await sleep(15000);
    result[i].memory10LocalTabsMB.push(await memoryMB(profile));
    await quit(b);
    try {
      Deno.removeSync(profile, { recursive: true });
    } catch {
      // A file still held by a closing process: left in the temp folder.
    }
  }
}
await server.shutdown();

console.log(JSON.stringify(
  result.map((r) => ({
    ...r,
    nextStartMedianMs: median(r.nextStartMs),
    memoryMedianMB: median(r.memory10LocalTabsMB),
  })),
  null,
  2,
));
if (await endGuard(guard)) Deno.exitCode = 1;
