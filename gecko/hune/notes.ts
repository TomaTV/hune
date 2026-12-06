// SPDX-License-Identifier: MPL-2.0
//
// Release notes from commit subjects (docs/releases.md, "How a release is
// made"). Commits follow `area: what changes (#n)` (CONTRIBUTING.md); the
// notes group them by area, people-facing areas first, then the work behind
// the scenes (ci, docs, qa, site...). When the Firefox runtime changed
// between the two releases, a first line says which Firefox the release is
// built on, so a security release reads as one.
//
//   deno run -A hune/notes.ts markdown <previous tag or -> <tag>
//       The notes in Markdown (GitHub release body).
//   deno run -A hune/notes.ts site <roadmap.js> <previous tag or -> <tag> <version> <date>
//       Adds the release on top of the site's release notes (the
//       `releases` list of site/content/roadmap.js), for a person to reword
//       before merging.
//
// "-" as the previous tag: the first release, no commit list.

/** One line of the notes. */
export interface Entry {
  area: string;
  text: string;
}

/** Areas that are not about the browser people use. */
const BEHIND = new Set([
  "bench",
  "build",
  "chore",
  "ci",
  "docs",
  "qa",
  "readme",
  "release",
  "site",
  "test",
  "tests",
]);

const LABELS: Record<string, string> = {
  i18n: "Translations",
  newtab: "New tab",
  other: "Other changes",
  security: "Security",
  update: "Updates",
  updates: "Updates",
  upstream: "Engine and security",
};

/** Shown first, in this order; then other areas by name; "other" last. */
const FIRST = ["security", "upstream"];

const SUBJECT = /^([A-Za-z][A-Za-z0-9-]*)(?:\(([^)]+)\))?:\s+(\S.*)$/;

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A commit subject as a line of the notes, or null for a merge, a revert of
 * nothing in particular or a fixup. `area(scope): what` keeps the scope in
 * front of the text; a subject without an area goes under "other".
 */
export function parseSubject(subject: string): Entry | null {
  const s = subject.trim();
  if (!s || /^(Merge |fixup! |squash! |amend! )/.test(s)) return null;
  const m = SUBJECT.exec(s);
  if (!m) return { area: "other", text: capitalize(s) };
  const [, area, scope, what] = m;
  return {
    area: area.toLowerCase(),
    text: capitalize(scope ? `${scope}: ${what}` : what),
  };
}

export function areaLabel(area: string): string {
  return LABELS[area] ?? capitalize(area);
}

export function isBehindTheScenes(area: string): boolean {
  return BEHIND.has(area);
}

/** Entries grouped by area, in the order of the notes, without repeats. */
export function groupEntries(subjects: string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const subject of subjects) {
    const e = parseSubject(subject);
    if (!e) continue;
    const list = groups.get(e.area) ?? [];
    if (!list.includes(e.text)) list.push(e.text);
    groups.set(e.area, list);
  }
  const rank = (area: string) =>
    FIRST.includes(area)
      ? FIRST.indexOf(area)
      : isBehindTheScenes(area)
      ? 30
      : area === "other"
      ? 20
      : 10;
  return [...groups].sort(([a], [b]) =>
    rank(a) - rank(b) || areaLabel(a).localeCompare(areaLabel(b))
  );
}

export interface Runtime {
  /** Firefox version of the Windows runtime, as in floorp-runtime.lock.json. */
  firefox: string;
  /** The Floorp-Runtime build. */
  ref: string;
}

/** The lock file's Windows x86_64 runtime. */
export function runtimeOf(lockText: string): Runtime {
  const lock = JSON.parse(lockText);
  const win = lock.artifacts?.find((
    a: { platform: string; architecture: string },
  ) => a.platform === "windows" && a.architecture === "x86_64");
  if (!win?.version) throw new Error("no Windows x86_64 runtime in the lock");
  return { firefox: String(win.version), ref: String(lock.source?.ref ?? "") };
}

export const ADVISORIES =
  "https://www.mozilla.org/security/known-vulnerabilities/firefox/";

/** The first line when the runtime changed, "" otherwise. */
export function runtimeLine(before: Runtime | null, after: Runtime): string {
  if (before && before.firefox === after.firefox) return "";
  return `Built on Firefox ${after.firefox}${
    before ? ` (was ${before.firefox})` : ""
  }, with its security fixes: ${ADVISORIES}`;
}

/** The release notes in Markdown. `subjects` null: the first release. */
export function renderMarkdown(
  subjects: string[] | null,
  runtime = "",
): string {
  const out: string[] = [];
  if (runtime) out.push(runtime, "");
  if (subjects === null) {
    out.push("The first public release of Hune.");
    return out.join("\n") + "\n";
  }
  const groups = groupEntries(subjects);
  if (!groups.length) out.push("No change in Hune itself.");
  let behind = false;
  for (const [area, texts] of groups) {
    if (isBehindTheScenes(area)) {
      if (!behind) out.push("### Behind the scenes", "");
      behind = true;
      for (const t of texts) out.push(`- ${area}: ${t}`);
      continue;
    }
    out.push(`### ${areaLabel(area)}`, "", ...texts.map((t) => `- ${t}`), "");
  }
  return out.join("\n").trimEnd() + "\n";
}

function jsString(text: string): string {
  return `'${
    text.replaceAll("\\", "\\\\").replaceAll("'", "\\'").replace(
      /[\r\n]+/g,
      " ",
    )
  }'`;
}

