// Reviewer runner of .github/workflows/pr-review.yml, through the official Agent SDK
// (@anthropic-ai/claude-agent-sdk, exact version pinned in this folder's package.json and package-lock.json).
// The reviewer reads files and nothing else: Read, Grep and Glob, no shell, no edit, no network tool, no settings
// file of the checkout, and the system files that hold process environments are denied. The model, the turn cap and
// the budget cap come from the workflow.
// Credential: none in this process or below. The API key stays in key-proxy.mjs (started by the workflow with the
// key on stdin); the reviewer subprocess gets ANTHROPIC_BASE_URL pointing at that proxy on 127.0.0.1 and a
// placeholder key, in a minimal environment (no GitHub token).
// Writes the execution file (JSON array of the SDK messages, read by `pr-risk.mjs verdict`) and the step outputs.
// Every secret-shaped string is scrubbed from everything this script prints or writes.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PLACEHOLDER_KEY } from './key-proxy.mjs';

export const AVAILABLE_TOOLS = ['Read', 'Grep', 'Glob'];
export const ALLOWED_TOOLS = ['Read', 'Grep', 'Glob'];
// Places that can hold credentials, process environments or runner state. The workflow passes the same list to
// the fallback reviewer (claude-code-action); a test keeps the two in step.
export const DENIED_PATHS = [
  '//proc/**', '//sys/**', '//dev/**', '//etc/**', '//run/**', '//root/**', '//var/**', '//home/runner/work/_temp/**',
  '~/.config/**', '~/.ssh/**', '~/.claude/**', '~/.claude.json', '~/.docker/**', '~/.netrc', '~/.npmrc', '~/.gitconfig',
  '~/.git-credentials', '~/.aws/**', '~/.azure/**', '~/runners/**', '~/actions-runner/**',
];
export const DISALLOWED_TOOLS = [
  'Bash', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task', 'Agent',
  ...DENIED_PATHS.map((p) => `Read(${p})`),
];
export const SECRET_SHAPE = /sk-ant-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/g;
// The subprocess gets only what it needs to run: no workflow secret at all.
const CHILD_ENV = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM', 'USER', 'SHELL', 'CI'];
export const CAUSE_PROXY = 'key proxy not running';

export const CAUSE_CREDIT = 'credit too low';
export const CAUSE_401 = 'credential refused (401)';
export const CAUSE_429 = 'rate limited (429)';
export const CAUSE_CAP = 'spend limit reached';
export const CAUSE_LIMITS = 'budget or turns exhausted';
export const CAUSE_SDK = 'SDK error';

export function scrub(text, key) {
  let out = String(text ?? '');
  if (key && key.length >= 8) out = out.split(key).join('[secret]');
  return out.replace(SECRET_SHAPE, '[secret]');
}

// Cause of a failure, from the API error code the SDK reports, the HTTP status and the text of the answer.
export function classify({ text = '', status = null, code = '' } = {}) {
  const t = String(text).toLowerCase();
  if (code === 'billing_error' || /credit balance|balance is too low|insufficient|billing|payment required/.test(t) || status === 402) return CAUSE_CREDIT;
  if (/spend limit|usage limit|workspace|monthly limit|limit reached|reached your/.test(t) && !/rate limit/.test(t)) return CAUSE_CAP;
  if (code === 'authentication_failed' || code === 'oauth_org_not_allowed' || code === 'account_on_hold' || status === 401 || /\b401\b|unauthorized|authentication|invalid x-api-key|invalid api key|permission_error/.test(t)) return CAUSE_401;
  if (code === 'rate_limit' || code === 'overloaded' || status === 429 || /\b429\b|rate limit|overloaded/.test(t)) return CAUSE_429;
  return '';
}

function childEnv(env, baseUrl) {
  const out = {};
  for (const name of CHILD_ENV) if (env[name] !== undefined) out[name] = env[name];
  out.ANTHROPIC_BASE_URL = baseUrl;
  out.ANTHROPIC_API_KEY = PLACEHOLDER_KEY;
  out.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
  return out;
}

// Only a proxy on this machine is accepted: the real key must never be needed below this script.
export const isLocalProxy = (url) => /^http:\/\/127\.0\.0\.1:\d{2,5}\/?$/.test(String(url || ''));

async function loadSdk() {
  return import('@anthropic-ai/claude-agent-sdk');
}

