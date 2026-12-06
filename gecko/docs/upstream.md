# Upstream tracking and security releases

Hune on Gecko is three layers, each with its own upstream:

| Layer | Upstream | Pinned in |
| --- | --- | --- |
| Firefox runtime (Gecko, prebuilt) | Firefox, built by Floorp-Runtime | `floorp-runtime.lock.json` (Floorp's file) |
| Floorp's tree (UI, modules, patches) | `Floorp-Projects/Floorp` | `hune/upstream.json` |
| Hune's layer | this repository | `hune/`, `browser-features/chrome/common/hune-*`, edits in `hune/TOUCHED.md` |

Hune never compiles Gecko. The runtime moves when Floorp locks a newer
Floorp-Runtime build, which Hune gets by moving to that Floorp release.

## Check (any time, a few seconds)

```
deno run -A hune/upstream.ts status
```

It needs only `git` (it reads tags with `git ls-remote`; no GitHub API, no
token). It prints the pinned Floorp release against the latest, the locked
runtime against Floorp-Runtime's newest build, and the runtime's Firefox
version against Firefox's latest release tag
(`FIREFOX_<version>_RELEASE` in `mozilla-firefox/firefox`). Exit code 10
means Firefox has shipped a release newer than Hune's runtime.

Firefox ships security fixes as releases (dot releases between the
four-weekly majors), so **exit 10 is the security signal**. Then:

1. Read Mozilla's advisory for that version
   (mozilla.org/security/advisories). If it fixes nothing rated high or
   critical, note it in `JOURNAL.md` and wait for the next Floorp release.
2. Otherwise look for a Floorp release that locks a runtime with that
   Firefox version (`status` shows Floorp-Runtime's newest build; its
   `windows-x86_64-application-ini.zip` asset gives its Firefox version).
   If one exists, update to it (next section).
3. If Floorp has not built it yet, Hune cannot ship the fix without
   compiling Gecko. Say so in the release notes and in `HANDOFF.md`; do not
   relock the runtime to an unreleased Floorp build without testing
   Floorp's runtime patches against it (`tools/patches`).

## Update to a new Floorp release

```
deno run -A hune/upstream.ts update v12.22.0            # dry run, writes nothing
deno run -A hune/upstream.ts update v12.22.0 --write    # applies it
```

The tool shallow-clones the pinned Floorp release and the new one into
`_dist/upstream/` and compares, file by file, the old release (base), the
working tree (Hune) and the new release (upstream):

| Result | Meaning | What `--write` does |
| --- | --- | --- |
| unchanged | upstream did not change it | nothing |
| take | only upstream changed it | writes upstream's version |
| delete | upstream removed a file Hune never touched | removes it |
| keep | Hune's version already equals upstream's | nothing |
| merged | both changed it, `git merge-file` merged cleanly | writes the merge |
| conflict | both changed it and the merge failed, binary files, or added/deleted on one side | writes conflict markers (text) or leaves Hune's file; listed |

Paths that Hune's git ignores (Floorp's QA logs, editor settings) are
skipped. Hune's own files are never touched because they are not in
Floorp's tree.

After `--write`, on the `gecko` branch:

1. Resolve the listed conflicts (`<<<<<<< hune` markers). The usual ones
   are the files in `hune/TOUCHED.md` and the locale files renamed by
   `hune/strings.ts`.
2. `deno run -A hune/strings.ts` then `--check`: new Floorp strings get
   Hune's name.
   Then `deno run -A hune/rename.ts --check` (`--apply` first if it lists renamed
   prefs that are back): new Floorp prefs and log prefixes get Hune's name
   (`docs/rename.md`).
3. `deno install`, `deno run -A hune/check.ts`, `deno task test:host`.
4. `deno run -A hune/package.ts --target linux`: the log must show every
   `[hune] runtime fix` applied (or say why one was skipped) and the
   Floorp runtime patches checked.
5. `deno run -A hune/session-smoke.ts`, `deno run -A hune/smoke.ts`,
   `deno run -A hune/prefcheck.ts` against the running build, and
   `hune/strings.ts --check`.
6. Commit with the new `hune/upstream.json`, log it in `JOURNAL.md`, then
   one Windows CI run.

## Runtime fixes

`hune/apply.ts` `RUNTIME_FIXES` holds exact-text fixes to the runtime's
JavaScript (today: a Firefox 161 policies bug in `ServiceRequest.sys.mjs`).
After a runtime change the package log says `runtime fix skipped, text not
found` when upstream changed that code: check whether upstream fixed the
bug, and remove the entry if so.

## Scheduled watch

`.github/workflows/upstream-watch.yml` runs `hune/upstream.ts status --json`
every 6 hours on the default branch (Linux, about a minute; also by hand:
`gh workflow run upstream-watch.yml`):

- **One issue**, labelled `upstream`: `security: Firefox X is out, Hune's
  runtime is Firefox Y` when Firefox is ahead of the runtime (exit 10, the
  security signal), otherwise `upstream: Floorp X is out` when only Floorp
  moved. When the news changes the issue is retitled and commented (a
  notification); when Hune is up to date it is closed. Its body holds the
  three steps of "Check" above.
- **One pull request per Floorp release**: when Floorp published a release
  newer than the pin, `upstream.ts update <tag> --write` runs on a branch
  `upstream/floorp-<tag>` and a pull request `upstream: Floorp <tag>` is
  opened, a draft when files conflict (markers written, listed); never
  twice, even when the first was closed (`gh pr list --state all`). The
  steps after `--write` above stay with a person, then a patch release
  (`docs/releases.md`), a security release when the Firefox runtime moved
  (100 % at once).

Pull requests opened with the workflow's own token start no checks; see
`docs/releases.md`, "Setup", for `HUNE_BOT_TOKEN`.
