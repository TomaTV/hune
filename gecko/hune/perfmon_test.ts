// SPDX-License-Identifier: MPL-2.0
//
// Tests of the logic of hune/perfmon.ts (hune/perfmon_core.ts): sampler
// lines, process trees, CPU between two readings, statistics, CSV and the
// bench report. Fixtures are hand-made, the real system is never read.
//
//   deno test -A hune/perfmon_test.ts

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  type BenchReport,
  BROWSERS,
  CpuTracker,
  findTrees,
  measureTrees,
  parseRows,
  parseSamplerLine,
  type Proc,
  renderReport,
  samplesToCsv,
  stats,
  statsByBrowser,
  summarizePhase,
} from "./perfmon_core.ts";

const MB = 1024 * 1024;
const proc = (
  pid: number,
  ppid: number,
  name: string,
  wsMb: number,
  cpu = 0,
  ts = 0,
): Proc => ({
  pid,
  ppid,
  name,
  ws: wsMb * MB,
  commit: wsMb * 2 * MB,
  cpu,
  ts,
});

Deno.test("sampler rows and lines are parsed, bad rows dropped", () => {
  const rows = parseRows(
    "10,1,Zen,1048576,2097152,500,900;oops;11,10,zen,x,1,1,1",
  );
  assertEquals(rows, [{
    pid: 10,
    ppid: 1,
    name: "zen",
    ws: 1048576,
    commit: 2097152,
    cpu: 500,
    ts: 900,
  }]);
  const tick = parseSamplerLine("P 1700000000000 10,1,zen,1,2,3,4");
  assert(tick?.kind === "tick" && tick.tick.t === 1700000000000);
  const cmds = parseSamplerLine('C {"10":"zen.exe -profile C:\\\\x"}');
  assert(cmds?.kind === "cmds" && cmds.cmds.get(10)?.includes("-profile"));
  assertEquals(parseSamplerLine("garbage"), null);
  assertEquals(parseSamplerLine("C {not json"), null);
});

const PROCS = [
  proc(1, 0, "explorer", 100),
  proc(100, 1, "zen", 300),
  proc(101, 100, "zen", 150),
  proc(102, 100, "zen", 150),
  proc(103, 102, "crashhelper", 10),
  proc(200, 1, "hune", 200),
  proc(201, 200, "hune", 50),
  proc(300, 999, "hune", 120), // parent gone: a second Hune, its own root
  proc(301, 300, "hune", 30),
];

Deno.test("trees: roots are processes whose parent is not the same browser", () => {
  const trees = findTrees(PROCS, BROWSERS);
  const zen = trees.find((t) => t.spec.id === "zen")!;
  assertEquals(zen.roots, [100]);
  assertEquals([...zen.pids].sort(), [100, 101, 102, 103]);
  const hune = trees.find((t) => t.spec.id === "hune")!;
  assertEquals(hune.roots, [200, 300]);
  assertEquals(hune.pids.length, 4);
  assertEquals(trees.length, 2);
});

Deno.test("trees: a profile folder keeps only the browser that was started with it", () => {
  const cmds = new Map([
    [200, 'hune.exe -profile "C:\\Users\\x\\profile-a"'],
    [300, "hune.exe --marionette -profile C:/tmp/perfmon-hune-1/profile"],
  ]);
  const trees = findTrees(PROCS, BROWSERS, {
    cmds,
    profile: "C:\\tmp\\perfmon-hune-1\\profile",
  });
  assertEquals(trees.length, 1);
  assertEquals(trees[0].roots, [300]);
  assertEquals([...trees[0].pids].sort(), [300, 301]);
});

Deno.test("CPU: first reading has no value, then the share of a core", () => {
  const t = new CpuTracker();
  assertEquals(t.update([proc(1, 0, "zen", 1, 1000, 10000)]).size, 0);
  const d = t.update([proc(1, 0, "zen", 1, 3500, 20000)]);
  assertAlmostEquals(d.get(1)!, 0.25);
  // The counter went back: the pid was reused.
  assertEquals(t.update([proc(1, 0, "zen", 1, 10, 30000)]).size, 0);
});

Deno.test("tree measure: memory summed, CPU over all cores, process count", () => {
  const trees = findTrees(PROCS, BROWSERS).filter((t) => t.spec.id === "zen");
  const cpu = new Map([[100, 0.5], [101, 1.5], [102, 0.5]]);
  const m = measureTrees(PROCS, trees, cpu, 8).zen;
  assertEquals(m.ram, 610 * MB);
  assertEquals(m.commit, 1220 * MB);
  assertEquals(m.procs, 4);
  assertEquals(m.cpu, 31.3); // 2.5 cores of 8
});

Deno.test("stats: current, min, max, average, median", () => {
  assertEquals(stats([]), null);
  const s = stats([4, 2, 10, 6])!;
  assertEquals([s.cur, s.min, s.max, s.avg, s.median, s.n], [
    6,
    2,
    10,
    5.5,
    5,
    4,
  ]);
});

const sample = (t: number, ram: number, cpu: number) => ({
  t,
  browsers: { zen: { ram: ram * MB, commit: ram * 2 * MB, cpu, procs: 5 } },
});

Deno.test("stats by browser skip the samples where it was not running", () => {
  const by = statsByBrowser([
    { t: 1, browsers: {} },
    sample(2, 100, 1),
    sample(3, 300, 3),
  ]);
  assertEquals(Object.keys(by), ["zen"]);
  assertEquals(by.zen.ram.avg, 200 * MB);
  assertEquals(by.zen.cpu.max, 3);
});

Deno.test("CSV: one row per sample and browser, memory in MiB", () => {
  const csv = samplesToCsv([sample(Date.UTC(2026, 11, 6, 10), 512, 2.5)]);
  assertEquals(
    csv,
    "time,browser,ram_mb,commit_mb,cpu_percent,processes\n" +
      "2026-12-06T10:00:00.000Z,zen,512.0,1024.0,2.5,5\n",
  );
});

Deno.test("phase summary takes medians; the report has a table per metric", () => {
  const rows = [100, 120, 900].map((r) => ({
    ram: r * MB,
    commit: r * 2 * MB,
    cpu: r / 100,
    procs: 4,
  }));
  const p = summarizePhase("idle", 1, rows);
  assertEquals([p.ramMb, p.commitMb, p.cpu, p.procs, p.n], [
    120,
    240,
    1.2,
    4,
    3,
  ]);
  const report: BenchReport = {
    date: "2026-12-06",
    trial: true,
    machine: { os: "Windows 11", cores: 16, ramGb: 32 },
    params: { sites: ["A", "B"], minutes: 2, settleSeconds: 10 },
    browsers: [
      { id: "hune", label: "Hune", version: "1", phases: [p], notes: [] },
      { id: "zen", label: "Zen", version: "2", phases: [p], notes: ["x"] },
    ],
  };
  const md = renderReport(report);
  assert(md.includes("Short trial run"));
  assert(md.includes("| Hune 1 | 120 MB |"));
  assert(md.includes("| Zen 2 | 1.2 % |"));
  assert(md.includes("- Zen: x"));
});
