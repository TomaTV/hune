# Upstream: Floorp

Hune's Gecko build starts from [Floorp](https://github.com/Floorp-Projects/Floorp)
(MPL-2.0), imported as a plain copy (no submodule, no `.git`).

| Field | Value |
| --- | --- |
| Repository | https://github.com/Floorp-Projects/Floorp |
| Tag | `v12.21.4` |
| Commit | `e35f2466d8b513cdce47c50d10a1672441ff4679` (2026-12-02) |
| Imported into `gecko/` by | commit `e85eb74` on branch `gecko` |
| Runtime (prebuilt Firefox) | `Floorp-Projects/Floorp-Runtime`, release `daily-1188`, Firefox 161.0, build `20261124142337` (see `floorp-runtime.lock.json`) |

## What is not in the copy

- `.git` and the submodule `browser-features/modules/modules/os-server/_os-plugin`
  (Floorp OS plugin, not used by Hune).
- Files matched by the root `.gitignore` of `hune` (`.vscode/`, `*.log`) and by
  Floorp's own `.gitignore` (`*.zip`: two QA evidence archives under `docs/`).

## Where Hune's changes live

To keep upstream merges small, Hune's own work lives in `gecko/hune/`
(packaging, branding, prefs, policies, theme) and touches Floorp files only
where a hook is needed. Every Floorp file Hune edits is listed in
`gecko/hune/TOUCHED.md`.

## Updating to a new Floorp release

The scripted procedure is in `docs/upstream.md` (milestone G14). In short:

1. `deno run -A hune/upstream.ts --tag vX.Y.Z` fetches the new tag into a
   scratch directory and writes a three-way diff: old upstream → new upstream,
   applied on top of `gecko/`.
2. Resolve the conflicts listed by the script (they can only be in the files of
   `hune/TOUCHED.md`, everything else is a straight upstream copy).
3. Update the table above, rebuild (`deno task feles-build build --phase before-mach`),
   run the smoke test (`deno run -A hune/smoke.ts`), commit.
