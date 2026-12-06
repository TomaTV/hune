// SPDX-License-Identifier: MPL-2.0
//
// Logic of hune/perfmon.ts that needs no system access: parsing what the
// sampler prints, grouping processes into browsers, memory and CPU of a
// browser's process tree, statistics, the CSV export and the bench report.
// Tested with hand-made samples (hune/perfmon_test.ts).

export interface Proc {
  pid: number;
  ppid: number;
  name: string;
  /** Private working set in bytes: the "Memory" column of Task Manager. */
  ws: number;
  /** Commit size in bytes (page file bytes). */
  commit: number;
  /** Cumulative processor time, in 100 ns units. */
  cpu: number;
  /** Clock the counters were read at, in 100 ns units. */
  ts: number;
}

export interface BrowserSpec {
  id: string;
  label: string;
  /** Executable names, lower case, without ".exe". */
  names: string[];
}

export const BROWSERS: BrowserSpec[] = [
  { id: "hune", label: "Hune", names: ["hune"] },
  { id: "zen", label: "Zen", names: ["zen"] },
  { id: "firefox", label: "Firefox", names: ["firefox"] },
  { id: "floorp", label: "Floorp", names: ["floorp"] },
  { id: "chrome", label: "Chrome", names: ["chrome"] },
  { id: "edge", label: "Edge", names: ["msedge"] },
  { id: "brave", label: "Brave", names: ["brave"] },
  { id: "arc", label: "Arc", names: ["arc"] },
];

export interface Tick {
  /** Wall clock of the reading, ms since the epoch. */
  t: number;
  procs: Proc[];
}

/** "pid,ppid,name,ws,commit,cpu,ts;..." as the sampler prints it. */
export function parseRows(text: string): Proc[] {
  const procs: Proc[] = [];
  for (const row of text.split(";")) {
    const f = row.split(",");
    if (f.length !== 7) continue;
    const n = [f[0], f[1], f[3], f[4], f[5], f[6]].map(Number);
    if (n.some((x) => !Number.isFinite(x))) continue;
    procs.push({
      pid: n[0],
      ppid: n[1],
      name: f[2].toLowerCase().replace(/\.exe$/, ""),
      ws: n[2],
      commit: n[3],
      cpu: n[4],
      ts: n[5],
    });
  }
  return procs;
}

/** One line of the sampler: "P <ms> <rows>" (counters) or "C <json>" (command lines). */
export type SamplerLine =
  | { kind: "tick"; tick: Tick }
  | { kind: "cmds"; cmds: Map<number, string> };

export function parseSamplerLine(line: string): SamplerLine | null {
  if (line.startsWith("P ")) {
    const rest = line.slice(2);
    const sp = rest.indexOf(" ");
    const t = Number(rest.slice(0, sp));
    if (sp < 0 || !Number.isFinite(t)) return null;
    return { kind: "tick", tick: { t, procs: parseRows(rest.slice(sp + 1)) } };
  }
  if (line.startsWith("C ")) {
    try {
      const obj = JSON.parse(line.slice(2)) as Record<string, string>;
      return {
        kind: "cmds",
        cmds: new Map(Object.entries(obj).map(([k, v]) => [Number(k), v])),
      };
    } catch {
      return null;
    }
  }
  return null;
}

export interface Tree {
  spec: BrowserSpec;
  roots: number[];
  pids: number[];
}

const normPath = (s: string) => s.toLowerCase().replaceAll("/", "\\");

/**
 * The process trees of the browsers found among `procs`. A root is a
 * browser process whose parent is not a process of the same browser (the
 * launcher and the parent can be gone: then the main process is the root);
 * the tree is the root and all its descendants, whatever their name. With
 * `profile`, only roots whose command line contains that folder count: the
 * browser a bench started, not the one the person is using.
 */
