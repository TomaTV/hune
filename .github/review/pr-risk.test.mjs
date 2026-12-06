// Tests of the deterministic risk (pr-risk.mjs) and of the shape of the PR review workflows.
//   node --test .github/review/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HUMAN, parseChangedFiles, parseNumstat, parseDiffs, assess, classifyFile, contentFindings, pickModel, followUpPlan,
  authorFamilies, parseVerdict, finalVerdict, scrubSecrets, formatDuration, main, unquote,
} from './pr-risk.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, '..', '..');
const workflow = (name) => fs.readFileSync(path.join(ROOT, '.github', 'workflows', name), 'utf8').replace(/\r\n/g, '\n');

const run = (text, numstat = null, diff = null) => assess(parseChangedFiles(text), numstat && parseNumstat(numstat), diff && parseDiffs(diff));

const CASES = [
  // [changed files, level, review, human criteria]
  ['README.md', 'low', 'none', []],
  ['docs/building.md\ndesign/refonte/PLAN.md', 'low', 'none', []],
  ['gecko/HANDOFF.md\ngecko/hune/TOUCHED.md\ngecko/docs/releases.md', 'low', 'none', []],
  ['site/README.md', 'low', 'none', []],
  // Only Markdown is documentation: any other file gets at least the small model.
  ['.da/brand.html', 'medium', 'light', []],
  ['docs/notes.txt', 'medium', 'light', []],
  ['docs/shots/day.png', 'medium', 'light', []],
  ['design/refonte/mockup.html\ndocs/a.md', 'medium', 'light', []],
  ['gecko/docs/build.sh', 'medium', 'light', []],
  // Agent instructions are read by coding agents: a prompt injection target.
  ['AGENTS.md', 'high', 'heavy', [HUMAN.process]],
  ['gecko/CLAUDE.md', 'high', 'heavy', [HUMAN.process]],
  ['.claude/commands/ship.md', 'high', 'heavy', [HUMAN.process]],
  ['gecko/.agents/skills/qa/SKILL.md', 'high', 'heavy', [HUMAN.process]],
  ['.github/pull_request_template.md', 'low', 'light', []],
  ['.github/ISSUE_TEMPLATE/bug_report.yml', 'low', 'light', []],
  ['gecko/hune/chrome/pages/locales/ko.js', 'medium', 'light', []],
  ['gecko/i18n/fr-FR/browser-chrome.json', 'medium', 'light', []],
  ['gecko/hune/branding/locale/brand.ftl', 'medium', 'light', []],
  ['gecko/hune/chrome/pages/newtab.js', 'medium', 'light', []],
  ['gecko/browser-features/chrome/common/hune-spaces/index.ts', 'medium', 'light', []],
  ['gecko/browser-features/chrome/common/tabbar/index.ts', 'medium', 'light', []],
  ['gecko/hune/smoke.ts', 'medium', 'light', []],
  ['gecko/hune/chrome/modules/HuneImportCore.mjs', 'high', 'heavy', [HUMAN.secrets]],
  ['gecko/hune/chrome/pages/passwords.js', 'high', 'heavy', [HUMAN.secrets]],
  ['gecko/hune/chrome/pages/import.js', 'high', 'heavy', [HUMAN.secrets]],
  ['gecko/hune/migrate-profile.ts', 'high', 'heavy', [HUMAN.secrets]],
  ['.gitattributes', 'high', 'heavy', [HUMAN.secrets]],
  ['gecko/hune/prefs/hune.js', 'high', 'heavy', [HUMAN.privacy]],
  ['gecko/hune/policies/policies.json', 'high', 'heavy', [HUMAN.privacy]],
  ['gecko/hune/chrome/modules/HuneAdblock.sys.mjs', 'high', 'heavy', [HUMAN.privacy]],
  ['gecko/hune/release.ts', 'high', 'heavy', [HUMAN.update]],
  ['gecko/hune/chrome/modules/HuneUpdateCore.mjs', 'high', 'heavy', [HUMAN.update]],
  ['gecko/floorp-runtime.lock.json', 'high', 'heavy', [HUMAN.update]],
  ['gecko/hune/release-public-key.txt', 'high', 'heavy', [HUMAN.update]],
  ['gecko/hune/installer/hune.iss', 'high', 'heavy', [HUMAN.installer]],
  ['gecko/hune/package.ts', 'high', 'heavy', [HUMAN.installer]],
  ['gecko/native/windows-profile-token/main.rs', 'high', 'heavy', [HUMAN.installer]],
  ['.github/workflows/hune-gecko-checks.yml', 'high', 'heavy', [HUMAN.ci]],
  ['.github/review/pr-risk.mjs', 'high', 'heavy', [HUMAN.ci]],
  ['gecko/.github/patches/floorp-runtime/common/x.patch', 'high', 'heavy', [HUMAN.ci]],
  ['gecko/deno.json', 'high', 'heavy', [HUMAN.deps]],
  ['site/package-lock.json', 'high', 'heavy', [HUMAN.deps]],
  ['gecko/hune/langpacks.lock.json', 'high', 'heavy', [HUMAN.deps]],
  ['site/app/page.js', 'high', 'heavy', [HUMAN.site]],
  ['LICENSE', 'high', 'heavy', [HUMAN.legal]],
  ['THIRD-PARTY-NOTICES.md', 'high', 'heavy', [HUMAN.legal]],
  ['gecko/.agents/skills/qa/run.ts', 'high', 'heavy', [HUMAN.process]],
  ['M\tgecko/hune/update_test.ts', 'low', 'light', [HUMAN.tests]],
  ['README.md\ngecko/hune/prefs/hune.js', 'high', 'heavy', [HUMAN.privacy]],
  ['docs/a.md\n.github/workflows/pr-review.yml\ngecko/hune/chrome/pages/import.js', 'high', 'heavy', [HUMAN.ci, HUMAN.secrets]],
];

