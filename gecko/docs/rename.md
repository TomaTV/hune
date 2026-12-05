# Floorp's names, renamed

What a curious user can read without opening the source (`about:config`,
the browser console, the profile folder) says Hune, not Floorp. The table is
`hune/rename.json`; `hune/rename.ts` applies it (`--apply`, idempotent) and
checks it (`--check`, part of `hune/check.ts`).

## Renamed

| What | From | To | Where it shows |
| --- | --- | --- | --- |
| Prefs | 137 names `floorp.*` (`prefs` in `rename.json`), and the prefixes `floorp.releaseNotes`, `floorp.panelSidebar`, `floorp.experiments` | `hune.*` | `about:config` / `hune://config` |
| Synced pref | `services.sync.prefs.sync.floorp.*` | `services.sync.prefs.sync.hune.*` | `about:config` |
| Debug pref | `extensions.floorp.debug` | `extensions.hune.debug` | `about:config` |
| Log messages | strings starting with `[Floorp`, `[Noraneko`, `[noraneko]`, `Floorp Hub:` (`logPrefixes`) | `[Hune`, `[hune]`, `Hune Hub:` | browser console (Ctrl+Shift+J) |
| Profile files | `floorp-remote-notifications-cache-v1.json`, `floorp-workspaces-sync-v2.json`, `floorp-workspaces-sync.json`, `floorp-workspace-container-bindings.json`, `floorp-workspaces-migration.json`, folder `floorp-os` | the same with `hune-` | the profile folder |

None of Floorp's prefs has a Hune twin already, so nothing had to be merged
into `hune/prefs/hune.js`; its own `floorp.*` lines were renamed in place.

The sources follow the table: `browser-features/`, `bridge/`, `libs/`,
`static/`, `hune/`, `tools/`, `.agents/` and `docs/` (not `docs/qa/`, not
`tools/qa3/`, not `JOURNAL.md`, which is history).

### The runtime's patches

`tools/patches/*.patch` patch the Firefox runtime's own JavaScript, and a few
of them read Floorp's prefs (`floorp.workspaces.enabled`,
`floorp.workspaces.v4.store`, `floorp.releaseNotes.*`, ...). The patch files
stay as Floorp wrote them, so a Floorp update never conflicts with them.
`hune/package.ts` renames the prefs in the files they touch, right after they
apply (`rewriteRuntime` in `hune/rename.ts`). A patch the runtime already
carries is handled the same way: the file is rewritten whichever way the
patch got there.

### Profiles made before the rename

`hune/chrome/modules/HunePrefMigration.sys.mjs` runs first in
`NoranekoStartup.sys.mts`, before any feature reads a pref or a file:

- every user value of a `floorp.*` pref (and of its synced and
  `extensions.floorp.*` forms) is copied to its `hune.*` name, then the old
  pref is cleared; a value the user already set under the new name wins;
- the files and the folder of the profile listed above are renamed, unless
  the new name already exists.

It is safe to run on every start: with nothing left under the old names it
does nothing. Tests: `hune/pref_migration_test.ts` (`CA-02 : ...`).

## Kept, and why

- **Licence notices and credits.** No licence notice or copyright line of a
  Floorp or Firefox file is touched, and the About dialog, `THIRD-PARTY-NOTICES.md`
  and the READMEs keep naming Floorp and Firefox (MPL-2.0). `rename.ts` only
  rewrites strings that match the table.
- **Internal identifiers** that nobody sees: classes, `NR*` actors, Deno
  modules, source folders and file names, `resource://noraneko/`, the
  `floorp-*` command ids, the `floorpWorkspaceId` tab attribute, the sync
  collection names (`floorp-workspaces...`, a protocol name), the macOS
  `Floorp Apps` folder and `floorp.json` marker, the `.patch` files.
- **Menu item ids, observer topics and session keys** named `floorp.*`
  (`floorp.workspaces.delete`, `floorp.workspaces.changed`,
  `floorp.splitViewGroupId`, ...). They are not prefs; the `kept` list in
  `rename.json` gives each reason. The session keys are written by a runtime
  patch into saved sessions, and renaming them would drop split views from
  existing sessions.
- **Floorp's domains** (`floorp.app`, ...): upstream links, and the host the
  QA tools check.
- **`nora.*` and `noraneko.*` prefs** (`nora.startup.mode`,
  `noraneko.features.enabled`, `noraneko.downloadbar.enable`, ...). They are
  bootstrap prefs shared with the runtime patches in `.github/patches/`
  (Floorp's own CI, not Hune's). Not done: see the open question below.

### Open: visible internal addresses

`about:hub` and `chrome://noraneko-settings/` (the pages of Floorp's hub)
appear in the address bar and the history when someone opens them.
`about:hub` is an about-module of the prebuilt runtime (native code), so it
cannot be renamed without compiling Gecko; `chrome://noraneko-*` is the name
of the chrome package that the packaged runtime's `about:hub` redirects to.
Neither is renamed. Hune's own pages (`hune://settings`, `hune://newtab`,
`hune://welcome`, `hune://config`) are what a user reaches in daily use.

## After a Floorp merge

`hune/upstream.ts update` renames Floorp's old and new releases with the
table before it compares them with Hune's files, so a merge only lists what
Floorp really changed. Then:

1. `deno run -A hune/rename.ts --check`. It fails when
   - a renamed pref is back under its old name: run
     `deno run -A hune/rename.ts --apply`;
   - a `floorp.*` name is in neither `prefs` nor `kept` (a new Floorp pref, or
     a new menu id): decide which it is and add it to `hune/rename.json`; then
     `--apply`;
   - a string starts with a Floorp or Noraneko log prefix: `--apply`.
2. `hune/pref_migration_test.ts` takes the table into account: a new pref needs
   no change there.
3. A new Floorp runtime patch that reads a `floorp.*` pref needs nothing:
   `package.ts` renames it after the patch applies.
4. A new profile file named after Floorp: add it to `FILE_MOVES` in
   `hune/chrome/modules/HunePrefMigrationCore.mjs` and rename it in the source.
