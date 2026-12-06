#!/usr/bin/env node
// Deterministic risk of a pull request, from its changed files and added lines, and the reviewer's verdict.
// Run by .github/workflows/pr-review.yml, always from the commit of the workflow itself (never from the PR).
//   node pr-risk.mjs assess --files <git diff --name-status> [--numstat <file>] [--diffs <git diff -U0>] [--commits <file>] [--lines <n>] [--recommend haiku|sonnet|opus] [--opus]
//   node pr-risk.mjs followup --files <name-status of the delta> [--numstat <file>] [--diffs <file>] [--lines <n>] [--commits <file>] [--prev-verdict <v>] [--min-lines <n>]
//   node pr-risk.mjs verdict --execution <file> --head <sha> --risk <risk.json> [--elapsed-ms <n>]
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_SMALL = 'claude-haiku-5-5';
export const DEFAULT_LIGHT = 'claude-sonnet-5-5';
export const DEFAULT_HEAVY = 'claude-opus-5-5';
export const BUDGET_USD = { small: '0.40', light: '1.00', heavy: '2.50' };
export const OPUS_MIN_LINES = 80;

// Human review criteria: a PR that touches one never gets the verdict merge.
export const HUMAN = {
  secrets: 'import code, passwords, cookies or secrets',
  privacy: 'privacy defaults: prefs, policies, tracking protection or ad blocking',
  update: 'updates, release signing or pinned runtime',
  installer: 'installer, packaging or native code',
  ci: 'CI, review workflow, permissions or secrets (.github/)',
  process: 'agent instructions or configuration (CLAUDE.md, AGENTS.md, .claude/, .agents/, .mcp.json)',
  deps: 'dependencies',
  tests: 'test removed or weakened',
  network: 'network address added to shipped code (dev URL, plain http or new host)',
  brand: 'upstream name (Floorp, Firefox, Mozilla, Ablaze) in visible strings',
  site: 'public site (texts or rendering)',
  legal: 'licence or legal notices',
};

// The criteria that send a large high-risk diff to the heavy model.
const CRITICAL = [HUMAN.secrets, HUMAN.privacy, HUMAN.update, HUMAN.ci];

export const LEVELS = ['low', 'medium', 'high'];
const REVIEWS = ['none', 'light', 'heavy'];

// Git quotes a path with non-ASCII or special characters as a C string ("a/\303\251.js"): decode it to UTF-8.
export function unquote(text) {
  const s = String(text);
  if (!/^".*"$/s.test(s)) return s;
  const bytes = [];
  const body = s.slice(1, -1);
  const ESC = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, '"': 34, '\\': 92 };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') {
      bytes.push(...Buffer.from(c, 'utf8'));
      continue;
    }
    const next = body[i + 1];
    if (/[0-7]/.test(next || '')) {
      const oct = /^[0-7]{1,3}/.exec(body.slice(i + 1))[0];
      bytes.push(parseInt(oct, 8));
      i += oct.length;
    } else {
      bytes.push(ESC[next] ?? next.charCodeAt(0));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

export function normalize(file) {
  return unquote(String(file).trim()).replace(/\\/g, '/').replace(/^\.\//, '');
}

// Accepts `git diff --name-only` and `--name-status` (with R/C pairs).
export function parseChangedFiles(text) {
  const entries = [];
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const parts = raw.split('\t').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && /^[ACDMRTUX][0-9]*$/.test(parts[0])) {
      const status = parts[0][0];
      const paths = parts.slice(1);
      if ((status === 'R' || status === 'C') && paths.length === 2) {
        if (status === 'R') entries.push({ path: normalize(paths[0]), status: 'D' });
        entries.push({ path: normalize(paths[1]), status: 'A' });
      } else {
        for (const p of paths) entries.push({ path: normalize(p), status });
      }
      continue;
    }
    entries.push({ path: normalize(raw), status: null });
  }
  return entries;
}

const base = (p) => p.slice(p.lastIndexOf('/') + 1);
const isTest = (p) => /(^|\/)(test|tests|__tests__)\//.test(p) || /[._]test\.[cm]?[jt]sx?$/.test(p) || /_test\.ts$/.test(p);
// Only Markdown counts as documentation (no model review): any other file, text or image, gets at least Haiku.
const isDoc = (p) => /\.mdx?$/.test(base(p));
// Instructions read by the coding agents that work on this repository: a prompt injection target.
const isAgentText = (p) => /^(claude|claude\.local|agents)\.md$/.test(base(p)) || /(^|\/)\.(claude|agents)\//.test(p) || base(p) === '.mcp.json';