for (const [files, level, review, human] of CASES) {
  test(`tier: ${files.replace(/\n/g, ' + ')} -> ${level}/${review}`, () => {
    const r = run(files);
    assert.equal(r.level, level);
    assert.equal(r.review, review);
    assert.deepEqual(r.humanCriteria.sort(), [...human].sort());
  });
}

test('tests: a test that only grows needs no human, a removed or shrunk one does', () => {
  assert.deepEqual(run('A\tgecko/hune/foo_test.ts').humanCriteria, []);
  assert.deepEqual(run('M\tgecko/hune/foo_test.ts', '10\t2\tgecko/hune/foo_test.ts').humanCriteria, []);
  assert.deepEqual(run('M\tgecko/hune/foo_test.ts', '2\t10\tgecko/hune/foo_test.ts').humanCriteria, [HUMAN.tests]);
  assert.deepEqual(run('D\tgecko/browser-features/chrome/common/x/test/a.test.ts').humanCriteria, [HUMAN.tests]);
});

test('name-status: renames count as a removal and an addition', () => {
  assert.deepEqual(parseChangedFiles('R100\tgecko/a_test.ts\tgecko/b_test.ts'), [{ path: 'gecko/a_test.ts', status: 'D' }, { path: 'gecko/b_test.ts', status: 'A' }]);
});

const diffOf = (file, ...added) => [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, '@@ -1 +1 @@', ...added.map((l) => `+${l}`), '-old'].join('\n');

