// Tests of the reviewer runner (sdk-review.mjs): the Agent SDK is injected, nothing leaves the machine.
//   node --test .github/review/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, ALLOWED_TOOLS, AVAILABLE_TOOLS, DISALLOWED_TOOLS } from './sdk-review.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const KEY = 'sk-ant-api03-TESTKEYTESTKEYTESTKEY1234';
const system = { type: 'system', subtype: 'init' };
const reply = (text, extra = {}) => ({ type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: 0.42, duration_ms: 1234, num_turns: 5, ...extra });
const ok = `## Findings\nNone\nverdict: merge\nreviewed sha: ${'a'.repeat(40)}`;

function fakeSdk(messages, { throws } = {}) {
  const calls = [];
  return {
    calls,
    query(params) {
      calls.push(params);
      return (async function* () {
        for (const m of messages) yield m;
        if (throws) throw throws;
      })();
    },
  };
}

async function go(sdk, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-review-'));
  const outputs = path.join(dir, 'gh-output');
  fs.writeFileSync(outputs, '');
  const logs = [];
  const result = await run({
    sdk,
    log: (l) => logs.push(l),
    cwd: dir,
    env: { ANTHROPIC_API_KEY: KEY, PROMPT: `prompt ${KEY}`, MODEL: 'claude-sonnet-5-5', MAX_TURNS: '40', MAX_BUDGET_USD: '1.5', RUNNER_TEMP: dir, GITHUB_OUTPUT: outputs, PATH: process.env.PATH, HOME: '/h', GH_TOKEN: 'ghs_READONLYTOKENVALUE0000000000', PR_REVIEW_OAUTH_TOKEN: 'oauth-secret-value', GITHUB_TOKEN: 'ghs_OTHERTOKENVALUE000000000000', ...env },
  });
  const text = fs.readFileSync(outputs, 'utf8');
  const get = (k) => (new RegExp(`^${k}=(.*)$`, 'm').exec(text) || [])[1];
  const raw = fs.readFileSync(path.join(dir, 'sdk-execution.json'), 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return { result, get, execution: JSON.parse(raw), everything: `${logs.join('\n')}\n${text}\n${raw}` };
}

test('sdk-review: read-only tools, no settings file, the workflow caps, answer and cost in the execution file', async () => {
  const sdk = fakeSdk([system, { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read' }] } }, reply(ok)]);
  const r = await go(sdk);
  const { options, prompt } = sdk.calls[0];
  assert.equal(prompt, `prompt ${KEY}`);
  assert.equal(options.model, 'claude-sonnet-5-5');
  assert.equal(options.maxTurns, 40);
  assert.equal(options.maxBudgetUsd, 1.5);
  assert.deepEqual(options.tools, ['Read', 'Grep', 'Glob'], 'no shell, no edit, no web tool is even offered');
  assert.deepEqual(options.allowedTools, ['Read', 'Grep', 'Glob']);
  for (const t of ['Bash', 'Edit', 'Write', 'WebFetch', 'WebSearch', 'Read(//proc/**)']) assert.ok(options.disallowedTools.includes(t), t);
  assert.equal(options.permissionMode, 'dontAsk', 'anything not allowed is denied');
  assert.deepEqual(options.settingSources, [], 'no settings file of the checkout is loaded');
  assert.deepEqual(AVAILABLE_TOOLS, ALLOWED_TOOLS);
  assert.ok(DISALLOWED_TOOLS.every((t) => !ALLOWED_TOOLS.includes(t)));
  assert.equal(r.result.conclusion, 'success');
  assert.equal(r.get('cost'), '0.42');
  assert.equal(r.get('cause'), '');
  assert.ok(r.get('execution_file').endsWith('sdk-execution.json'));
  assert.equal(r.execution.length, 3);
  assert.match(r.execution[2].result, /^verdict: merge$/m);
});

test('sdk-review: the subprocess gets the key and a minimal environment, no GitHub token', async () => {
  const sdk = fakeSdk([system, reply(ok)]);
  await go(sdk, { CLAUDE_CODE_OAUTH_TOKEN: 'x', ACTIONS_RUNTIME_TOKEN: 'y', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'z' });
  const env = sdk.calls[0].options.env;
  assert.equal(env.ANTHROPIC_API_KEY, KEY);
  assert.equal(env.PATH, process.env.PATH);
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'PR_REVIEW_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ACTIONS_RUNTIME_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'CLAUDE_CODE_ENTRYPOINT']) {
    assert.equal(env[name], undefined, `${name} is not passed down`);
  }
});

for (const [name, failure, cause] of [
  ['credit error', reply('Credit balance is too low', { is_error: true }), 'credit too low'],
  ['billing error code', null, 'credit too low'],
  ['401', reply('Invalid API key', { is_error: true }), 'credential refused (401)'],
  ['429', reply('429 rate limit exceeded', { is_error: true }), 'rate limited (429)'],
  ['spend limit', reply('You have reached your workspace spend limit', { is_error: true }), 'spend limit reached'],
  ['unknown error', reply('boom', { is_error: true }), 'SDK error'],
  ['budget exhausted', reply('', { subtype: 'error_max_budget_usd', is_error: true }), 'budget or turns exhausted'],
  ['turns exhausted', reply('', { subtype: 'error_max_turns', is_error: true }), 'budget or turns exhausted'],
]) {
  test(`sdk-review: ${name} gives the cause "${cause}" and a failure`, async () => {
    const messages = failure ? [system, failure] : [system, { type: 'assistant', error: 'billing_error', message: { content: [] } }, reply('API Error', { is_error: true })];
    const r = await go(fakeSdk(messages));
    assert.equal(r.get('conclusion'), 'failure');
    assert.equal(r.get('cause'), cause);
  });
}

test('sdk-review: an exception is classified, written as an error result, and keeps a cost already reported', async () => {
  for (const [error, cause] of [[new Error('Invalid API key'), 'credential refused (401)'], [new Error('Credit balance is too low'), 'credit too low'], [new Error('spawn ENOENT'), 'SDK error']]) {
    const r = await go(fakeSdk([system], { throws: error }));
    assert.equal(r.get('cause'), cause, error.message);
    assert.equal(r.execution.at(-1).is_error, true);
  }
  const spent = await go(fakeSdk([system, reply(ok)], { throws: new Error('spawn ENOENT') }));
  assert.equal(spent.get('cost'), '0.42');
});

test('sdk-review: no key, no prompt or an invalid cap: no call', async () => {
  const sdk = fakeSdk([system, reply(ok)]);
  assert.equal((await go(sdk, { ANTHROPIC_API_KEY: '' })).get('cause'), 'credential refused (401)');
  for (const bad of [{ PROMPT: '' }, { MODEL: '' }, { MAX_BUDGET_USD: '' }, { MAX_BUDGET_USD: '0' }, { MAX_TURNS: 'abc' }]) {
    assert.equal((await go(sdk, bad)).get('cause'), 'SDK error', JSON.stringify(bad));
  }
  assert.equal(sdk.calls.length, 0);
});

test('sdk-review: no secret in the logs, the outputs or the execution file', async () => {
  const echo = new Error(`request failed for ${KEY} with token ghp_${'a'.repeat(36)}`);
  const r = await go(fakeSdk([system, { type: 'assistant', message: { content: [{ type: 'text', text: `here ${KEY}` }] } }], { throws: echo }));
  assert.doesNotMatch(r.everything, /sk-ant-api03-TESTKEY/);
  assert.doesNotMatch(r.everything, new RegExp(`ghp_${'a'.repeat(36)}`));
  assert.doesNotMatch(r.everything, /oauth-secret-value|READONLYTOKENVALUE|OTHERTOKENVALUE/);
  const success = await go(fakeSdk([system, reply(`${ok}\nkey ${KEY}`)]));
  assert.doesNotMatch(success.everything, /sk-ant-api03-TESTKEY/);
});

test('sdk-review: the SDK is pinned to an exact version with integrity hashes', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.private, true);
  assert.deepEqual(Object.keys(pkg.dependencies), ['@anthropic-ai/claude-agent-sdk']);
  assert.match(pkg.dependencies['@anthropic-ai/claude-agent-sdk'], /^\d+\.\d+\.\d+$/);
  const lock = JSON.parse(fs.readFileSync(path.join(DIR, 'package-lock.json'), 'utf8'));
  assert.equal(lock.name, pkg.name);
  assert.equal(lock.packages['node_modules/@anthropic-ai/claude-agent-sdk'].version, pkg.dependencies['@anthropic-ai/claude-agent-sdk']);
  for (const [name, entry] of Object.entries(lock.packages)) {
    if (!name) continue;
    assert.match(entry.integrity, /^sha512-/, name);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//, name);
  }
});
