// Start time and memory of a Gecko browser on Windows (issues #5, #34),
// headless, on throwaway profiles. Works for Hune and any Firefox-based
// browser that has Marionette.
//
//   deno run -A hune/measure.ts --exe <hune.exe|firefox.exe> [--runs 5]
//                               [--mem-runs 3] [--out result.json]
//
// Start: Services.startup.getStartupInfo(), sessionRestored minus process
// creation, on the first start of a new profile and on the next starts of
// the same profile (the files are then in the system cache).
// Memory: private bytes of every process started for the profile, 20 s
// after 3 and 10 pages loaded, then again 10 s after every background tab
// was put to sleep (gBrowser.discardBrowser, what sleeping tabs do).
// Numbers are headless: no window is drawn, so no GPU process memory.
// Run it at low priority so the PC stays usable:
//   cmd /c start /belownormal /b /wait deno run -A hune/measure.ts ...

import * as path from "@std/path";
import { endGuard, launchHune, startGuard } from "./qa-sandbox.ts";
import { MarionetteClient } from "../tools/src/browser_connector.ts";

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 && Deno.args[i + 1] ? Deno.args[i + 1] : fallback;
}

if (!arg("--exe", "")) throw new Error("--exe <browser.exe> is required");
const exe = path.resolve(arg("--exe", ""));
const runs = Number(arg("--runs", "5"));
const memRuns = Number(arg("--mem-runs", "3"));
const out = arg("--out", "");
const port = 2900 + Math.floor(Math.random() * 90);