// Real git output for awkward names: non-ASCII paths are C-quoted with octal UTF-8 bytes, a path with a space gets
// a trailing tab on the ---/+++ lines, and " b/" inside a path makes the `diff --git` line ambiguous.
test('diff parsing: quoted non-ASCII paths and paths containing " b/" keep their content checks', () => {
  const evil = '+fetch("https://evil.attacker.io/x");';
  const quoted = [
    'diff --git "a/gecko/hune/chrome/\\303\\251.js" "b/gecko/hune/chrome/\\303\\251.js"',
    'new file mode 100644', 'index 0000000..1111111',
    '--- /dev/null', '+++ "b/gecko/hune/chrome/\\303\\251.js"', '@@ -0,0 +1 @@', evil,
  ].join('\n');
  const parsed = parseDiffs(quoted);
  assert.deepEqual([...parsed.keys()], ['gecko/hune/chrome/é.js']);
  const r = run('A\t"gecko/hune/chrome/\\303\\251.js"', '1\t0\t"gecko/hune/chrome/\\303\\251.js"', quoted);
  assert.equal(r.files[0].path, 'gecko/hune/chrome/é.js', 'name-status path decoded the same way');
  assert.deepEqual([r.level, r.humanCriteria], ['high', [HUMAN.network]], 'the new host is found, not Haiku');

  const spaced = 'gecko/hune/chrome/x b/y.js';
  const ambiguous = [
    `diff --git a/${spaced} b/${spaced}`, 'index 1111111..2222222 100644',
    `--- a/${spaced}\t`, `+++ b/${spaced}\t`, '@@ -1 +1,2 @@', ' keep', evil, '--- a removed line that looks like a header',
  ].join('\n');
  const p2 = parseDiffs(ambiguous);
  assert.deepEqual([...p2.keys()], [spaced]);
  assert.deepEqual(p2.get(spaced), { added: ['fetch("https://evil.attacker.io/x");'], removed: ['-- a removed line that looks like a header'] });
  assert.deepEqual(run(`M\t${spaced}`, null, ambiguous).humanCriteria, [HUMAN.network]);

  const deleted = ['diff --git a/gecko/hune/chrome/old.js b/gecko/hune/chrome/old.js', 'deleted file mode 100644', '--- a/gecko/hune/chrome/old.js', '+++ /dev/null', '@@ -1 +0,0 @@', '-gone'].join('\n');
  assert.deepEqual(parseDiffs(deleted).get('gecko/hune/chrome/old.js'), { added: [], removed: ['gone'] });
  assert.equal(unquote('"a\\tb\\"c\\\\d"'), 'a\tb"c\\d');
});

test('content: a dev address, plain http or a new host in shipped code is a human criterion', () => {
  const file = 'gecko/hune/chrome/pages/newtab.js';
  for (const line of ['fetch("http://localhost:5181/x")', 'const u = "127.0.0.1:5173";', 'img.src = "http://example.com/a.png";', 'fetch("https://tracker.adnetwork.io/ping")']) {
    const r = run(file, null, diffOf(file, line));
    assert.equal(r.level, 'high', line);
    assert.deepEqual(r.humanCriteria, [HUMAN.network], line);
  }
  assert.deepEqual(run(file, null, diffOf(file, 'const ns = "http://www.w3.org/1999/xhtml";', 'link = "https://github.com/hune-browser/hune";')).humanCriteria, [], 'known hosts and XML namespaces are not new destinations');
  assert.deepEqual(run('gecko/hune/qa.ts', null, diffOf('gecko/hune/qa.ts', 'fetch("http://localhost:9222")')).humanCriteria, [], 'a build or test tool is not shipped');
  assert.deepEqual(run('gecko/hune/prefs/hune.js', null, diffOf('gecko/hune/prefs/hune.js', 'pref("x.url", "https://telemetry.vendor.io/");')).humanCriteria.sort(), [HUMAN.network, HUMAN.privacy].sort());
});

test('content: an upstream name in visible strings is a human criterion', () => {
  const file = 'gecko/hune/chrome/pages/locales/ko.js';
  const ko = run(file, '55\t55\tgecko/hune/chrome/pages/locales/ko.js', diffOf(file, '  title: "새 탭",'));
  assert.deepEqual([ko.level, ko.review, ko.humanCriteria], ['medium', 'light', []], 'a plain translation (PR #58) stays medium');
  const branded = run(file, null, diffOf(file, '  title: "Firefox 새 탭",'));
  assert.deepEqual([branded.level, branded.humanCriteria], ['high', [HUMAN.brand]]);
  assert.deepEqual(contentFindings('gecko/browser-features/chrome/common/hune-tabs/index.ts', ['// Firefox API']), [], 'code comments are not visible strings');
});