export function findTrees(
  procs: Proc[],
  specs: BrowserSpec[],
  opts: { cmds?: Map<number, string>; profile?: string } = {},
): Tree[] {
  const specOf = new Map<string, BrowserSpec>();
  for (const s of specs) for (const n of s.names) specOf.set(n, s);
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const children = new Map<number, number[]>();
  for (const p of procs) {
    if (p.ppid === p.pid) continue;
    const list = children.get(p.ppid) ?? [];
    list.push(p.pid);
    children.set(p.ppid, list);
  }
  const profile = opts.profile ? normPath(opts.profile) : "";
  const trees = new Map<string, Tree>();
  for (const p of procs) {
    const spec = specOf.get(p.name);
    if (!spec) continue;
    const parent = byPid.get(p.ppid);
    if (parent && specOf.get(parent.name) === spec) continue;
    if (profile && !normPath(opts.cmds?.get(p.pid) ?? "").includes(profile)) {
      continue;
    }
    const tree = trees.get(spec.id) ??
      { spec, roots: [], pids: [] };
    trees.set(spec.id, tree);
    tree.roots.push(p.pid);
    const seen = new Set<number>(tree.pids);
    const queue = [p.pid];
    while (queue.length) {
      const pid = queue.pop()!;
      if (seen.has(pid)) continue;
      seen.add(pid);
      tree.pids.push(pid);
      queue.push(...(children.get(pid) ?? []));
    }
  }
  return [...trees.values()];
}

/**
 * Processor use of every process between two readings, as a fraction of one
 * core. A process seen for the first time, or whose counter went back (the
 * pid was reused), has no value yet.
 */
export class CpuTracker {
  #prev = new Map<number, { cpu: number; ts: number }>();

  update(procs: Proc[]): Map<number, number> {
    const out = new Map<number, number>();
    const next = new Map<number, { cpu: number; ts: number }>();
    for (const p of procs) {
      const before = this.#prev.get(p.pid);
      if (before && p.ts > before.ts && p.cpu >= before.cpu) {
        out.set(p.pid, (p.cpu - before.cpu) / (p.ts - before.ts));
      }
      next.set(p.pid, { cpu: p.cpu, ts: p.ts });
    }
    this.#prev = next;
    return out;
  }
}

export interface BrowserSample {
  /** Private working set of the whole tree, bytes. */
  ram: number;
  commit: number;
  /** Percent of the whole machine (all cores = 100). */
  cpu: number;
  procs: number;
}

export function measureTrees(
  procs: Proc[],
  trees: Tree[],
  cpuByPid: Map<number, number>,
  cores: number,
): Record<string, BrowserSample> {
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const out: Record<string, BrowserSample> = {};
  for (const tree of trees) {
    let ram = 0, commit = 0, cpu = 0, count = 0;
    for (const pid of tree.pids) {
      const p = byPid.get(pid);
      if (!p) continue;
      ram += p.ws;
      commit += p.commit;
      cpu += cpuByPid.get(pid) ?? 0;
      count++;
    }
    out[tree.spec.id] = {
      ram,
      commit,
      cpu: Math.round((cpu / cores) * 1000) / 10,
      procs: count,
    };
  }
  return out;
}

