// SPDX-License-Identifier: MPL-2.0
//
// Memory and CPU of Hune against other browsers on Windows, live and in a
// reproducible bench. The logic that needs no system is in perfmon_core.ts.
//
//   deno run -A hune/perfmon.ts live [--port 4400] [--interval 1.5]
//     Watches the process trees of hune, zen, firefox, floorp, chrome, msedge,
//     brave and arc that are running (read-only: process counters and
//     command lines, nothing from any profile) and serves a dashboard on
//     http://localhost:4400 with live charts, min/max/average and a session
//     that exports to CSV or JSON.
//
//   deno run -A hune/perfmon.ts bench [--hune <hune.exe>] [--zen <zen.exe>]
//        [--firefox <firefox.exe>] [--browsers hune,zen,firefox]
//        [--sites 10] [--sites-file hune/perfmon-sites.json] [--minutes 8]
//        [--settle 15] [--trial]
//     Starts each browser alone, minimised, on a fresh temporary profile
//     (and a temporary APPDATA and LOCALAPPDATA), opens the same sites,
//     samples four phases (idle, 1 tab, N tabs, after tab sleep) and writes
//     docs/perf/<date>.md and .json. Without --hune, the latest green
//     "Hune Gecko: Windows portable" run on `gecko` is downloaded with gh.
//     Only the processes it started are closed. Run it at low priority:
//       cmd /c start /belownormal /b /wait deno run -A hune/perfmon.ts bench

import * as path from "@std/path";
import { MarionetteClient } from "../tools/src/browser_connector.ts";
import { endGuard, isolatedEnv, startGuard } from "./qa-sandbox.ts";
import {
  type BenchReport,
  BROWSERS,
  type BrowserSample,
  type BrowserSpec,
  CpuTracker,
  findTrees,
  measureTrees,
  parseSamplerLine,
  type PhaseResult,
  renderReport,
  type Sample,
  samplesToCsv,
  statsByBrowser,
  summarizePhase,
  type Tick,
} from "./perfmon_core.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cores = navigator.hardwareConcurrency;

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 && Deno.args[i + 1] ? Deno.args[i + 1] : fallback;
}
const flag = (name: string) => Deno.args.includes(name);

async function powershell(script: string): Promise<string> {
  const o = await new Deno.Command("powershell", {
    args: ["-NoProfile", "-NonInteractive", "-Command", script],
    stdout: "piped",
    stderr: "null",
  }).output();
  return new TextDecoder().decode(o.stdout).trim();
}

// ---------------------------------------------------------------- sampler

/**
 * One PowerShell process that stays alive and prints the counters of every
 * process once per tick (one WMI query per tick, not one process per
 * browser). Command lines are asked once per new browser process.
 */
function samplerScript(intervalMs: number): string {
  const exes = BROWSERS.flatMap((b) => b.names).map((n) => `'${n}.exe'`)
    .join(",");
  return `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$exes = @(${exes})
$filter = ($exes | ForEach-Object { "Name='$_'" }) -join ' OR '
$known = @{}
while ($true) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property Name,IDProcess,CreatingProcessID,WorkingSetPrivate,PageFileBytes,PercentProcessorTime,Timestamp_Sys100NS
  $rows = New-Object System.Collections.Generic.List[string]
  $need = $false
  foreach ($i in $p) {
    if ($i.IDProcess -eq 0 -or $i.Name -eq '_Total') { continue }
    $n = $i.Name -replace '#\\d+$',''
    $rows.Add(('{0},{1},{2},{3},{4},{5},{6}' -f $i.IDProcess,$i.CreatingProcessID,$n,$i.WorkingSetPrivate,$i.PageFileBytes,$i.PercentProcessorTime,$i.Timestamp_Sys100NS))
    if ($exes -contains "$n.exe" -and -not $known.ContainsKey([int]$i.IDProcess)) { $need = $true; $known[[int]$i.IDProcess] = '' }
  }
  if ($need) {
    $new = @{}
    foreach ($w in (Get-CimInstance Win32_Process -Filter $filter -Property ProcessId,CommandLine)) { $known[[int]$w.ProcessId] = [string]$w.CommandLine; $new["$($w.ProcessId)"] = [string]$w.CommandLine }
    if ($new.Count) { 'C ' + ($new | ConvertTo-Json -Compress) }
  }
  'P ' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + ' ' + ($rows -join ';')
  $wait = ${intervalMs} - $sw.ElapsedMilliseconds
  if ($wait -gt 20) { Start-Sleep -Milliseconds $wait }
}`;
}

