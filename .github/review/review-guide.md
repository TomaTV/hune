# Hune PR review guide

The rules the automatic reviewer applies to every pull request
(`.github/workflows/pr-review.yml`). The reviewer is read-only: it finds, it
does not fix. Every finding carries evidence; a hunch goes to the questions,
never to the findings. The workflow always reads this file from its own
commit, never from the pull request.

Project rules live in `AGENTS.md` (root) and `gecko/AGENTS.md`; this guide
says what to look for in a diff.

## Scope and conformity

- The change does what the title and description say, and nothing else: no
  unrelated file, no drive-by refactor, no stray `.md` file.
- Code, comments, commit messages and documentation are in English.
- Floorp's files are edited as little as possible: every file of the base
  tree (`gecko/` outside `gecko/hune/` and `browser-features/chrome/common/hune-*`)
  that the PR changes is listed in `gecko/hune/TOUCHED.md`; a missing entry
  is a finding.
- Nothing compiles Gecko; a step that would need it is stopped and written
  down, not worked around.
- The PR template's checks (`deno run -A hune/check.ts`, `deno task test:host`)
  are claimed only with evidence; a box ticked without it is a finding.

## Tests

- Lying test: missing assertion, skipped test, mock hiding the real logic,
  expected value copied from the code's output.
- Tautological test: compares a value with itself or with the same formula.
- Test removed or weakened: the PR must say why, otherwise Important.
- New behaviour with no test and no reproducible command: a finding.
- Feature tests run inside the browser (`gecko/browser-features/chrome/test/utils/test_harness.ts`);
  Hune's tool tests are Deno tests next to the tools (`gecko/hune/*_test.ts`).

## Workarounds

- Disabled check, empty `catch`, hard-coded value to pass, a lint or type
  error silenced, a hook or validator bypassed. A stop beats a workaround.

## Secrets, import code and profile data

- No secret, token or key in code, logs, fixtures or commits.
- Import code (Firefox and Chromium profiles, passwords, cookies) keeps
  secrets on the device, never logs them, wipes them from memory after use
  and deletes temporary copies. Check every new `console.*` and error path.
- No file read from a real browser profile, even as a test fixture:
  fixtures are built by hand.
- Paths from outside are sanitized; no shell command built from input.

## Privacy

- Every pref in `gecko/hune/prefs/*.js` carries its reason in a comment.
- No telemetry, crash reporting, studies or remote experiments turned back
  on; tracking protection and ad blocking stay on by default.
- A new network address in shipped code (prefs, chrome, pages, features) is
  justified: who is contacted, when, with what data. Plain `http://` and dev
  addresses (`localhost`, `127.0.0.1`, Vite ports 5173-5186) never ship.

## Updates, signing and packaging

- Releases are signed manifests (Ed25519, `gecko/docs/releases.md`); a
  change that weakens a signature, hash or pin check is Blocking.
- Pinned runtime and language packs keep their sha256
  (`gecko/floorp-runtime.lock.json`, `gecko/hune/langpacks.lock.json`).
- Installer and packaging changes keep working on Windows (the primary
  platform).

## CI and workflows

- Actions pinned to a version or commit, minimal `permissions`, secrets
  only in the steps that need them.
- No workflow that runs pull request code with secrets
  (`pull_request_target` or `workflow_run` checking out the PR head).
- Untrusted text (PR title, body, branch name) passed through `env:`,
  never interpolated with `${{ }}` inside `run:`.

## Interface and strings

- No "Floorp", "Firefox", "Mozilla" or "Ablaze" visible in the interface,
  except in the credits (`gecko/hune/strings.ts --check`).
- Colours, type, radii and motion come from the design tokens
  (`.da/tokens.css`); day and night are both handled. A visual change
  shows day and night screenshots in the PR.

## Translations

The maintainers cannot read every language: the reviewer is the main check.

- Same keys as the English source, nothing added or dropped.
- Placeholders (`{{name}}`, `%s`, `$1`, HTML tags, Fluent variables) kept
  exactly; plural forms right for the language.
- Meaning matches the English string; no machine-translation artefacts, no
  English left by mistake, no offensive or off-topic text, no added link or
  address.
- Product names: "Hune" stays "Hune"; no upstream name (see above).

## Dependencies

- A dependency added or bumped has its reason written down (name, version,
  why, alternative without a dependency). Versions are pinned; no
  unexpected install script.

## Maintenance

- Dead code, a duplicate of an existing helper, an abstraction for a single
  use, a useless comment.

## Reading

- The diff alone is not enough: read every changed code, test or workflow
  file in full (the head version), then search (Grep) the base tree for
  callers the PR does not change, twin patterns (same name, same format,
  same exit code elsewhere) and the tests that cover the code.
- Before reading the PR description, write 2 to 4 hypotheses (what must be
  true, where it would break), then check them. An author's claim is a
  lead, not evidence.

## Human review criteria

The workflow never merges. A PR that touches one of these gets
`human-review` at best, whatever the findings (the deterministic list is in
`.github/review/pr-risk.mjs`):

- import code, passwords, cookies or secrets; encryption rules
  (`.gitattributes`, `.private/`);
- privacy defaults: prefs, policies, tracking protection, ad blocking;
- updates, release signing, pinned runtime;
- installer, packaging or native code;
- CI, this review workflow, permissions or secrets (`.github/`);
- agent instructions or configuration (`CLAUDE.md`, `AGENTS.md`, `.claude/`,
  `.agents/`, `.mcp.json`): coding agents read them, so they are a prompt
  injection target;
- dependencies;
- a test removed or weakened;
- a network address added to shipped code;
- an upstream name in visible strings;
- the public site (`site/`, outside its `.md` files);
- the licence or legal notices.

Markdown documentation needs no human review and no model review.

## Report

In this order, with no summary of the diff and no compliments:

1. **Read and not read**: files read in full, searches made, what was not
   read and why, then a Twins table (behaviour change, pattern searched,
   occurrences the PR leaves unchanged, consistent or not).
2. **Findings**: a table with severity, `path:line`, failure scenario
   (input, then wrong result), evidence (excerpt) and the fix in one
   sentence. Only what was checked in the code.
   - Blocking: breaks a stated goal, security or privacy hole, data loss.
   - Important: likely bug, weak test, scope drift, unproven claim.
   - Minor: readability, naming. Five lines at most.
3. **Questions for the maintainer**: product decision, trade-off,
   something impossible to check read-only; one closed question per line,
   with the files to look at.
4. **Hypotheses held**: one line each (`holds: path:line`).
5. **Conformity**: scope, PR checklist, human review criteria touched.

Then exactly these two last lines:

```text
verdict: <merge|human-review|fix>
reviewed sha: <full head sha>
```

`merge`: no Blocking or Important finding and no human review criterion.
`human-review`: a criterion is touched, or a doubt the reviewer cannot lift.
`fix`: findings to correct.

## Follow-up rounds

On a new push the reviewer reads the delta since the last reviewed commit,
starting with the previous findings (fixed, partly fixed, still there, with
evidence). A finding already lifted does not come back without a new fact.

## Growing this guide

A rule enters when a real failure justifies it: one line, checkable, no
duplicate, with the PR or issue it comes from.