// Files a user of the browser runs or sees: an address added here leaves the device.
export const isShipped = (p) =>
  !isTest(p) && !isDoc(p) &&
  (/^gecko\/hune\/(chrome|prefs|policies|branding)\//.test(p) ||
    /^gecko\/(browser-features|bridge|static)\//.test(p));

// Files that hold visible strings: the upstream names must not appear there.
export const isVisibleStrings = (p) =>
  !isTest(p) &&
  (/^gecko\/i18n\//.test(p) ||
    /(^|\/)locales?\//.test(p) ||
    /\.(ftl|properties)$/.test(p) ||
    /^gecko\/hune\/chrome\/pages\/[^/]+\.html$/.test(p) ||
    /(^|\/)locale\.ts$/.test(p));

const BRAND = /\b(floorp|firefox|mozilla|ablaze)\b/i;
const DEV_URL = /\b(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?\b/i;
const PLAIN_HTTP = /\bhttp:\/\/(?!www\.w3\.org\/|www\.mozilla\.org\/keymaster\/)[^\s"'`)]+/i;
const ANY_URL = /\bhttps?:\/\/[^\s"'`)<>]+/gi;
// Hosts already part of the product: an address on them is not a new destination.
const KNOWN_HOSTS = /^(?:[a-z0-9-]+\.)*(?:github\.com|githubusercontent\.com|mozilla\.org|mozilla\.net|w3\.org)$/i;
// Loopback is counted as a dev address, not as a new host.
const LOOPBACK = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/i;

// One file -> its class, from the most to the least sensitive; paths compared in lower case.
export function classifyFile(file, status = null, stat = null) {
  const p = normalize(file).toLowerCase();
  const name = base(p);
  const out = (cls, review, level, human, reason) => ({ path: normalize(file), cls, review, level, human, reason });
  const docs = (reason) => out('docs', 'none', 'low', [], reason);
  const light = (reason) => out('docs', 'light', 'low', [], reason);

  if (p === '.github/pull_request_template.md' || p.startsWith('.github/issue_template/')) return light('PR or issue template');
  if (p.startsWith('.github/') || p.startsWith('gecko/.github/') || p.startsWith('gecko/ci/')) return out('ci', 'heavy', 'high', [HUMAN.ci], 'CI or GitHub settings');
  if (p === '.gitattributes' || name === '.secrets' || p.startsWith('.private/')) return out('secrets', 'heavy', 'high', [HUMAN.secrets], 'encryption rules or private files');
  if (/^(license|third-party-notices\.md|security\.md|code_of_conduct\.md)$/.test(p) || /^gecko\/license$/.test(p)) return out('legal', 'heavy', 'high', [HUMAN.legal], 'licence or notices');
  if (isAgentText(p)) return out('process', 'heavy', 'high', [HUMAN.process], 'agent instructions or configuration');
  if (/^(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|deno\.jsonc?|deno\.lock|langpacks\.lock\.json)$/.test(name)) {
    return out('deps', 'heavy', 'high', [HUMAN.deps], 'dependencies');
  }
  if (isTest(p)) {
    // A test removed is a criterion; a modified one too, unless it only grew (more lines added than deleted).
    const weakened = stat ? stat.deleted >= stat.added : true;
    const human = status === 'D' || (status === 'M' && weakened) ? [HUMAN.tests] : [];
    return out('tests', 'light', 'low', human, 'tests');
  }
  if (
    /^gecko\/hune\/chrome\/modules\/huneimport/.test(p) ||
    /^gecko\/hune\/chrome\/pages\/(import|passwords)\./.test(p) ||
    /^gecko\/hune\/migrate-profile\.ts$/.test(p) ||
    /(^|\/)[^/]*(password|cookie|credential|secret)[^/]*$/.test(p)
  ) {
    return out('secrets', 'heavy', 'high', [HUMAN.secrets], 'import code or secrets');
  }
  if (
    p === 'gecko/hune/release.ts' || p === 'gecko/hune/release-public-key.txt' || p === 'gecko/hune/upstream.ts' ||
    p === 'gecko/hune/upstream.json' || p === 'gecko/hune/version.json' || p === 'gecko/floorp-runtime.lock.json' ||
    /^gecko\/hune\/chrome\/modules\/huneupdate/.test(p) || p === 'gecko/tools/src/update.ts' ||
    p === 'gecko/tools/src/release_provenance.ts' || /noranekoupdatechecker/.test(p)
  ) {
    return out('update', 'heavy', 'high', [HUMAN.update], 'updates, signing or pinned runtime');
  }
  if (p.startsWith('gecko/hune/installer/') || p === 'gecko/hune/installer.ts' || p === 'gecko/hune/package.ts' || p === 'gecko/hune/omni.ts' || p.startsWith('gecko/native/') || p.startsWith('gecko/static/installers/')) {
    return out('installer', 'heavy', 'high', [HUMAN.installer], 'installer or packaging');
  }
  if (
    p.startsWith('gecko/hune/prefs/') || p.startsWith('gecko/hune/policies/') || p.startsWith('gecko/static/gecko/pref/') ||
    /^gecko\/hune\/chrome\/modules\/(huneadblock|hunepref)/.test(p) || p.startsWith('gecko/browser-features/chrome/common/hune-privacy/')
  ) {
    return out('privacy', 'heavy', 'high', [HUMAN.privacy], 'privacy defaults');
  }
  if (p.startsWith('site/')) {
    if (isDoc(p)) return docs('documentation');
    return out('site', 'heavy', 'high', [HUMAN.site], 'public site');
  }
  if (isDoc(p)) return docs('documentation');
  if (isVisibleStrings(p)) return out('locales', 'light', 'medium', [], 'translations or visible strings');
  if (p.startsWith('gecko/hune/') || /^gecko\/browser-features\/chrome\/common\/hune-/.test(p)) return out('hune', 'light', 'medium', [], "Hune's layer");
  if (p.startsWith('gecko/') && !p.startsWith('gecko/docs/')) return out('base', 'light', 'medium', [], 'base tree (list it in gecko/hune/TOUCHED.md)');
  return out('other', 'light', 'medium', [], 'other file');
}

// `--- a/x`, `+++ "b/\303\251.js"`, `+++ /dev/null` -> the path without its a/ or b/ prefix (null for /dev/null).
function headerPath(rest) {
  const raw = unquote(rest.replace(/\t$/, ''));
  if (raw === '/dev/null') return null;
  return normalize(raw.replace(/^[ab]\//, ''));
}

// `git diff -U0` text -> map path -> { added, removed } lines (without the leading `+` or `-`). The path comes from
// the `---` / `+++` header lines (quoted when not plain ASCII), never from the `diff --git` line, which is ambiguous
// when a path contains " b/". Header lines are read only before the first hunk of each file, so a removed line
// that starts with "-- " or an added one with "++ " stays content.
export function parseDiffs(text) {
  const diffs = new Map();
  let current = null;
  let header = false;
  let oldPath = null;
  for (const line of String(text).split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      current = null;
      header = true;
      oldPath = null;
    } else if (header && line.startsWith('--- ')) {
      oldPath = headerPath(line.slice(4));
    } else if (header && line.startsWith('+++ ')) {
      const path = headerPath(line.slice(4)) ?? oldPath;
      if (path) {
        current = diffs.get(path) || { added: [], removed: [] };
        diffs.set(path, current);
      }
    } else if (line.startsWith('@@')) {
      header = false;
    } else if (!header && current && line.startsWith('+')) current.added.push(line.slice(1));
    else if (!header && current && line.startsWith('-')) current.removed.push(line.slice(1));
  }
  return diffs;
}

// Domains and file names are not visible product names ("addons.mozilla.org", "firefox.js").
const withoutDotted = (line) => line.replace(/[\w-]+(?:\.[\w-]+)+/g, ' ');
const brandCount = (lines) => lines.reduce((n, l) => n + (withoutDotted(l).match(new RegExp(BRAND.source, 'gi')) || []).length, 0);
const countOf = (lines, re) => lines.filter((l) => re.test(l)).length;

function hostsOf(lines) {
  const hosts = new Set();
  for (const line of lines) {
    for (const url of line.match(ANY_URL) || []) {
      try {
        const host = new URL(url.replace(/[.,;*]+$/, '')).hostname.toLowerCase();
        if (host && !KNOWN_HOSTS.test(host) && !LOOPBACK.test(host)) hosts.add(host);
      } catch {
        // not a URL after all (template string, regular expression)
      }
    }
  }
  return hosts;
}

// Content checks on what the PR ADDS (compared with the lines it removes from the same file, so a reworded line
// that already held an address or a name does not count): dev or plain-http addresses and new hosts in shipped
// code, upstream names in visible strings.
export function contentFindings(path, added = [], removed = []) {
  const p = normalize(path).toLowerCase();
  const found = [];
  if (isShipped(p)) {
    const before = hostsOf(removed);
    const hosts = [...hostsOf(added)].filter((h) => !before.has(h));
    const dev = countOf(added, DEV_URL) > countOf(removed, DEV_URL);
    const plain = countOf(added, PLAIN_HTTP) > countOf(removed, PLAIN_HTTP);
    const what = [dev && 'dev address', plain && 'plain http', hosts.length && `new host ${hosts.slice(0, 3).join(', ')}`].filter(Boolean);
    if (what.length) found.push({ human: HUMAN.network, reason: `network address (${what.join(', ')})` });
  }
  if (isVisibleStrings(p) && brandCount(added) > brandCount(removed)) found.push({ human: HUMAN.brand, reason: 'upstream name in visible strings' });
  return found;
}

// `stats`: map path -> { added, deleted } (parseNumstat); `diffs`: map path -> { added, removed } lines (parseDiffs).
export function assess(entries, stats = null, diffs = null) {
  if (!entries.length) return { level: 'low', review: 'none', humanCriteria: [], reasons: ['no changed file'], files: [] };
  const files = entries.map((e) => {
    const f = classifyFile(e.path, e.status, stats ? stats.get(e.path) || null : null);
    const lines = (diffs && diffs.get(e.path)) || { added: [], removed: [] };
    for (const c of contentFindings(e.path, lines.added, lines.removed)) {
      if (!f.human.includes(c.human)) f.human = [...f.human, c.human];
      f.level = 'high';
      f.review = 'heavy';
      f.reason = c.reason;
    }
    return f;
  });
  const max = (list, key) => list[Math.max(...files.map((f) => list.indexOf(f[key])))];
  const level = files.every((f) => f.cls === 'docs') ? 'low' : max(LEVELS, 'level');
  const review = max(REVIEWS, 'review');
  const humanCriteria = [...new Set(files.flatMap((f) => f.human))];
  const byReason = new Map();
  for (const f of files) {
    if (!byReason.has(f.reason)) byReason.set(f.reason, []);
    byReason.get(f.reason).push(f.path);
  }
  const reasons = [...byReason].map(([reason, paths]) => `${reason}: ${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ` (+${paths.length - 3})` : ''}`);
  return { level, review, humanCriteria, reasons, files };
}

export const FAMILIES = ['haiku', 'sonnet', 'opus', 'fable'];

export function authorFamilies(commitText) {
  const found = new Set();
  const re = /^co-authored-by:\s*claude\s+(opus|sonnet|haiku|fable)\b/gim;
  let m;
  while ((m = re.exec(String(commitText)))) found.add(m[1].toLowerCase());
  return [...found].sort();
}

export const familyOf = (model) => (new RegExp(`(${FAMILIES.join('|')})`, 'i').exec(model || '') || [])[1]?.toLowerCase() || null;

// By risk level: Haiku for low and medium, Sonnet for high, Opus (deep reading) for high risk touching a critical
// criterion with more than OPUS_MIN_LINES changed lines (unknown counts as more), or on request (label review:opus,
// manual run, `Reviewer:` line of a same-repository PR). A request only raises the tier.
const TIERS = ['small', 'light', 'heavy'];
const RECOMMEND_TIER = { haiku: 'small', sonnet: 'light', opus: 'heavy' };
export function pickModel({ review, level = null, opusRequested = false, recommend = null, lines = null, humanCriteria = [], authors = [], small, light, heavy }) {
  if (review === 'none') return { model: null, budgetUsd: null, modelReasons: ['documentation: no model review'], sameModelAsAuthor: false, deep: false };
  const critical = level === 'high' && humanCriteria.some((c) => CRITICAL.includes(c)) && !(Number.isFinite(lines) && lines <= OPUS_MIN_LINES);
  const baseTier = critical ? 'heavy' : level === 'low' || level === 'medium' ? 'small' : 'light';
  const asked = opusRequested ? 'heavy' : RECOMMEND_TIER[String(recommend || '').trim().toLowerCase()] || baseTier;
  const tier = TIERS[Math.max(TIERS.indexOf(baseTier), TIERS.indexOf(asked))];
  const model = { small: small || DEFAULT_SMALL, light: light || DEFAULT_LIGHT, heavy: heavy || DEFAULT_HEAVY }[tier];
  const modelReasons = [{
    heavy: tier !== baseTier || opusRequested ? 'heavy model requested (label review:opus, manual run or Reviewer: line)' : 'high risk on a critical area with a large diff: heavy model, deep reading',
    light: tier !== baseTier ? "author's recommendation: middle model" : 'high risk: middle model',
    small: 'low or medium risk: small model',
  }[tier]];
  const sameModelAsAuthor = authors.includes(familyOf(model));
  if (sameModelAsAuthor) modelReasons.push(`same model family as the author (${familyOf(model)}): not an independent review, no merge verdict`);
  return { model, budgetUsd: BUDGET_USD[tier], modelReasons, sameModelAsAuthor, deep: tier === 'heavy' };
}

// New push on a PR already reviewed at an ancestor commit: reuse the previous verdict when the delta needs no review
// (or, with minLines > 0, is smaller than minLines, touches no human criterion and the previous verdict was not fix);
// otherwise a follow-up review of the delta, its model chosen by the risk of the delta alone.
export function followUpPlan({ delta, deltaLines = null, prevVerdict = null, minLines = 0, authors = [], small, light, heavy }) {
  const quiet = delta.review === 'none' || (delta.level === 'low' && delta.humanCriteria.length === 0);
  if (quiet) return { mode: 'reuse', reasons: ['delta without a file that needs a review'] };
  if (minLines > 0 && Number.isFinite(deltaLines) && deltaLines < minLines && delta.humanCriteria.length === 0 && prevVerdict !== 'fix') {
    return { mode: 'reuse', reasons: [`delta of ${deltaLines} lines (threshold ${minLines}), no human review criterion`] };
  }
  const pick = pickModel({ review: delta.review, level: delta.level, lines: deltaLines, humanCriteria: delta.humanCriteria, authors, small, light, heavy });
  return { mode: 'followup', level: delta.level, humanCriteria: delta.humanCriteria, ...pick, reasons: [`follow-up review of the delta (${Number.isFinite(deltaLines) ? deltaLines : '?'} lines)`] };
}

// `git diff --numstat --no-renames` -> map path -> { added, deleted }; a binary file (`-`) counts as many deleted lines.
export function parseNumstat(numstat) {
  const stats = new Map();
  for (const line of String(numstat).split(/\r?\n/)) {
    const m = /^(\S+)\t(\S+)\t(.+)$/.exec(line);
    if (!m) continue;
    const binary = m[1] === '-' || m[2] === '-';
    stats.set(normalize(m[3]), { added: binary ? 0 : Number(m[1]), deleted: binary ? Infinity : Number(m[2]) });
  }
  return stats;
}

// Credentials that must never reach a PR comment, whatever the reviewer was tricked into printing.
export const SECRET_SHAPE = /sk-ant-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)|BEGIN [A-Z ]*PRIVATE KEY/g;
export const scrubSecrets = (text) => String(text ?? '').replace(SECRET_SHAPE, '[secret]');

// The reviewer ends its answer with `verdict: <v>` then `reviewed sha: <sha>`; the last occurrence wins.
export function parseVerdict(text) {
  const verdicts = [...String(text).matchAll(/^\s*\**verdict\**\s*:\s*`?(merge|human-review|fix)`?\s*\**\s*$/gim)];
  const shas = [...String(text).matchAll(/^\s*\**reviewed sha\**\s*:\s*`?([0-9a-f]{7,40})`?\s*\**\s*$/gim)];
  return {
    verdict: verdicts.length ? verdicts[verdicts.length - 1][1].toLowerCase() : null,
    sha: shas.length ? shas[shas.length - 1][1].toLowerCase() : null,
  };
}

export function finalVerdict({ text, headSha, humanCriteria = [], sameModelAsAuthor = false }) {
  const { verdict, sha } = parseVerdict(text);
  const reasons = [];
  if (!verdict) return { verdict: 'human-review', state: 'failure', reasons: ['no verdict line in the answer'] };
  const head = String(headSha || '').toLowerCase();
  if (!sha || !head || !head.startsWith(sha) || sha.length < 7) {
    return { verdict: 'human-review', state: 'failure', reasons: [`reviewed sha (${sha || 'missing'}) differs from the head commit (${head || 'unknown'})`] };
  }
  let final = verdict;
  if (final === 'merge' && humanCriteria.length) {
    final = 'human-review';
    reasons.push(`human review criteria: ${humanCriteria.join(', ')}`);
  }
  if (final === 'merge' && sameModelAsAuthor) {
    final = 'human-review';
    reasons.push("reviewer from the author's model family");
  }
  return { verdict: final, state: final === 'fix' ? 'failure' : 'success', reasons };
}

function lastResult(file) {
  const messages = JSON.parse(fs.readFileSync(file, 'utf8'));
  const results = (Array.isArray(messages) ? messages : []).filter((m) => m && m.type === 'result');
  return results[results.length - 1] || {};
}

export function readExecution(file) {
  const last = lastResult(file);
  const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  return {
    text: typeof last.result === 'string' ? last.result : '',
    costUsd: number(last.total_cost_usd),
    subtype: last.subtype || null,
    durationMs: number(last.duration_ms),
    numTurns: number(last.num_turns),
  };
}

// "1 min 05 s" / "42 s"; null or a negative number gives "unknown".
export function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return 'unknown';
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  return minutes ? `${minutes} min ${String(total % 60).padStart(2, '0')} s` : `${total} s`;
}

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--opus') out.opus = true;
    else if (a.startsWith('--')) out[a.slice(2)] = argv[++i];
    else out._.push(a);
  }
  return out;
}

const read = (file) => (file ? fs.readFileSync(file, 'utf8') : '');
const count = (value) => (/^\d+$/.test(value || '') ? Number(value) : null);

function readDelta(opts) {
  return assess(parseChangedFiles(read(opts.files)), opts.numstat ? parseNumstat(read(opts.numstat)) : null, opts.diffs ? parseDiffs(read(opts.diffs)) : null);
}

export function main(argv, env = process.env, write = (s) => process.stdout.write(s)) {
  const opts = args(argv);
  const models = { small: env.PR_REVIEW_MODEL_SMALL, light: env.PR_REVIEW_MODEL_LIGHT, heavy: env.PR_REVIEW_MODEL_HEAVY };
  const command = opts._[0];
  if (command === 'assess') {
    const { files, ...summary } = readDelta(opts);
    const authors = authorFamilies(read(opts.commits));
    const pick = pickModel({ review: summary.review, level: summary.level, opusRequested: !!opts.opus, recommend: opts.recommend || null, lines: count(opts.lines), humanCriteria: summary.humanCriteria, authors, ...models });
    write(JSON.stringify({ ...summary, authors, ...pick, files: files.length }) + '\n');
    return 0;
  }
  if (command === 'followup') {
    const plan = followUpPlan({ delta: readDelta(opts), deltaLines: count(opts.lines), prevVerdict: opts['prev-verdict'] || null, minLines: count(opts['min-lines']) || 0, authors: authorFamilies(read(opts.commits)), ...models });
    write(JSON.stringify(plan) + '\n');
    return 0;
  }
  if (command === 'verdict') {
    const risk = JSON.parse(read(opts.risk));
    let execution = { text: '', costUsd: null, subtype: 'missing', durationMs: null, numTurns: null };
    try {
      execution = readExecution(opts.execution);
    } catch {
      // no execution file: the review step failed before the model answered
    }
    const durationMs = execution.durationMs ?? count(opts['elapsed-ms']);
    const text = scrubSecrets(execution.text);
    const result = finalVerdict({ text, headSha: opts.head, humanCriteria: risk.humanCriteria, sameModelAsAuthor: risk.sameModelAsAuthor });
    if (execution.subtype && execution.subtype !== 'success') result.reasons.push(`execution: ${execution.subtype}`);
    write(JSON.stringify({ ...result, costUsd: execution.costUsd, durationMs, duration: formatDuration(durationMs), numTurns: execution.numTurns, report: text }) + '\n');
    return 0;
  }
  process.stderr.write('usage: pr-risk.mjs assess --files <file> [...] | followup --files <file> [...] | verdict --execution <file> --head <sha> --risk <file>\n');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