test('content: a reworded line keeps its address or name; examples and domains do not count (PR #58 shape)', () => {
  const file = 'gecko/hune/chrome/pages/locales/ko.js';
  const diff = [
    `diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, '@@ -1,3 +1,3 @@',
    '-    "주소(https://mail.example.com/*). 깨어 있습니다.",',
    '-    "addons.mozilla.org에서 확장 프로그램을 설치하세요.",',
    '-  "Hune is built on Floorp and on Gecko, Firefox\'s engine, by Mozilla.": "Hune은 Floorp과 Mozilla Firefox의 엔진",',
    '+    "주소(https://mail.example.com/*). 절전하지 않습니다.",',
    '+    "addons.mozilla.org에서 확장 기능을 설치하세요.",',
    '+  "Hune is built on Floorp and on Gecko, Firefox\'s engine, by Mozilla.": "Hune은 Floorp와 Mozilla Firefox의 엔진",',
  ].join('\n');
  const r = run(`M\t${file}`, `3\t3\t${file}`, diff);
  assert.deepEqual([r.level, r.humanCriteria], ['medium', []]);
  const added = run(`M\t${file}`, null, `${diff}\n+  extra: "Firefox 탭",`);
  assert.deepEqual(added.humanCriteria, [HUMAN.brand], 'one more upstream name than before is flagged');
  const moved = run(`M\t${file}`, null, diff.replace(/(\+.*)mail\.example\.com/, '$1evil.example.org'));
  assert.deepEqual(moved.humanCriteria, [HUMAN.network], 'a host the removed lines did not have is new, example domains included');
  const newHost = run(`M\t${file}`, null, `${diff}\n+  help: "https://help.hune.app/ko",`);
  assert.deepEqual(newHost.humanCriteria, [HUMAN.network]);
});

test('models: Haiku for low and medium, Sonnet for high, Opus for large critical diffs or on request', () => {
  const pick = (files, extra = {}) => {
    const r = run(files);
    return pickModel({ review: r.review, level: r.level, humanCriteria: r.humanCriteria, ...extra });
  };
  assert.equal(pick('README.md').model, null);
  assert.equal(pick('gecko/hune/chrome/pages/locales/ko.js').model, 'claude-haiku-5-5');
  assert.equal(pick('gecko/hune/chrome/pages/locales/ko.js').budgetUsd, '0.40');
  assert.equal(pick('site/app/page.js', { lines: 500 }).model, 'claude-sonnet-5-5', 'high but not critical: Sonnet whatever the size');
  assert.equal(pick('gecko/hune/prefs/hune.js', { lines: 40 }).model, 'claude-sonnet-5-5', 'critical but small: Sonnet');
  const big = pick('gecko/hune/prefs/hune.js', { lines: 81 });
  assert.equal(big.model, 'claude-opus-5-5');
  assert.equal(big.budgetUsd, '2.50');
  assert.equal(big.deep, true);
  assert.equal(pick('gecko/hune/chrome/modules/HuneImportCore.mjs').model, 'claude-opus-5-5', 'unknown size counts as large');
  assert.equal(pick('gecko/hune/newtab.ts', { opusRequested: true }).model, 'claude-opus-5-5');
  assert.equal(pick('gecko/hune/newtab.ts', { recommend: 'sonnet' }).model, 'claude-sonnet-5-5');
  assert.equal(pick('gecko/hune/release.ts', { lines: 200, recommend: 'haiku' }).model, 'claude-opus-5-5', 'a recommendation never lowers the tier');
  assert.equal(pick('gecko/hune/newtab.ts', { small: 'claude-x-small' }).model, 'claude-x-small', 'variables override the defaults');
  const same = pick('gecko/hune/newtab.ts', { authors: authorFamilies('Fix\n\nCo-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>') });
  assert.equal(same.sameModelAsAuthor, true);
});

test('follow-up: a docs-only delta reuses the verdict, a code delta is reviewed with its own tier', () => {
  assert.equal(followUpPlan({ delta: run('docs/a.md') }).mode, 'reuse');
  assert.equal(followUpPlan({ delta: run('AGENTS.md') }).mode, 'followup', 'agent instructions are reviewed');
  const code = followUpPlan({ delta: run('gecko/hune/newtab.ts'), deltaLines: 12 });
  assert.deepEqual([code.mode, code.model], ['followup', 'claude-haiku-5-5']);
  assert.equal(followUpPlan({ delta: run('gecko/hune/release.ts'), deltaLines: 300 }).model, 'claude-opus-5-5');
  assert.equal(followUpPlan({ delta: run('gecko/hune/newtab.ts'), deltaLines: 3, minLines: 5 }).mode, 'reuse');
  assert.equal(followUpPlan({ delta: run('gecko/hune/newtab.ts'), deltaLines: 3, minLines: 5, prevVerdict: 'fix' }).mode, 'followup');
});

test('verdict: read from the last lines, checked against the head, lowered by human criteria and same family', () => {
  const head = 'a'.repeat(40);
  const answer = (v, sha = head) => `## Findings\nNone\nverdict: ${v}\nreviewed sha: ${sha}`;
  assert.deepEqual(parseVerdict(answer('merge')), { verdict: 'merge', sha: head });
  assert.deepEqual(finalVerdict({ text: answer('merge'), headSha: head }), { verdict: 'merge', state: 'success', reasons: [] });
  assert.equal(finalVerdict({ text: answer('fix'), headSha: head }).state, 'failure');
  assert.equal(finalVerdict({ text: answer('merge'), headSha: head, humanCriteria: [HUMAN.ci] }).verdict, 'human-review');
  assert.equal(finalVerdict({ text: answer('merge'), headSha: head, sameModelAsAuthor: true }).verdict, 'human-review');
  assert.equal(finalVerdict({ text: answer('merge', 'b'.repeat(40)), headSha: head }).state, 'failure', 'another sha is a failure');
  assert.equal(finalVerdict({ text: 'no verdict', headSha: head }).state, 'failure');
  assert.equal(parseVerdict('verdict: merge\nverdict: fix\nreviewed sha: abcdef1').verdict, 'fix', 'the last one wins');
});

test('verdict command: the report is scrubbed of secrets before it can reach a comment', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-risk-'));
  const head = 'c'.repeat(40);
  const key = `sk-ant-api03-${'k'.repeat(30)}`;
  fs.writeFileSync(path.join(dir, 'exec.json'), JSON.stringify([{ type: 'result', subtype: 'success', result: `leak ${key} ghs_${'t'.repeat(36)}\nverdict: merge\nreviewed sha: ${head}`, total_cost_usd: 0.03, duration_ms: 65000, num_turns: 7 }]));
  fs.writeFileSync(path.join(dir, 'risk.json'), JSON.stringify({ humanCriteria: [], sameModelAsAuthor: false }));
  let out = '';
  assert.equal(main(['verdict', '--execution', path.join(dir, 'exec.json'), '--head', head, '--risk', path.join(dir, 'risk.json')], {}, (s) => { out += s; }), 0);
  const v = JSON.parse(out);
  assert.equal(v.verdict, 'merge');
  assert.equal(v.costUsd, 0.03);
  assert.equal(v.duration, '1 min 05 s');
  assert.doesNotMatch(v.report, /sk-ant-|ghs_/);
  out = '';
  main(['verdict', '--execution', path.join(dir, 'missing.json'), '--head', head, '--risk', path.join(dir, 'risk.json'), '--elapsed-ms', '4000'], {}, (s) => { out += s; });
  assert.deepEqual([JSON.parse(out).state, JSON.parse(out).duration], ['failure', '4 s']);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(scrubSecrets('-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----'), '[secret]');
  assert.equal(formatDuration(null), 'unknown');
});