export interface Stats {
  cur: number;
  min: number;
  max: number;
  avg: number;
  median: number;
  n: number;
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function stats(xs: number[]): Stats | null {
  if (!xs.length) return null;
  return {
    cur: xs[xs.length - 1],
    min: Math.min(...xs),
    max: Math.max(...xs),
    avg: xs.reduce((a, b) => a + b, 0) / xs.length,
    median: median(xs),
    n: xs.length,
  };
}

export interface Sample {
  t: number;
  browsers: Record<string, BrowserSample>;
}

export type Metric = keyof BrowserSample;

/** Statistics per browser and metric of the samples where it was running. */
export function statsByBrowser(
  samples: Sample[],
): Record<string, Record<Metric, Stats>> {
  const out: Record<string, Record<Metric, Stats>> = {};
  const ids = new Set(samples.flatMap((s) => Object.keys(s.browsers)));
  for (const id of ids) {
    const rows = samples.map((s) => s.browsers[id]).filter(Boolean);
    const one = {} as Record<Metric, Stats>;
    for (const m of ["ram", "commit", "cpu", "procs"] as Metric[]) {
      one[m] = stats(rows.map((r) => r[m]))!;
    }
    out[id] = one;
  }
  return out;
}

const MB = 1024 * 1024;

/** Long format: one row per sample and browser, memory in MiB. */
export function samplesToCsv(samples: Sample[]): string {
  const lines = ["time,browser,ram_mb,commit_mb,cpu_percent,processes"];
  for (const s of samples) {
    for (const [id, b] of Object.entries(s.browsers)) {
      lines.push([
        new Date(s.t).toISOString(),
        id,
        (b.ram / MB).toFixed(1),
        (b.commit / MB).toFixed(1),
        b.cpu.toFixed(1),
        b.procs,
      ].join(","));
    }
  }
  return lines.join("\n") + "\n";
}

export interface PhaseResult {
  name: string;
  tabs: number;
  /** Medians over the sampling window of the phase. */
  ramMb: number;
  commitMb: number;
  cpu: number;
  procs: number;
  n: number;
}

export function summarizePhase(
  name: string,
  tabs: number,
  rows: BrowserSample[],
): PhaseResult {
  return {
    name,
    tabs,
    ramMb: round1(median(rows.map((r) => r.ram)) / MB),
    commitMb: round1(median(rows.map((r) => r.commit)) / MB),
    cpu: round1(median(rows.map((r) => r.cpu))),
    procs: median(rows.map((r) => r.procs)),
    n: rows.length,
  };
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export interface BenchBrowser {
  id: string;
  label: string;
  version: string;
  phases: PhaseResult[];
  /** Sites that did not load, or a video that was not playing. */
  notes: string[];
}

export interface BenchReport {
  date: string;
  trial: boolean;
  machine: { os: string; cores: number; ramGb: number };
  params: { sites: string[]; minutes: number; settleSeconds: number };
  browsers: BenchBrowser[];
}

export function renderReport(r: BenchReport): string {
  const phaseNames = r.browsers[0]?.phases.map((p) => p.name) ?? [];
  const out: string[] = [];
  out.push(`# Hune against other browsers, ${r.date}`);
  out.push("");
  if (r.trial) {
    out.push(
      "> Short trial run of `hune/perfmon.ts bench`: one run per browser, " +
        "a few sites, short windows. It shows the tool works. It is not a " +
        "claim about any browser.",
    );
    out.push("");
  }
  out.push(
    `Machine: ${r.machine.os}, ${r.machine.cores} logical cores, ` +
      `${r.machine.ramGb} GB RAM. ${r.params.sites.length} sites, ` +
      `${r.params.minutes} min in total, ${r.params.settleSeconds} s ` +
      "of settling before each phase.",
  );
  out.push("");
  out.push("Sites: " + r.params.sites.join(", "));
  out.push("");
  out.push(
    "Memory is the private working set summed over the browser's process " +
      "tree (the Memory column of Task Manager); commit is the commit size " +
      "of the same tree; CPU is the percent of the whole machine. Every " +
      "cell is the median of the samples of the phase.",
  );
  out.push("");
  for (
    const [title, key, unit] of [
      ["Memory (private working set)", "ramMb", "MB"],
      ["Commit size", "commitMb", "MB"],
      ["CPU (whole machine)", "cpu", "%"],
      ["Processes", "procs", ""],
    ] as const
  ) {
    out.push(`## ${title}`);
    out.push("");
    out.push(
      `| Browser | ${phaseNames.join(" | ")} |`,
    );
    out.push(`|---|${phaseNames.map(() => "---:").join("|")}|`);
    for (const b of r.browsers) {
      const cells = b.phases.map((p) => `${p[key]}${unit ? " " + unit : ""}`);
      out.push(`| ${b.label} ${b.version} | ${cells.join(" | ")} |`);
    }
    out.push("");
  }
  const notes = r.browsers.flatMap((b) =>
    b.notes.map((n) => `${b.label}: ${n}`)
  );
  if (notes.length) {
    out.push("## Notes");
    out.push("");
    for (const n of notes) out.push(`- ${n}`);
    out.push("");
  }
  out.push("## Method and limits");
  out.push("");
  out.push(
    "- Each browser starts alone on a fresh profile (temporary folders for " +
      "the profile, APPDATA and LOCALAPPDATA), minimised, one after the " +
      "other; the same sites open in the same order.",
  );
  out.push(
    "- Windows trims the working set of a minimised window: the main " +
      "process can read lower than in everyday use.",
  );
  out.push(
    "- Sites and video change from one run to the next (ads, A/B tests), " +
      "and a fresh profile has no extension: one run says little. Repeat " +
      "before drawing a conclusion.",
  );
  out.push("");
  return out.join("\n");
}