const PAGES = [
  "https://en.wikipedia.org/wiki/Desert",
  "https://www.youtube.com/",
  "https://github.com/explore",
  "https://www.lemonde.fr/",
  "https://www.bbc.com/news",
  "https://developer.mozilla.org/en-US/docs/Web/CSS",
  "https://news.ycombinator.com/",
  "https://stackoverflow.com/questions",
  "https://www.theverge.com/",
  "https://www.openstreetmap.org/",
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function newProfile(): string {
  const dir = Deno.makeTempDirSync({ prefix: "hune-measure-" });
  Deno.writeTextFileSync(
    path.join(dir, "user.js"),
    `user_pref("marionette.port", ${port});\n`,
  );
  return dir;
}

interface Browser {
  child: Deno.ChildProcess;
  m: MarionetteClient;
}

const guard = await startGuard();

async function start(profile: string): Promise<Browser> {
  const { child } = launchHune(exe, {
    args: ["--headless", "--marionette", "--no-remote", "-profile", profile],
    env: {
      MOZ_CRASHREPORTER_DISABLE: "1",
      MOZ_HEADLESS: "1",
      MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1",
    },
  });
  for (let i = 0; i < 300; i++) {
    try {
      (await Deno.connect({ hostname: "127.0.0.1", port })).close();
      const m = await MarionetteClient.connect(port);
      await m.setContext("chrome");
      return { child, m };
    } catch {
      await sleep(200);
    }
  }
  throw new Error(`Marionette did not open port ${port}`);
}

async function quit(b: Browser): Promise<void> {
  try {
    await b.m.send("Marionette:Quit", { flags: ["eForceQuit"] });
  } catch {
    // The connection closes as the browser quits.
  }
  const done = await Promise.race([b.child.status, sleep(30000)]);
  if (!done) throw new Error("browser did not quit in 30 s");
  await sleep(2000);
}

/** sessionRestored minus process creation, in ms. */
async function startupMs(m: MarionetteClient): Promise<number> {
  for (let i = 0; i < 150; i++) {
    const v = await m.executeScript(
      "const s = Services.startup.getStartupInfo();" +
        "return s.sessionRestored && s.process ? " +
        "s.sessionRestored - s.process : 0;",
    );
    if (v > 0) return v;
    await sleep(200);
  }
  throw new Error("sessionRestored never came");
}

/** Private bytes (MB) of every process started for this profile. */
async function memoryMB(profile: string): Promise<{ mb: number; n: number }> {
  const ps = `
$all = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CommandLine,PrivatePageCount
$ids = @($all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${profile}') } | ForEach-Object { $_.ProcessId })
do { $before = $ids.Count; $ids = @($ids + @($all | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId })) | Sort-Object -Unique } while ($ids.Count -gt $before)
$sum = ($all | Where-Object { $ids -contains $_.ProcessId } | Measure-Object PrivatePageCount -Sum).Sum
"$sum $($ids.Count)"`;
  const o = await new Deno.Command("powershell", {
    args: ["-NoProfile", "-Command", ps],
    stdout: "piped",
  }).output();
  const [sum, n] = new TextDecoder().decode(o.stdout).trim().split(" ");
  if (!Number(n)) throw new Error(`no process found for ${profile}`);
  return { mb: Math.round(Number(sum) / 1e6), n: Number(n) };
}

async function openPages(m: MarionetteClient, urls: string[]) {
  await m.executeScript(
    "for (const u of arguments[0]) gBrowser.addTrustedTab(u);" +
      "gBrowser.selectedTab = gBrowser.tabs[gBrowser.tabs.length - 1];",
    [urls],
  );
  for (let i = 0; i < 120; i++) {
    const busy = await m.executeScript(
      "return gBrowser.tabs.filter(t => t.hasAttribute('busy')).length;",
    );
    if (!busy) break;
    await sleep(500);
  }
  await sleep(20000);
}

async function sleepTabs(m: MarionetteClient): Promise<number> {
  const n = await m.executeScript(
    "let n = 0; for (const t of gBrowser.tabs) if (!t.selected && " +
      "t.linkedPanel) { gBrowser.discardBrowser(t, true); n++; } return n;",
  );
  await sleep(10000);
  return n;
}

const result: Record<string, unknown> = { exe, date: new Date().toISOString() };
const version = await new Deno.Command("powershell", {
  args: [
    "-NoProfile",
    "-Command",
    `(Get-Item '${exe}').VersionInfo.ProductVersion`,
  ],
  stdout: "piped",
}).output();
result.version = new TextDecoder().decode(version.stdout).trim();

// Start: first start of new profiles, then next starts of one profile.
const first: number[] = [];
const next: number[] = [];
let warmProfile = "";
for (let i = 0; i < runs; i++) {
  const p = newProfile();
  const b = await start(p);
  first.push(await startupMs(b.m));
  await sleep(10000); // first-run work (add-on install, caches) settles
  await quit(b);
  if (!warmProfile) warmProfile = p;
  else Deno.removeSync(p, { recursive: true });
}
for (let i = 0; i < runs; i++) {
  const b = await start(warmProfile);
  next.push(await startupMs(b.m));
  await quit(b);
}
Deno.removeSync(warmProfile, { recursive: true });
result.startFirstMs = { median: median(first), all: first };
result.startNextMs = { median: median(next), all: next };
console.log(JSON.stringify(result));

// Memory: 3 and 10 pages, awake then asleep.
for (const count of [3, 10]) {
  const awake: number[] = [];
  const asleep: number[] = [];
  for (let i = 0; i < memRuns; i++) {
    const p = newProfile();
    let b = await start(p);
    await sleep(15000);
    await quit(b); // second start: no first-run page
    b = await start(p);
    await startupMs(b.m);
    await openPages(b.m, PAGES.slice(0, count));
    awake.push((await memoryMB(p)).mb);
    await sleepTabs(b.m);
    asleep.push((await memoryMB(p)).mb);
    await quit(b);
    Deno.removeSync(p, { recursive: true });
  }
  result[`mem${count}PagesMB`] = {
    awake: median(awake),
    asleep: median(asleep),
    all: { awake, asleep },
  };
  console.log(JSON.stringify(result));
}

if (out) Deno.writeTextFileSync(out, JSON.stringify(result, null, 2));
if (await endGuard(guard)) Deno.exitCode = 1;