test('assess command: JSON for the workflow, models overridable by variables', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-risk-'));
  fs.writeFileSync(path.join(dir, 'files.txt'), 'M\tgecko/hune/chrome/pages/locales/ko.js\n');
  fs.writeFileSync(path.join(dir, 'numstat.txt'), '55\t55\tgecko/hune/chrome/pages/locales/ko.js\n');
  let out = '';
  main(['assess', '--files', path.join(dir, 'files.txt'), '--numstat', path.join(dir, 'numstat.txt'), '--lines', '110', '--recommend', ''], { PR_REVIEW_MODEL_SMALL: 'claude-haiku-test' }, (s) => { out += s; });
  const r = JSON.parse(out);
  assert.deepEqual([r.level, r.review, r.model, r.budgetUsd, r.files], ['medium', 'light', 'claude-haiku-test', '0.40', 1]);
  fs.rmSync(dir, { recursive: true, force: true });
});

// Shape of the workflows: the safety properties the threat model of pr-review.yml relies on.
test('workflow: forks reviewed without running their code; secrets only where needed; never a write to contents', () => {
  const wf = workflow('pr-review.yml');
  const code = wf.replace(/^\s*#.*$/gm, '');
  assert.match(code, /workflow_run:\n\s+workflows: \["PR review trigger"\]/);
  assert.doesNotMatch(code, /pull_request_target/, 'no pull_request_target');
  assert.doesNotMatch(code, /contents: write/);
  assert.doesNotMatch(code, /npm (install|i) /, 'only npm ci of the pinned lockfile');
  assert.match(code, /npm ci --ignore-scripts/);
  assert.match(code, /github\.event\.workflow_run\.conclusion == 'success'/);
  assert.match(code, /vars\.PR_REVIEW == 'true'/, 'kill switch');
  for (const m of code.matchAll(/^\s*(?:- )?uses: (\S+)/gm)) assert.match(m[1], /@[0-9a-f]{40}$/, `${m[1]} pinned to a commit`);
  for (const m of code.matchAll(/ref: \$\{\{ ([^}]+) \}\}/g)) assert.match(m[1], /outputs\.base/, 'only the base branch is checked out');
  assert.match(code, /refs\/pull\/\$NUMBER\/head:refs\/remotes\/pr\/head/, 'the PR head is fetched as objects');
  assert.match(code, /git show "\$WORKFLOW_SHA:\.github\/review\/pr-risk\.mjs"/, 'scripts from the workflow commit');
  // No PR-controlled value interpolated inside a run: block.
  const runs = [...code.matchAll(/run: \|\n((?: {10,}.*\n|\n)*)/g)].map((m) => m[1]).join('\n');
  assert.doesNotMatch(runs, /\$\{\{[^}]*(head_branch|display_title|pull_request|\.title|\.body|inputs\.)/);
  const steps = code.split(/\n(?=      - )/);
  const withSecret = (name) => steps.filter((s) => new RegExp(`secrets\\.${name}\\b`).test(s)).map((s) => (/(?:name|id): (.*)/.exec(s) || [])[1]);
  assert.deepEqual(withSecret('PR_REVIEW_API_KEY'), ['secret', 'Start the key proxy'], 'only the proxy step reads the key');
  assert.deepEqual(withSecret('PR_REVIEW_OAUTH_TOKEN'), ['secret', 'Review with the subscription token (fallback)']);
  // The App key: read by the token steps only (and the "is it set" booleans), never in a job-level env.
  assert.deepEqual(withSecret('PR_REVIEW_APP_KEY'), ['Is the review App configured?', 'Review App token', 'Is the review App configured?', 'Review App token']);
  assert.doesNotMatch(code, /^    env:\n(?:      .*\n)*?      \w+: \$\{\{ secrets\./m, 'no secret in a job-level env');
  const proxyStep = steps.find((s) => s.includes('id: proxy\n'));
  assert.match(proxyStep, /printf '%s' "\$PROXY_KEY" \| env -u PROXY_KEY nohup node/, 'the key goes to the proxy on stdin, not in its environment');
  const sdkStep = steps.find((s) => s.includes('id: sdk\n'));
  assert.doesNotMatch(sdkStep, /ANTHROPIC_API_KEY|secrets\./, 'the reviewer step has no key');
  assert.match(sdkStep, /ANTHROPIC_BASE_URL: \$\{\{ steps\.proxy\.outputs\.url \}\}/);
  // Forks: only authors with write access are exempt; review:ok is consumed by the review it allows.
  const gate = steps.find((s) => s.includes('id: pr\n'));
  assert.match(gate, /\^\(OWNER\|MEMBER\|COLLABORATOR\)\$/);
  assert.doesNotMatch(gate, /CONTRIBUTOR/);
  const labelsStep = steps.find((s) => s.includes('name: Risk labels and pending status'));
  assert.match(labelsStep, /if \[ "\$CONSUME_OK" = true \]; then\n\s+gh api -X DELETE "repos\/\$REPO\/issues\/\$NUMBER\/labels\/review%3Aok"/);
  // Costs: the cap counts this run's budget before the call, a reservation is written, unknown spend = budget.
  const cap = steps.find((s) => s.includes('id: cap\n'));
  assert.match(cap, /exit !\(u \+ b > m\)/);
  const reserve = steps.find((s) => s.includes('id: reserve\n'));
  assert.ok(reserve && code.indexOf('id: reserve\n') < code.indexOf('  review:\n'), 'reservation in the risk job, before the review');
  assert.match(reserve, /day_cost=\$reserved -->/);
  const publishStep = steps.find((s) => s.includes('name: Status, labels, comment, summary'));
  assert.match(publishStep, /if ! \[\[ "\$spent" =~ \^\[0-9\]\+\(\[\.\]\[0-9\]\+\)\?\$ \]\]; then spent=\$BUDGET; fi/);
  // Comments: matched by author and a marker at the very start; the report cannot embed images or HTML.
  const reuse = steps.find((s) => s.includes('id: reuse\n'));
  for (const s of [reuse, cap]) {
    assert.match(s, /select\(\.user\.login as \$l \| \$bots \| index\(\$l\)\)/);
    assert.doesNotMatch(s, /user\.type/);
    assert.match(s, /capture\("\\\\A<!-- pr-review/);
  }
  assert.match(publishStep, /-e 's\/!\\\[\/\[\/g' -e 's\/<\\\(\[A-Za-z\\\/!\?\]\\\)\/\\&lt;\\1\/g'/);
  // The PR's agent instructions are never written under their own name.
  const material = steps.find((s) => s.includes('name: Read-only material'));
  assert.match(material, /\\\.\(claude\|agents\)\/#\\1_\\2\/#Ig' <<< "\$f"\)\.txt"/);
  const jobs = code.split(/\n(?=  [a-z]+:\n)/);
  const review = jobs.find((j) => j.startsWith('  review:'));
  assert.match(review, /permissions:\n\s+contents: read\n\s+outputs:/, 'the job with the Anthropic secrets can only read');
  const fallback = steps.find((s) => s.includes('id: fallback\n'));
  assert.match(fallback, /--allowedTools "Read,Grep,Glob"/);
  assert.match(fallback, /--disallowedTools "Bash,Edit,Write,/);
  const trigger = workflow('pr-review-trigger.yml');
  assert.match(trigger, /^name: PR review trigger$/m);
  assert.match(trigger, /^permissions: \{\}$/m);
  assert.doesNotMatch(trigger.replace(/^\s*#.*$/gm, ''), /secrets\.|uses:/, 'the trigger has no secret and checks nothing out');
  assert.match(trigger, /github\.event\.label\.name == 'review:ok' \|\| github\.event\.label\.name == 'review:opus'/, 'labels set by the review itself start nothing');
});