// `sdk` is injectable ({ query }): the tests give a fake. Returns { conclusion, cause, costUsd, executionFile }.
export async function run({ env = process.env, sdk, log = (line) => console.log(line), cwd = process.cwd() } = {}) {
  // A key that reached this process anyway (misconfigured step) is never passed down, and is scrubbed.
  const key = env.ANTHROPIC_API_KEY || '';
  const baseUrl = env.ANTHROPIC_BASE_URL || '';
  const say = (line) => log(scrub(line, key));
  const out = (name, value) => {
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${name}=${scrub(String(value ?? ''), key).replace(/\r?\n/g, ' ')}\n`);
  };
  const dir = env.RUNNER_TEMP || cwd;
  mkdirSync(dir, { recursive: true });
  const executionFile = join(dir, 'sdk-execution.json');
  const messages = [];
  const finish = (conclusion, cause, costUsd = '') => {
    writeFileSync(executionFile, scrub(JSON.stringify(messages), key));
    out('execution_file', executionFile);
    out('conclusion', conclusion);
    out('cause', cause);
    out('cost', costUsd);
    say(`Review through the Agent SDK: ${conclusion}${cause ? ` (${cause})` : ''}${costUsd !== '' ? `, cost ${costUsd} USD` : ''}`);
    return { conclusion, cause, costUsd, executionFile };
  };
  const prompt = env.PROMPT || '';
  const model = env.MODEL || '';
  const maxTurns = Number(env.MAX_TURNS || 40);
  const maxBudgetUsd = Number(env.MAX_BUDGET_USD);
  if (!isLocalProxy(baseUrl)) {
    messages.push({ type: 'result', subtype: 'error_during_execution', is_error: true, result: CAUSE_PROXY });
    return finish('failure', CAUSE_PROXY);
  }
  if (!prompt || !model || !Number.isFinite(maxBudgetUsd) || maxBudgetUsd <= 0 || !Number.isInteger(maxTurns) || maxTurns < 1) {
    messages.push({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'invalid prompt, model, turn cap or budget cap' });
    return finish('failure', CAUSE_SDK);
  }
  say(`Review: model ${model}, at most ${maxTurns} turns and ${maxBudgetUsd} USD`);
  let api = sdk;
  try {
    api ||= await loadSdk();
    const q = api.query({
      prompt,
      options: {
        model,
        maxTurns,
        maxBudgetUsd,
        cwd,
        tools: AVAILABLE_TOOLS,
        allowedTools: ALLOWED_TOOLS,
        disallowedTools: DISALLOWED_TOOLS,
        permissionMode: 'dontAsk',
        settingSources: [],
        persistSession: false,
        systemPrompt: { type: 'preset', preset: 'claude_code' },
        env: childEnv(env, baseUrl),
      },
    });
    for await (const message of q) messages.push(message);
  } catch (error) {
    const text = scrub(error && error.message ? error.message : error, key).slice(0, 500);
    // The SDK can throw after a result that carries its cost: that spend counts in the daily cap.
    const spent = [...messages].reverse().find((m) => m && m.type === 'result' && typeof m.total_cost_usd === 'number');
    messages.push({ type: 'result', subtype: 'error_during_execution', is_error: true, result: text });
    say(`Agent SDK error: ${text}`);
    return finish('failure', classify({ text, status: error && error.status, code: error && error.code }) || CAUSE_SDK, spent ? spent.total_cost_usd : '');
  }
  const result = [...messages].reverse().find((m) => m && m.type === 'result');
  if (!result) {
    messages.push({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'no result from the SDK' });
    return finish('failure', CAUSE_SDK);
  }
  const cost = typeof result.total_cost_usd === 'number' ? result.total_cost_usd : '';
  if (result.subtype === 'error_max_turns' || result.subtype === 'error_max_budget_usd') return finish('failure', CAUSE_LIMITS, cost);
  if (result.is_error || result.subtype !== 'success') {
    const code = [...messages].reverse().find((m) => m && m.type === 'assistant' && m.error)?.error || '';
    const text = String(result.result || '');
    return finish('failure', classify({ text, status: result.api_error_status, code }) || CAUSE_SDK, cost);
  }
  return finish('success', '', cost);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  run().then((r) => { process.exitCode = r.conclusion === 'success' ? 0 : 1; }, () => { process.exitCode = 1; });
}