interface TickInfo {
  tick: Tick;
  cpuByPid: Map<number, number>;
  cmds: Map<number, string>;
}

class Sampler {
  #child: Deno.ChildProcess | null = null;
  readonly cmds = new Map<number, string>();
  readonly #cpu = new CpuTracker();

  start(intervalMs: number, onTick: (t: TickInfo) => void): void {
    this.#child = new Deno.Command("powershell", {
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        samplerScript(intervalMs),
      ],
      stdout: "piped",
      stderr: "null",
    }).spawn();
    (async () => {
      const dec = new TextDecoder();
      let buf = "";
      for await (const chunk of this.#child!.stdout) {
        buf += dec.decode(chunk, { stream: true });
        const parts = buf.split("\n");
        buf = parts.pop() ?? "";
        for (const line of parts) this.#handle(line.trim(), onTick);
      }
    })().catch(() => {});
  }

  #handle(line: string, onTick: (t: TickInfo) => void): void {
    const parsed = parseSamplerLine(line);
    if (!parsed) return;
    if (parsed.kind === "cmds") {
      for (const [k, v] of parsed.cmds) this.cmds.set(k, v);
    } else {
      onTick({
        tick: parsed.tick,
        cpuByPid: this.#cpu.update(parsed.tick.procs),
        cmds: this.cmds,
      });
    }
  }

  stop(): void {
    try {
      this.#child?.kill();
    } catch {
      // Already gone.
    }
  }
}

// ------------------------------------------------------------------- live

