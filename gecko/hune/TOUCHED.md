# Floorp files changed by Hune

Everything else under `gecko/` is a straight copy of upstream (see
`UPSTREAM.md`). Hune's own code lives in `gecko/hune/`. When moving to a new
Floorp release, these are the only files that can conflict.

| File | Why | Milestone |
| --- | --- | --- |
| `browser-features/modules/modules/experiments/Experiments.sys.mts` | No remote experiments manifest | G2 |
| `i18n/{en-US,en-GB,fr-FR}/browser-chrome.json`, hub locales | "Workspace" → "Space" / "espace" in values | G10 |
| `browser-features/modules/modules/BrowserGlue.sys.mts` | `NRAboutPreferences` actor matches `about:preferences*` only, not Hune's about:settings | G9 |
| `browser-features/pages-settings/src/lib/i18n/locales/{en-US,en-GB,fr-FR}.json` | Hub entry "Firefox Settings" renamed "All settings" / "Tous les paramètres" | G9 |
| `browser-features/pages-settings/src/App.tsx`, `components/app-sidebar.tsx`, `lib/search/index.tsx` | Floorp's About and Updates pages out of the hub (sidebar, search, routes → home): they described Floorp; Hune's About is in about:settings and the About dialog | Names |
| `browser-features/pages-settings/src/app/accounts/page.tsx` | Mozilla account card out of the hub (Firefox accounts are off by policy); `components/Accounts.tsx` left unused | Names |
| `browser-features/modules/modules/NoranekoStartup.sys.mts` | No Floorp release notes tab (G2); Hune new tab page as about:newtab and about:home, Floorp's new tab and welcome pages no longer packaged (G4); Hune onboarding as about:welcome (G8); Hune settings as about:settings (G9) | G2, G4, G8, G9 |
| `browser-features/modules/modules/i18n/I18n-Utils.sys.mts` | No language pack download and install at startup (languages are built in); the getter it used removed | Languages |
| `browser-features/modules/modules/NoranekoStartup.sys.mts` | Imports `resource://hune-modules/HuneLanguages.sys.mjs` first, so the built-in languages are registered before the first window | Languages |
| `deno.json`, `deno.lock` | `@fluent/syntax` 0.19.0 (Mozilla's Fluent parser, Apache-2.0) for `hune/locales.ts`: edits stay inside message text, files are never re-serialised | Languages |
| `browser-features/chrome/common/panel-sidebar/utils/favicon-getter.ts` | Favicons from the local cache, not Google | G2 |
| `browser-features/chrome/common/panel-sidebar/utils/default-prerf.ts` | No Google Translate / Floorp docs default panels | G2 |
| `browser-features/pages-newtab/src/components/TopSites/TopSiteTile.tsx` | Favicons from the local cache, not Google | G2 |
| All locale JSON under `i18n/*/` and `browser-features/pages-*/src/lib/i18n/locales/` | "Floorp" and "Firefox" (the browser itself) → "Hune" in visible strings, About dialog credits line; rewritten only by `hune/strings.ts` (rerun after an upstream update instead of merging) | G1, Names |
| `browser-features/pages-*/src/lib/i18n/i18n.ts`, `browser-features/pages-*/index.html` | `productName` default and page titles; also rewritten by `hune/strings.ts` | G1 |
| `browser-features/pages-aboutDialog/src/AboutDialog.tsx` | Name, Hune links, Floorp community/sponsor/terms links removed | G1 |
| `browser-features/pages-welcome/src/app/whatsnew/page.tsx` | Default title | G1 |
| `libs/ui/assets/Floorp_Logo_B_{Light,Dark}.svg`, `libs/ui/brand.tsx` | Hune mark and wordmark (file names kept so no import changes) | G1 |
| `browser-features/pages-{settings,newtab}/src/assets/favicon/favicon.svg` | Hune icon | G1 |
| `browser-features/chrome/common/modal-parent/components/browser.tsx` | Modal browser remote only in dev: in production its chrome:// page runs in the parent, and the throwaway web process the remote browser started kept Gecko's script cache from being written (`docs/light.md`, start) | Start time |
| `browser-features/modules/modules/BrowserGlue.sys.mts` (end of file) | Actors trimmed to what Hune uses: `NRProgressiveWebApp` and `NRWebPanelClipboard` (every frame, features out of the bundle) not registered; `NRWebScraper` registered only with Floorp OS (`registerFloorpOSActors`); hub-only actors match `about:hub*` instead of `about:*`; Floorp new tab and welcome actors no longer match `about:*` (`docs/light.md`, Floorp modules) | Start time, memory |
| `browser-features/modules/modules/NoranekoStartup.sys.mts` | Floorp OS (`OSGlue`, `os-server`, `OSAutomotor-manager`, `NRWebScraper`) loaded only in a profile where `hune.os.enabled` or `hune.mcp.enabled` was set; Floorp's announcements feed not loaded while off | Start time, memory |
| `browser-features/chrome/common/command-palette/service.ts` | Command catalogue for the settings page cached at idle, not during window startup | Start time |
| `browser-features/modules/actors/test/JSWindowActorRemoteType.test.mts` | Expected actor list without the three actors above | Start time, memory |

Added by Hune (new files, no merge conflict possible):

| Path | What | Milestone |
| --- | --- | --- |
| `browser-features/chrome/common/hune-theme/` | Loads the theme, day/night/system (switch in the main menu), compact mode (Ctrl+Shift+S) | G4, G5 |
| `hune/chrome/theme/hune.css` | Browser chrome theme (tokens → Firefox variables, layout) | G4, G5 |
| `hune/chrome/theme/pages.css` | Hune colours for Floorp's pages (settings hub, welcome) and Firefox's (config, preferences, add-ons, passwords, downloads, errors) | G4, G9 |
| `hune/chrome/pages/newtab.*` | Hune new tab page | G4 |
| `hune/chrome/pages/welcome.*` | Onboarding (about:welcome) | G8 |
| `hune/chrome/pages/settings.*` | Settings (about:settings) | G9 |
| `browser-features/chrome/common/hune-spaces/` | Spaces switcher at the bottom of the sidebar, onboarding spaces setup | G6, G8 |
| `browser-features/chrome/common/hune-pages/` | `hune://name` in the address bar → `about:name`; Menu > Settings → about:settings | G9 |
| `hune/chrome/pages/i18n.js`, `hune-theme/locale.ts` | Hune's own words in the menus' language (`intl.locale.requested`; `hune.locale` removed) | G10, Languages |
| `hune/branding/illustration.svg`, `about-background.*` | Replace Firefox's mascot drawings and Floorp's About photo | G10 |
| `hune/prefcheck.ts` | Checks every `hune.js` default in the running browser | G9 |
| `hune/chrome/fonts/` | Red Hat Display, Instrument Serif italic (OFL) | G4 |
| `browser-features/chrome/common/hune-mods/` | Mods: settings page events → Floorp's user CSS loader, synchronous toggle | G12 |
| `hune/chrome/mods/`, `hune/chrome/hune.manifest` | Three original mods and their gallery (`chrome://hune-mods/`) | G12 |
| `hune/apply.ts` `RUNTIME_FIXES` | Exact-text fix in the runtime's `modules/ServiceRequest.sys.mjs` (Firefox 161 policies bug) | G13 |
| `hune/check.ts`, `hune/features_test.ts`, `hune/session-smoke.ts` | Checks of Hune's TypeScript; session smoke test | G13 |
| `hune/upstream.ts`, `hune/upstream.json`, `docs/upstream.md` | Upstream tracking: pinned Floorp release, security check, three-way update | G14 |
| `browser-features/modules/modules/NoranekoStartup.sys.mts` | Also registers `about:history` and `about:bookmarks`; `about:usage` (memory page) | UI pass, daily features |
| `hune/chrome/pages/{library,history,bookmarks}.*` | Hune's history and bookmarks pages | UI pass |
| `browser-features/chrome/common/hune-{launcher,tabs,privacy,glance,split,menus}/`, `hune-theme/topbar.ts`, `hune-spaces/snapshots.ts` | Hune's features: Ctrl+T launcher, tabs, privacy tools, Glance, split pane buttons, menus, URL bar placement, space snapshots | Daily features |
| `hune/chrome/actors/`, `hune/chrome/hune.manifest` (`resource hune-actors`) | Glance actor pair | Daily features |
| `hune/chrome/theme/cookies.css` | Cookie banners hidden on web pages | Daily features |
| `hune/chrome/pages/{newtab,usage}.*` | New tab page rewritten; memory page | Daily features |
| `browser-features/chrome/common/hune-theme/appmenu.ts`, `layout.ts` (`LAYOUT_VERSION` 3, `plainPlaceholder`) | One menu: theme, memory, zoom in the main menu; top bar emptied; plain address placeholder | Review fixes |
| `hune/branding/locale/brand.ftl` | Hune's names; the Firefox feature names said plainly ("Suggestions"…) moved to `terms.json` | Review fixes, Languages |
| `hune/langpacks.ts`, `hune/langpacks.lock.json` | 11 Mozilla language packs of Firefox 161.0 (sha256-pinned) unpacked into the package as built-in languages | Languages |
| `hune/locales.ts`, `hune/locales_test.ts`, `hune/branding/locale/terms.json` | Hune's names in every built-in language; "Firefox"/"Mozilla" kept as written despite the runtime's Fluent rewrite; error messages say Hune | Languages |
| `hune/chrome/modules/HuneLanguages.sys.mjs`, `hune/chrome/hune.manifest` (`resource hune-modules`) | Registers the built-in languages on Windows, where the runtime cannot read `res/multilocale.txt`; the language switch shared by the onboarding and settings (request, restart) | Languages |
| `hune/locales.ts` (`NAMED`, `HIDDEN_FILES`), `hune/strings.ts` | Each Firefox/Mozilla left in Mozilla's language files renamed, emptied, kept (short whitelist with reasons) or marked hidden; `--check` fails on any other visible Firefox, Mozilla, Floorp or Ablaze | Names |
| `hune/apply.ts` `editVersionInfo` | Windows properties of every `.exe`: company Flukx Studio, product Hune, no trademark line (resource rewritten in place, never grown) | Names |
| `browser-features/chrome/common/hune-{zoom,copy,site}/`, `hune-spaces/{looks,dialog}.ts`, `hune-theme/layout.ts` (Earlier fold) | Zoom at the pointer, copy button, site panel section, space looks and card, Earlier fold | Big pass |
| `hune/chrome/pages/{import.js,import.css,base.css}`, `newtab.*` rewritten, `backgrounds/dunes-{day,night}.webp`, `hune/art/dunes.py` | Importer, shared page styles, new tab with Hune's own dune pictures (rendered by a dev script) | Big pass |
| `hune/chrome/theme/reader.css` | Reader view in Hune's colours | Big pass |

| `browser-features/chrome/common/mod.ts` | 26 Floorp features left out of the bundle (unused by Hune or done another way); their folders stay because kept features import modules from them | Removal pass |

In the packaged runtime (not Floorp's source; done by `hune/apply.ts`
at every package):

| What | Why | Milestone |
| --- | --- | --- |
| `browser/defaults/preferences/firefox.js` → `hune.js`, `firefox-branding.js` → `hune-branding.js` (source `hune/branding/locale/hune-branding.js`), `firefox.VisualElementsManifest.xml` → `hune.VisualElementsManifest.xml` | No Firefox or Floorp file name in the install folder; Gecko reads every `*.js` there whatever its name, in the same order as before | Install folder |
| `updater.exe`, `updater.ini`, `update-settings.ini`, `precomplete`, `removed-files`, `pingsender.exe`, `default-browser-agent.exe`, `browser/confused_fox.pdf` removed (`UNUSED_FILES`, each with its reason) | Unused: updates, telemetry and the default browser agent are off by policy; the PDF only served an "Open with" fallback now off | Install folder |
| `application.ini` says Hune (not read at start) | What people see when they open it | Install folder |
| `hune/modules/HuneBuild.mjs` written from `hune/version.json` and `hune/release-public-key.txt` | Version and release key for the updater | Updates |
| With `package.ts --packs` only (`hune/packs.ts`): `dxcompiler.dll`, `onnxruntime.dll`, `mozinference.dll` taken out into `_dist/hune-package/packs/<sha256>.dll`; `hune-packs.txt` added next to `hune.exe`; their size and SHA-256 in `HuneBuild.mjs` (`PACKS`) | Optional packs fetched at the first start, or by the setup for all users (`docs/light.md`); the default package is full | Optional packs |

Renamed by `hune/rename.ts` from `hune/rename.json` (`docs/rename.md`): the `floorp.*` prefs
become `hune.*`, and log messages starting `[Hune` / `[Hune` become `[Hune`. Files touched, by group:

| Files | What changed | Milestone |
| --- | --- | --- |
| `browser-features/**` (chrome features, modules, actors, pages, tests) | `floorp.*` pref names, log prefixes | Rename |
| `browser-features/modules/modules/{remote-notifications,workspaces,os-automotor}/*` | profile file and folder names `floorp-*` become `hune-*` | Rename |
| `browser-features/modules/modules/NoranekoStartup.sys.mts` | runs the pref and profile file migration first | Rename |
| `bridge/startup/src/*`, `libs/pwa/*`, `libs/shared/*`, `static/gecko/pref/*` | pref names, log prefixes | Rename |
| `tools/**`, `.agents/qa/**` | pref names in the tools that drive the browser and in its host tests | Rename |
| `docs/**` | pref names in the documents | Rename |
| `hune/package.ts`, `hune/upstream.ts`, `hune/check.ts` | runtime patches' prefs renamed after they apply; Floorp's releases renamed before a merge; `rename.ts --check` and its tests in `check.ts` | Rename |

Added by Hune for updates and the install folder:

| Path | What | Milestone |
| --- | --- | --- |
| `hune/chrome/modules/HuneUpdate.sys.mjs`, `HuneUpdateCore.mjs`, `hune/chrome/hune.manifest` (two `category` lines) | Updater: signed manifest at each launch, background download, dot and menu entry, install script at restart (`docs/releases.md`) | Updates |
| `hune/update_test.ts` (in `check.ts`) | Signature, versions, shapes, download check, install script, build module | Updates |
| `hune/chrome/modules/HunePacks.sys.mjs`, `HunePacksCore.mjs`, `hune/chrome/hune.manifest` (one `category` line), `hune/packs.ts`, `hune/packs_test.ts` (in `check.ts`) | Optional packs: taken out at packaging, fetched at the first idle start, checked by the SHA-256 written into the build; kept by updates and installer upgrades (`docs/light.md`, "Optional packs") | Optional packs |
| `hune/chrome/modules/HuneStartupCache.sys.mjs`, `hune/chrome/hune.manifest` (one `category` line), `hune/apply.ts` `applyBuildId` | Startup caches kept between starts: the profile copy of `browser/buildid2` that Floorp's runtime checks, and a new `buildid2` for every package (`docs/light.md`, start) | Start time |
| `hune/package.ts` `checkFileNames`, `--check-names` | Package fails on a "firefox" or "floorp" file name outside the resource folders | Install folder |
| `hune/session-smoke.ts` `--bin` | Smoke test of a build outside `_dist/` | Install folder |
| `hune/actors.ts`, `hune/compare.ts`, `hune/qa.ts` `features` | Which Floorp actors and startup modules a build loads; two builds compared with runs alternated; visible features checked after the trim | Start time, memory |
| `.github/workflows/hune-gecko-release.yml` | Fails when the tag's version differs from `hune/version.json` | Updates |
