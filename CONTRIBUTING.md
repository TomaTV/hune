# Contributing to Hune

Thank you for helping. Hune is pre-alpha and moves quickly, so for anything
larger than a small fix, open an issue first and say what you want to change.

## Language

Code, comments, commits, issues and documentation are in English.

## Building

See [docs/building.md](docs/building.md). Hune never compiles Gecko: it
packages a prebuilt runtime. If a step seems to need a Gecko build, stop and
open an issue.

The `gecko/` folder is the base source tree Hune is built on. Edit as few of
its files as possible, and list each file you touch in
`gecko/hune/TOUCHED.md`. Hune's own code lives in `gecko/hune/` and in
`browser-features/chrome/common/hune-*`.

## Checks before a pull request

From `gecko/`, both must pass:

```
deno run -A hune/check.ts
deno task test:host
```

They also run on every push and pull request. If you change the interface,
run the packaged browser at least once and attach screenshots.

## Commits

- Subject: `area: what changes (#issue)`, imperative, 72 characters at most.
  Usual areas: `sidebar`, `settings`, `newtab`, `import`, `i18n(ko)`, `qa`,
  `installer`, `ci`, `docs`, `site`.
- One logical change per commit. The why goes in the body when it is not
  obvious.
- Cite the issue as `(#n)`, or `Fixes #n` in the last commit of the pull
  request.
- Bring a branch up to date with `git rebase origin/gecko` rather than a
  merge, unless the conflicts are complex. No WIP commits on a shared branch.
- Examples: `i18n(ko): native review of Hune's Korean pages (#58)`,
  `import: show progress per data type (#57)`.

## Rules

- Never commit profile data, cookies, passwords or any file read from a real
  browser profile, not even as a test fixture. Build fixtures by hand.
- Secrets stay on the device: never log them, wipe them after use, delete
  temporary copies. Never commit keys or tokens.
- No upstream product name ("Firefox" and the base tree's own name) visible in the interface, except in the credits
  (`deno run -A hune/strings.ts --check`).
- Original work only: no other product's assets, icons or wallpapers.
- Every screen is designed in day and night; see `.da/README.md`.
- Every performance claim is measured before it is published.
- Add a dependency only if it is well maintained, and say why in the pull
  request.

## Issues and labels

Issues follow a fixed format (Category, Context, What blocks it, To do,
Depends on, Done when, References); the templates provide it. Labels:
`bug`, `feature`, `docs`, `ci`, `privacy`, `performance`, `i18n`, `import`,
`packaging`, `design`, `a11y`, plus a priority `p1` to `p3`.

Issues suited to a first contribution carry **good first issue**; ones where
help is wanted carry **help wanted**. Comment on an issue before starting so
work is not duplicated.

## Conduct and security

Be kind: see [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Report vulnerabilities
privately, as described in [SECURITY.md](SECURITY.md).