async function live(): Promise<void> {
  const port = Number(arg("--port", "4400"));
  const interval = Number(arg("--interval", "1.5"));
  const here = (f: string) => new URL(f, import.meta.url);
  const tokens = Deno.readTextFileSync(here("./chrome/theme/tokens.css"))
    .replace(/@font-face\s*\{[^}]*\}/g, "");
  const html = Deno.readTextFileSync(here("./perfmon.html"))
    .replace("/*TOKENS*/", tokens);

  const history: Sample[] = [];
  const KEEP = 3600e3;
  let session:
    | { startedAt: number; stoppedAt?: number; samples: Sample[] }
    | null = null;
  let sessionActive = false;

  const sampler = new Sampler();
  sampler.start(interval * 1000, ({ tick, cpuByPid }) => {
    const trees = findTrees(tick.procs, BROWSERS);
    const sample: Sample = {
      t: tick.t,
      browsers: measureTrees(tick.procs, trees, cpuByPid, cores),
    };
    history.push(sample);
    while (history.length && history[0].t < tick.t - KEEP) history.shift();
    if (sessionActive && session) session.samples.push(sample);
  });

  const json = (body: unknown) =>
    new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
    });
  const download = (body: string, name: string, type: string) =>
    new Response(body, {
      headers: {
        "content-type": type,
        "content-disposition": `attachment; filename="${name}"`,
      },
    });

  const server = Deno.serve(
    { hostname: "127.0.0.1", port, onListen() {} },
    (req) => {
      const url = new URL(req.url);
      switch (url.pathname) {
        case "/":
          return new Response(html, {
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        case "/api/live": {
          const since = Number(url.searchParams.get("since") ?? 0);
          const windowMs = Number(url.searchParams.get("window") ?? 900) * 1000;
          const last = history.at(-1)?.t ?? Date.now();
          const inWindow = history.filter((s) => s.t >= last - windowMs);
          const all = statsByBrowser(inWindow);
          const running = Object.keys(history.at(-1)?.browsers ?? {});
          const stats = Object.fromEntries(
            running.filter((id) => all[id]).map((id) => [id, all[id]]),
          );
          return json({
            interval,
            cores,
            labels: Object.fromEntries(BROWSERS.map((b) => [b.id, b.label])),
            order: BROWSERS.map((b) => b.id),
            session: {
              active: sessionActive,
              has: !!session && session.samples.length > 0,
              n: session?.samples.length ?? 0,
            },
            stats,
            samples: history.filter((s) => s.t > since),
          });
        }
        case "/api/session/start":
          if (req.method !== "POST") break;
          session = { startedAt: Date.now(), samples: [] };
          sessionActive = true;
          return json({ ok: true });
        case "/api/session/stop":
          if (req.method !== "POST") break;
          sessionActive = false;
          if (session) session.stoppedAt = Date.now();
          return json({ ok: true });
        case "/api/session.csv":
          if (!session) break;
          return download(
            samplesToCsv(session.samples),
            `hune-perfmon-${
              new Date(session.startedAt).toISOString().slice(0, 19).replaceAll(
                ":",
                "-",
              )
            }.csv`,
            "text/csv",
          );
        case "/api/session.json":
          if (!session) break;
          return download(
            JSON.stringify(
              {
                startedAt: session.startedAt,
                stoppedAt: session.stoppedAt ?? null,
                cores,
                interval,
                stats: statsByBrowser(session.samples),
                samples: session.samples,
              },
              null,
              2,
            ),
            "hune-perfmon-session.json",
            "application/json",
          );
      }
      return new Response("Not found", { status: 404 });
    },
  );
  console.log(`perfmon live: http://localhost:${port}  (Ctrl+C to stop)`);
  Deno.addSignalListener("SIGINT", () => {
    sampler.stop();
    server.shutdown().then(() => Deno.exit(0));
  });
  await server.finished;
}

// ------------------------------------------------------------------ bench

interface Site {
  name: string;
  url: string;
  play?: boolean;
}

function walk(dir: string, match: (p: string) => boolean): string | null {
  for (const e of Deno.readDirSync(dir)) {
    const p = path.join(dir, e.name);
    if (e.isDirectory) {
      const r = walk(p, match);
      if (r) return r;
    } else if (match(p)) return p;
  }
  return null;
}

async function run(cmd: string, args: string[]): Promise<string> {
  const o = await new Deno.Command(cmd, {
    args,
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!o.success) {
    throw new Error(
      `${cmd} ${args.join(" ")}: ${new TextDecoder().decode(o.stderr)}`,
    );
  }
  return new TextDecoder().decode(o.stdout).trim();
}

/** The portable build of the latest green run of the Windows workflow. */
async function downloadHune(tmp: string): Promise<string> {
  const repo = "hune-browser/hune";
  const id = await run("gh", [
    "run",
    "list",
    "--repo",
    repo,
    "--workflow",
    "hune-gecko-windows.yml",
    "--branch",
    "gecko",
    "--status",
    "success",
    "--limit",
    "1",
    "--json",
    "databaseId",
    "--jq",
    ".[0].databaseId",
  ]);
  console.log(`Hune: CI run ${id}, downloading the portable build`);
  const dl = path.join(tmp, "download");
  await run("gh", [
    "run",
    "download",
    id,
    "--repo",
    repo,
    "-p",
    "*portable.zip",
    "-D",
    dl,
  ]);
  const zip = walk(dl, (p) => p.endsWith(".zip"));
  if (!zip) throw new Error("no portable zip in the run's artifacts");
  const out = path.join(tmp, "hune");
  Deno.mkdirSync(out);
  await run("tar", ["-xf", zip, "-C", out]);
  const exe = walk(out, (p) => path.basename(p).toLowerCase() === "hune.exe");
  if (!exe) throw new Error("hune.exe not found in the portable zip");
  return exe;
}

async function findZen(): Promise<string | null> {
  const running = await powershell(
    "(Get-Process zen -ErrorAction SilentlyContinue | Select-Object -First 1).Path",
  );
  const candidates = [
    running,
    "C:\\Program Files\\Zen Browser\\zen.exe",
    await powershell(
      "(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\zen.exe' -ErrorAction SilentlyContinue).'(default)'",
    ),
    await powershell(
      "(Get-ItemProperty 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\zen.exe' -ErrorAction SilentlyContinue).'(default)'",
    ),
  ];
  return candidates.find((c) => c && existsFile(c)) ?? null;
}

function existsFile(p: string): boolean {
  try {
    return Deno.statSync(p).isFile;
  } catch {
    return false;
  }
}

function findFirefox(): string | null {
  return [
    "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
    "C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe",
  ].find(existsFile) ?? null;
}

const USER_JS = (port: number) => `
user_pref("marionette.port", ${port});
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.homepage", "about:blank");
user_pref("browser.startup.page", 0);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("startup.homepage_welcome_url", "");
user_pref("startup.homepage_welcome_url.additional", "");
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("toolkit.telemetry.enabled", false);
user_pref("app.update.auto", false);
user_pref("app.update.enabled", false);
user_pref("app.update.service.enabled", false);
user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("media.autoplay.default", 0);
user_pref("media.autoplay.blocking_policy", 0);
user_pref("media.volume_scale", "0.0");
user_pref("zen.welcome-screen.seen", true);
user_pref("zen.urlbar.behavior", "float");
`;

interface Running {
  profile: string;
  base: string;
  port: number;
}

let lastPids: number[] = [];
let sink: {
  profile: string;
  spec: BrowserSpec;
  rows: { t: number; s: BrowserSample }[];
} | null = null;

function onBenchTick({ tick, cpuByPid, cmds }: TickInfo): void {
  if (!sink) return;
  const trees = findTrees(tick.procs, [sink.spec], {
    cmds,
    profile: sink.profile,
  });
  lastPids = trees.flatMap((t) => t.pids);
  const m = measureTrees(tick.procs, trees, cpuByPid, cores)[sink.spec.id];
  if (m) sink.rows.push({ t: tick.t, s: m });
}

async function sampleFor(seconds: number): Promise<BrowserSample[]> {
  const from = Date.now();
  await sleep(seconds * 1000);
  return sink!.rows.filter((r) => r.t >= from).map((r) => r.s);
}

async function benchOne(
  spec: BrowserSpec,
  exe: string,
  sites: Site[],
  opts: { sampleSec: number; settleSec: number },
  portSeed: number,
): Promise<{ phases: PhaseResult[]; notes: string[]; version: string }> {
  const base = Deno.makeTempDirSync({ prefix: `perfmon-${spec.id}-` });
  const profile = path.join(base, "profile");
  const appdata = path.join(base, "appdata");
  const local = path.join(base, "local");
  for (const d of [profile, appdata, local]) Deno.mkdirSync(d);
  const port = portSeed;
  Deno.writeTextFileSync(path.join(profile, "user.js"), USER_JS(port));
  const version = await powershell(
    `(Get-Item '${exe}').VersionInfo.ProductVersion`,
  );
  const notes: string[] = [];
  const phases: PhaseResult[] = [];
  sink = { profile, spec, rows: [] };
  let m: MarionetteClient | null = null;
  try {
    const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
    await new Deno.Command("powershell", {
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `Start-Process -FilePath ${
          q(exe)
        } -ArgumentList '--marionette','--no-remote','-profile',${
          q(profile)
        } -WindowStyle Minimized`,
      ],
      env: {
        ...isolatedEnv(),
        APPDATA: appdata,
        LOCALAPPDATA: local,
        MOZ_CRASHREPORTER_DISABLE: "1",
        MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1",
      },
      stdout: "null",
      stderr: "null",
    }).output();
    for (let i = 0; i < 300 && !m; i++) {
      try {
        (await Deno.connect({ hostname: "127.0.0.1", port })).close();
        m = await MarionetteClient.connect(port);
      } catch {
        await sleep(300);
      }
    }
    if (!m) throw new Error(`Marionette did not open port ${port}`);
    await m.setContext("chrome");
    for (let i = 0; i < 100; i++) {
      const ready = await m.executeScript(
        "return typeof gBrowser !== 'undefined' && gBrowser.tabs.length > 0 && " +
          "!!Services.startup.getStartupInfo().sessionRestored;",
      );
      if (ready) break;
      await sleep(300);
    }
    await m.executeScript(
      `try { Services.cookies.add(".youtube.com", "/", "SOCS", "CAI", true, false, false,
        Math.floor(Date.now() / 1000) + 31536000, {}, 0, 2); } catch {}
       const blank = gBrowser.addTrustedTab("about:blank");
       gBrowser.selectedTab = blank;
       try { gBrowser.removeAllTabsBut(blank); } catch {}`,
    );
    await sleep(2000);

    const phase = async (name: string, tabs: number) => {
      await sleep(opts.settleSec * 1000);
      const rows = await sampleFor(opts.sampleSec);
      phases.push(summarizePhase(name, tabs, rows));
      console.log(
        `  ${spec.label} ${name}: ${phases.at(-1)!.ramMb} MB, ${
          phases.at(-1)!.cpu
        } % CPU`,
      );
    };
    const waitLoaded = async () => {
      for (let k = 0; k < 90; k++) {
        const busy = await m!.executeScript(
          "return gBrowser.tabs.filter(t => t.hasAttribute('busy')).length;",
        );
        if (!busy) return;
        await sleep(500);
      }
      notes.push("some pages were still loading after 45 s");
    };

    await phase("idle", 1);

    await m.executeScript(
      `const t = gBrowser.addTrustedTab(arguments[0]);
       gBrowser.selectedTab = t;
       for (const o of [...gBrowser.tabs]) if (o !== t) gBrowser.removeTab(o);`,
      [sites[0].url],
    );
    await waitLoaded();
    await phase("1 tab", 1);

    await m.executeScript(
      "for (const u of arguments[0]) gBrowser.addTrustedTab(u);",
      [sites.slice(1).map((s) => s.url)],
    );
    await waitLoaded();
    const playIdx = sites.findIndex((s) => s.play);
    await m.executeScript(
      "gBrowser.selectedTab = gBrowser.tabs[arguments[0] >= 0 ? arguments[0] : gBrowser.tabs.length - 1];",
      [playIdx],
    );
    await phase(`${sites.length} tabs`, sites.length);
    if (playIdx >= 0) {
      const playing = await m.executeScript(
        "try { return !!gBrowser.tabs[arguments[0]].linkedBrowser.browsingContext.mediaController.isPlaying; } catch { return null; }",
        [playIdx],
      );
      notes.push(
        playing === null
          ? "could not check that the video played"
          : playing
          ? "the video was playing (muted) in the selected tab"
          : "the video was NOT playing (consent page or autoplay block)",
      );
    }

    await m.executeScript(
      `for (const t of gBrowser.tabs) if (t !== gBrowser.selectedTab) {
         try { gBrowser.discardBrowser(t, true); } catch {}
       }`,
    );
    await phase("after tab sleep", sites.length);
  } finally {
    try {
      await m?.send("Marionette:Quit", { flags: ["eForceQuit"] });
    } catch {
      // The connection closes as the browser quits.
    }
    for (let i = 0; i < 40 && lastPids.length; i++) await sleep(500);
    for (const pid of lastPids) {
      await new Deno.Command("taskkill", {
        args: ["/PID", String(pid), "/T", "/F"],
        stdout: "null",
        stderr: "null",
      }).output();
    }
    sink = null;
    lastPids = [];
    await sleep(2000);
    for (let i = 0; i < 5; i++) {
      try {
        Deno.removeSync(base, { recursive: true });
        break;
      } catch {
        await sleep(1500);
      }
    }
  }
  return { phases, notes, version };
}

async function bench(): Promise<void> {
  const tmp = Deno.makeTempDirSync({ prefix: "perfmon-bench-" });
  const sampler = new Sampler();
  const guard = await startGuard();
  try {
    const wanted = arg("--browsers", "hune,zen,firefox").split(",");
    const exes: Record<string, string | null> = {
      hune: wanted.includes("hune")
        ? (arg("--hune", "") || await downloadHune(tmp))
        : null,
      zen: wanted.includes("zen")
        ? (arg("--zen", "") || await findZen())
        : null,
      firefox: wanted.includes("firefox")
        ? (arg("--firefox", "") || findFirefox())
        : null,
    };
    const siteFile = arg("--sites-file", "");
    const all: Site[] = JSON.parse(
      Deno.readTextFileSync(
        siteFile || new URL("./perfmon-sites.json", import.meta.url),
      ),
    ).sites;
    const sites = all.slice(0, Number(arg("--sites", "10")));
    const minutes = Number(arg("--minutes", "8"));
    const settleSec = Number(arg("--settle", "15"));
    const sampleSec = Math.max(8, Math.round((minutes * 60) / 4) - settleSec);

    sampler.start(1500, onBenchTick);
    const result: BenchReport["browsers"] = [];
    let port = 2970;
    for (const spec of BROWSERS.filter((b) => exes[b.id])) {
      console.log(`${spec.label}: ${exes[spec.id]}`);
      const r = await benchOne(
        spec,
        exes[spec.id]!,
        sites,
        { sampleSec, settleSec },
        port++,
      );
      result.push({
        id: spec.id,
        label: spec.label,
        version: r.version,
        phases: r.phases,
        notes: r.notes,
      });
    }
    for (const id of wanted) {
      if (!exes[id]) console.log(`${id}: not found, skipped`);
    }
    const ramGb = Math.round(
      Number(
        await powershell(
          "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory",
        ),
      ) / 1024 ** 3,
    );
    const report: BenchReport = {
      date: new Date().toISOString().slice(0, 10),
      trial: flag("--trial"),
      machine: {
        os: await powershell("(Get-CimInstance Win32_OperatingSystem).Caption"),
        cores,
        ramGb,
      },
      params: {
        sites: sites.map((s) => s.name),
        minutes,
        settleSeconds: settleSec,
      },
      browsers: result,
    };
    const dir = new URL("../docs/perf/", import.meta.url);
    Deno.mkdirSync(dir, { recursive: true });
    const stem = report.date + (report.trial ? "-trial" : "");
    Deno.writeTextFileSync(new URL(`${stem}.md`, dir), renderReport(report));
    Deno.writeTextFileSync(
      new URL(`${stem}.json`, dir),
      JSON.stringify(report, null, 2) + "\n",
    );
    console.log(`Report: docs/perf/${stem}.md`);
  } finally {
    sampler.stop();
    if (await endGuard(guard)) Deno.exitCode = 1;
    try {
      Deno.removeSync(tmp, { recursive: true });
    } catch {
      // Left in the temp folder.
    }
  }
}

if (import.meta.main) {
  const mode = Deno.args[0];
  if (mode === "live") await live();
  else if (mode === "bench") await bench();
  else {
    console.log("usage: deno run -A hune/perfmon.ts <live|bench> [options]");
    Deno.exit(2);
  }
}