/** What a release holds, between the previous tag and its ref. */
export interface Collected {
  /** Commit subjects; null for the first release. */
  subjects: string[] | null;
  /** runtimeLine(): "" when Firefox did not change. */
  runtime: string;
  /** The runtime's Firefox moved since the previous release. */
  firefoxChanged: boolean;
}

/**
 * Why a release is a security release, which starts at 100 % of installs
 * (docs/releases.md, "Staged rollout"); empty when it is not one: a
 * commit in the area `security`, a line `security: true` in the tag's
 * message, or a new Firefox runtime (the upstream watch's bump, which
 * carries Firefox's security fixes).
 */
export function securityReasons(
  release: Collected,
  tagMessage = "",
): string[] {
  const why: string[] = [];
  const commits = (release.subjects ?? []).filter((s) =>
    parseSubject(s)?.area === "security"
  );
  if (commits.length) why.push(`security commit: ${commits[0]}`);
  if (/^security:\s*true\s*$/im.test(tagMessage)) {
    why.push("tag message says security: true");
  }
  if (release.firefoxChanged) why.push(release.runtime);
  return why;
}

/**
 * The site's entry for a release (site/content/roadmap.js `releases`): the
 * people-facing lines only, "(#n)" dropped (the entry links to the commit).
 */
export function siteEntry(
  version: string,
  date: string,
  sha: string,
  subjects: string[] | null,
  runtime = "",
): string {
  const m = /^(\d+)\.(\d+)\./.exec(version);
  if (!m) throw new Error(`version not understood: ${version}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`date: ${date}`);
  if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new Error(`commit: ${sha}`);
  const points = subjects === null ? [] : groupEntries(subjects)
    .filter(([area]) => !isBehindTheScenes(area))
    .flatMap(([area, texts]) =>
      texts.map((t) =>
        `${area === "other" ? "" : `${areaLabel(area)}: `}${
          t.replace(/\s*\(#\d+\)$/, "")
        }`
      )
    );
  const summary = runtime ||
    (subjects === null
      ? "The first public release of Hune."
      : "Fixes and improvements, listed below.");
  return [
    "  {",
    `    milestone: ${jsString(`Hune ${m[1]}.${m[2]}`)},`,
    `    date: ${jsString(date)},`,
    `    title: ${jsString(`Hune ${version}`)},`,
    `    summary: ${jsString(summary)},`,
    `    points: [${[...new Set(points)].map(jsString).join(", ")}],`,
    `    sha: ${jsString(sha)},`,
    "  },",
  ].join("\n");
}

const LIST = "export const releases = [\n";

/** roadmap.js with the entry first in `releases`. Throws if already there. */
export function insertSiteEntry(
  roadmap: string,
  entry: string,
  version: string,
): string {
  const text = roadmap.replaceAll("\r\n", "\n");
  const at = text.indexOf(LIST);
  if (at < 0) throw new Error("no `export const releases = [` in roadmap.js");
  if (text.includes(`title: ${jsString(`Hune ${version}`)}`)) {
    throw new Error(`Hune ${version} is already in the release notes`);
  }
  const cut = at + LIST.length;
  return `${text.slice(0, cut)}${entry}\n${text.slice(cut)}`;
}

function git(args: string[]): string {
  const out = new Deno.Command("git", {
    args,
    stdout: "piped",
    stderr: "piped",
  })
    .outputSync();
  if (!out.success) {
    throw new Error(
      `git ${args.join(" ")}: ${new TextDecoder().decode(out.stderr)}`,
    );
  }
  return new TextDecoder().decode(out.stdout);
}

/** Subjects and runtime line between two refs (prev "-": first release). */
export function collect(prev: string, ref: string): Collected {
  const lock = (r: string) => {
    try {
      return runtimeOf(git(["show", `${r}:./floorp-runtime.lock.json`]));
    } catch {
      return null;
    }
  };
  const after = lock(ref);
  if (!after) throw new Error(`no floorp-runtime.lock.json at ${ref}`);
  if (prev === "-") {
    return {
      subjects: null,
      runtime: runtimeLine(null, after),
      firefoxChanged: false,
    };
  }
  const subjects = git(["log", "--no-merges", "--format=%s", `${prev}..${ref}`])
    .split("\n").filter(Boolean);
  const runtime = runtimeLine(lock(prev), after);
  return { subjects, runtime, firefoxChanged: runtime !== "" };
}

if (import.meta.main) {
  const [cmd, ...rest] = Deno.args;
  if (cmd === "markdown" && rest.length === 2) {
    const { subjects, runtime } = collect(rest[0], rest[1]);
    console.log(renderMarkdown(subjects, runtime).trimEnd());
    Deno.exit(0);
  }
  if (cmd === "site" && rest.length === 5) {
    const [file, prev, ref, version, date] = rest;
    const { subjects, runtime } = collect(prev, ref);
    const sha = git(["rev-parse", `${ref}^{commit}`]).trim();
    const entry = siteEntry(version, date, sha, subjects, runtime);
    Deno.writeTextFileSync(
      file,
      insertSiteEntry(Deno.readTextFileSync(file), entry, version),
    );
    console.log(entry);
    Deno.exit(0);
  }
  console.error(
    "usage: notes.ts markdown <previous tag or -> <tag> | site <roadmap.js> <previous tag or -> <tag> <version> <YYYY-MM-DD>",
  );
  Deno.exit(2);
}
