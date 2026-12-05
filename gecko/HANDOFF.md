# Handoff: Hune on Gecko

State of the `gecko` branch for whoever picks it up next. Plan:
`docs/plans/gecko.md`. History and decisions: `JOURNAL.md`. One line per
milestone: `PROGRESS.md`. Windows checks for Thomas: `TESTER.md`.

## Done and verified

| What | Proof (command) |
| --- | --- |
| Floorp v12.21.4 imported in `gecko/`, builds its UI | `cd gecko && deno install && deno task feles-build build --phase before-mach` (33 s) |
| Portable package on the prebuilt Firefox 161 runtime, no Gecko compile | `deno run -A hune/package.ts --target linux` (≈80 s) → `_dist/hune-package/Hune-<version>-linux-x86_64-portable.zip` |
| Windows package and smoke test in CI | run 1/8 https://github.com/TomaTV/hune/actions/runs/46974191733 (green, 3 min) |
| Branding: `hune.exe`, profile in `%APPDATA%\Hune` / `~/.hune`, icons, names | `deno run -A hune/smoke.ts --target linux --url about:blank` → `"huneProfile": true, "noFloorpProfile": true` |
| No Firefox, Mozilla, Floorp or Ablaze shown outside the About dialog's credits line, the licences and a short whitelist (`NAMED` "keep" in `hune/locales.ts`) | `deno run -A hune/strings.ts --check --runtime <unpacked Windows build>` → `0 visible Firefox/Mozilla/Floorp/Ablaze string(s) left` (202 on the build before); `--list` prints what is kept and why |
| One language for menus and Hune's pages (`intl.locale.requested`), chosen in the onboarding, system's by default | Headless Windows run, French system: welcome preselects Français; Deutsch → page, "Datei", "Neuer Tab" at once, last step offers "Hune neu starten", after it `appLocale` `de` and "HEUTE"; settings "Automatic" → French live with a restart button; Dutch requested → pages English (JOURNAL.md 2026-12-03 Names) |
| No Mozilla default bookmarks in a new profile (`NoDefaultBookmarks`) | New profile: only the four Places roots; same build without the policy: "Mozilla Firefox" folder with "Personnaliser Firefox" |
| Windows properties of every `.exe` (5 at the top since the install folder clean-up): company Flukx Studio, product Hune | `[Diagnostics.FileVersionInfo]::GetVersionInfo` on the patched build; the browser starts and restarts with them |
| 12 built-in languages (Mozilla's language packs of Firefox 161.0, no download at run time), Hune's names in each, system language on first start | `deno run -A hune/strings.ts --check --runtime <unpacked package>` → 0 left in 12 languages; headless Windows run: `appLocalesAsBCP47` = `fr` (French system), `de` and `ja` when requested; "À propos de Hune", "Paramètres de Hune"; no `language-tools` request (JOURNAL.md 2026-12-03 Languages) |
| Privacy: 6 hosts at idle, all explained | `DISPLAY=:99 deno run -A hune/netlog.ts --seconds 120` → see `docs/connections.md` |
| Theme day/night/system (switch in the menu), new tab, pages colours | `docs/shots/g4-*.png`; live: `hune.theme.mode` pref |
| Layout: vertical tabs, day headings, quiet top bar, compact mode | `docs/shots/g5-*.png`; `hune.compact.enabled`, Ctrl+Shift+S |
| Spaces switcher, Ctrl+K palette, Ctrl+Tab, split view, tab folders | `docs/shots/g6-*.png`, `docs/shortcuts.md` |
| Onboarding (`about:welcome`, first run only) with import, search, layout, spaces, default browser | `docs/shots/g8-*.png`; flow in JOURNAL.md G8 |
| Settings (`about:settings`, Menu > Settings), `hune://` alias, `hune://config` restyled | `docs/shots/g9-*.png`; JOURNAL.md G9 |
| Every `hune.js` default applied | `deno run -A hune/prefcheck.ts` (browser running with Marionette) → 0 differ |
| Essentials restyled, no Floorp logo or fox left in pages seen, French for Hune's words | `docs/shots/g10-*.png`, `[hune] branding: 51 mascot drawing(s) replaced` in the package log |
| Mods: CSS files in the profile's `chrome/CSS`, switches and gallery in settings | `docs/shots/g12-*.png`; JOURNAL.md G12 |
| Hune's TypeScript: format, lint, types, unit tests | `deno run -A hune/check.ts` → all checks passed |
| Session smoke: page, settings, console, clean quit | `deno run -A hune/session-smoke.ts` → OK, 0 errors from Hune |
| Upstream check and three-way update to a new Floorp release | `deno run -A hune/upstream.ts status`; `docs/upstream.md` |
| Daily features (launcher, new tab, memory page, Glance, split buttons, spaces cookies and snapshots, menus, privacy tools) | Linux package, live checks in JOURNAL.md 2026-12-03 04:10; `hune/check.ts`; Windows: TESTER.md 3j |
| Strict tracking protection kept on a new profile and after restart | `browser.contentblocking.category` = `strict`, `privacy.trackingprotection.enabled` = `true` read with `deno task dev-tool eval` after `launch fresh` and a restart |
| Removal pass: 26 Floorp features out of the bundle, menus and Help trimmed | Linux package, JOURNAL.md 2026-12-03 11:30; `hune/session-smoke.ts` OK |
| Windows build of the UI pass (bookmarks bar, history and bookmarks pages) | CI run 6/8 https://github.com/TomaTV/hune/actions/runs/47023402653 (green) |
| New tab wallpaper: five modes, live change, readable on each, photo pack architecture (off until a pack URL is set) | `deno test -A hune/wallpaper_test.ts` (13); headless run on a Windows test build, shots in the session scratchpad `wallpaper-shots/`; JOURNAL.md 2026-12-03 Wallpaper |
| Install folder under Hune's names: `hune.js`, `hune-branding.js`, `hune.VisualElementsManifest.xml`; updater, pingsender, default browser agent, `confused_fox.pdf` removed; `application.ini` says Hune | `deno run -A hune/package.ts --check-names <unpacked build>` → none; on a Windows test build: `session-smoke.ts --bin` OK, `prefcheck` 0 differ, `strings.ts --check` 0; JOURNAL.md 2026-12-03 Install folder |
| Automatic updates in the browser (`HuneUpdate.sys.mjs`): signed manifest at each launch, background download, SHA-256, dot and "Update ready, restart to update", install script at restart | `deno test -A hune/update_test.ts` (10, in `check.ts`); headless on a Windows test build with a local server and a throwaway key: bad signature and wrong SHA-256 refused (console line, no dot), good release shows the dot and entry, restart replaced a throwaway install 0.1.0-gecko.1 → 0.1.0-gecko.2 (`docs/releases.md`) |
| Windows installer (Inno Setup 6.7.4, `hune/installer/hune.iss`, `hune/installer.ts`): per user in `%LOCALAPPDATA%\Programs\Hune` without admin, registered in Settings > Default apps (HKCU, never the default), Start menu shortcut, publisher Flukx Studio, English and French; upgrade empties the old folder except the uninstaller; uninstall leaves no key, shortcut or folder and keeps the profile | `deno test -A hune/installer_test.ts` (8, in `check.ts`); silent install, registry diff, upgrade and uninstall on this PC in the session scratchpad (`hune/installer/smoke.ps1`: all checks passed; HKCU snapshot identical before and after); CI run https://github.com/TomaTV/hune/actions/runs/47131986237 (a187e9a, green; its installer installed, smoke-tested and uninstalled silently here, HKCU identical before and after) |
| Updates that download only changed files (issue #45): with `hune.update.baseUrl` set, the signed manifest's per-file list (path, size, SHA-256, compressed size) is compared with the install folder, changed files are downloaded gzip'd one by one, checked and swapped in place at restart, rolled back on failure; full zip above 2,000 files or half the zip's size; `release.ts files` and the release workflow make the set; GitHub default unchanged | `deno test -A hune/update_test.ts` (23, in `check.ts`); headless end to end on a scratch copy of a Windows build with a local server and throwaway keys: one changed file → 3 requests and only that file replaced, tampered file refused, held-open file rolled back, 2,930 changed files → full zip, `unins000.*` kept, nothing left (JOURNAL.md 2026-12-03 Updates that download only changed files) |
| Automatic update inside an installed folder: the zip swap keeps `unins000.*` and sets the version in Installed apps | Install script run on a silently installed copy with a hand-made 0.1.0-gecko.2 zip: folder replaced, uninstaller kept, `DisplayVersion` 0.1.0-gecko.2, new Hune started (headless), no `.old`/`.update` left |
| "Make default" opens Settings > Default apps on Hune's entry, only for the registered `hune.exe`; the runtime's NSIS `uninstall\helper.exe` (which would register `floorp.exe`) is no longer packaged | Headless run of the installed copy: `HuneDefaultBrowser.registration()` = `user`, `isDefaultBrowser` false, taskbar id `FlukxStudio.Hune` (with the folder written in long form; JOURNAL.md 2026-12-03 Installer) |
| Default browser reminder (`HuneDefaultReminder.sys.mjs`): 3rd launch, once, Make default / Not now, pref off | `deno test -A hune/default_reminder_test.ts` (7, in `check.ts`); headless Windows build, 4 launches of one profile, session scratchpad `shots/reminder-day.png`, `reminder-night.png`; JOURNAL.md 2026-12-03 Default reminder |
| Package measured the same way each time: `hune/sizes.ts` (top files, folders, extensions, duplicates) | `deno run -A hune/sizes.ts <unpacked folder> --dupes`; `check.ts` (size tests) |
| Floorp's notes and profile manager pages and module tests no longer packaged (unreachable; -1.2 MB unpacked) | proof in JOURNAL.md 2026-12-04; Linux package `session-smoke.ts` OK |
| Headless QA of a build: 13 pages day and night, onboarding, bookmarks, offline start, reminder, prefs, idle network (`hune/qa.ts`, report `qa-report.json`) | Linux: `deno run -A hune/qa.ts --bin _dist/hune-package/linux/Hune --langs en-US` all ok after fixes (QA-REPORT.md); `check.ts` (qa tests) |
| about:logins without font errors; no "PDFs just got easier" bar; Ctrl+Tab without blue border; no "(M)"/"(U)" access keys in two link menu entries | QA-REPORT.md findings 1 and 2 (Linux run 3, screenshots); `locales_test.ts`; package log "2 access key(s) not in their label dropped" |
| Windows build G0 to G15, checks and session smoke on Windows | CI run 5/8 https://github.com/TomaTV/hune/actions/runs/46994687954 (green) |
| Windows build with onboarding and settings | CI run 3/8 https://github.com/TomaTV/hune/actions/runs/46988485679 (green) |
| Windows build with theme and layout | CI run 2/8 https://github.com/TomaTV/hune/actions/runs/46981093628 (green) |
| Full Windows test pass (installer, HKCU, `.exe` versions, strings in 12 languages, session smoke, updater, `qa.ts` pages, onboarding, offline, reminder, prefs, idle network) | `gh workflow run hune-gecko-windows.yml --ref gecko -f test=true`: run https://github.com/TomaTV/hune/actions/runs/47316555543 (baf18eb), 16/16; the two earlier passes and their fixes in `QA-LAPTOP.md` |
| Installer smoke on a real Windows 11 (Thomas's PC) | `hune/installer/smoke.ps1`: all checks passed (`QA-LAPTOP.md`) |
| Start and memory against Firefox 161.0 and Zen on Windows | `hune/measure.ts`, table in `docs/light.md` "Measured on Windows"; issues #5, #34 |
| Import from Zen on a real profile (counts only) | `QA-LAPTOP.md` "Import" |
| uBlock Origin offered, not installed by policy: "Block ads (uBlock Origin)" in the welcome tour's privacy step, ticked by default, applied when the tour ends; same switch in Settings > Privacy & security, which installs it when missing (`HuneAdblock.sys.mjs`: AMO address of the old policy, id pinned, signature checked by the add-on manager, allowed in private windows); Google and Bing no longer removed, DuckDuckGo default with a "Recommended" badge | `deno test -A hune/adblock_test.ts` (8, in `check.ts`); CI run https://github.com/TomaTV/hune/actions/runs/47331109330 `qa-onboarding.json`: no add-on before the tour, box ticked, badge on DuckDuckGo only, 8 engines listed with Google and Bing, after Skip uBlock Origin 1.77.4 active, signed, private windows allowed; `qa-network.json` 120 s idle: no AMO download, no filter list host; full pass of the branch green, 16/16, same results: https://github.com/TomaTV/hune/actions/runs/47347513882 (c30f2c1; 6 idle hosts, installer 101.96 MB) |
| Optional packs (`package.ts --packs`, `hune/packs.ts`, `HunePacks.sys.mjs`): WebGPU's compiler and the local AI libraries out of a light package, fetched at the first idle start and checked by the SHA-256 written into the build, kept by zip and per-file updates and by installer upgrades; packages full by default (`PACKS_BY_DEFAULT`) | `deno test -A hune/packs_test.ts` (`CA-02 :`), `hune/update_test.ts` and `hune/installer_test.ts` (`CA-04 :`), all in `check.ts`; light CI pass https://github.com/TomaTV/hune/actions/runs/47486481560 (f37c07f): `qa-packs-download.json` (first start fetched 3 files from a local server, SHA-256 match; second start no pack request, WebGPU fallback adapter, `dxcompiler.dll` loaded), installer smoke keeps the right pack files and drops another build's, installer 92.3 MB (docs/light.md "Optional packs, step 1"); one setup for both modes, for all users the setup fetches the packs itself: light pass 17/17 green https://github.com/TomaTV/hune/actions/runs/47491833343 (4624297; smoke "all users: setup fetched pack file ...", server down: install goes on, missing pack logged); after the review fixes (8a7952b: SHA-256 checked again after the copy, corrupted pack refused, unique download name): light run 47494118616 every pack check green (only the flaky PDF page failed), full run https://github.com/TomaTV/hune/actions/runs/47495845886 16/16 green |

## Broken or unverified

- **Real test to do (rename, `docs/rename.md`):** on a real Windows profile
  that has `floorp.*` settings, start the new build and check that (a) the
  settings are still there under `hune.*` in `hune://config` and nothing is
  left under `floorp.`, `noraneko.` (and `hune.tests.`); (b) the runtime's own
  JavaScript, patched by `tools/patches`, reads `hune.workspaces.*`
  and `hune.releaseNotes.*` (turn workspaces on and see them work: the
  rewrite in `package.ts` is tested on files, not on the real runtime);
  (c) nothing in the prebuilt runtime outside those patches still reads a
  `floorp.*` pref (the CI check only sees prefs a fresh profile creates).
  Also (d) the Command palette's "Open Hub" entry now opens `about:settings`.

- **2026-12-04, not seen on screen:** Ctrl+Tab's selected preview now has
  Hune's detail colour instead of the blue border (thumbnails black under
  Xvfb); the space edit dialog in Hune's colours (not opened headless:
  CSS only, `hune/chrome/theme/pages.css` end); its "space" wording in
  de, es, it, pt, ru, zh, ja, ko, ar is a machine draft.
- **Windows test pass never run.** `.github/workflows/hune-gecko-test.yml`
  is written and its parts run on Linux, but it has not run on Windows:
  `gh workflow run hune-gecko-windows.yml --ref gecko -f test=true`.
  Expect a first-run fix or two (paths, PowerShell quoting).
- **Installer LZMA settings** (256 MB dictionary, files sorted by
  extension): installer 106.2 MB in CI run 47280807395 (green, silent
  install smoke passed); setup now needs about 256 MB of memory to
  unpack, not tried on a small machine.
- **Firefox's scripts stored without comments and indentation**
  (`hune/minify.ts`, esbuild whitespace only, `package.ts --no-minify`
  skips it): installer 101.9 MB, zip 150.8 MB in CI run 47287411909
  (green). Checked on Linux (session smoke, `qa.ts`, DevTools panels);
  not yet clicked through on Windows. Errors inside Firefox's own files
  now point at line 1 (DevTools can pretty-print).
- Tracking protection category label reads "standard" for a few seconds
  on a new profile before Hune sets "strict"; the protections themselves
  are strict from the first page (QA-REPORT.md finding 5).

- Wallpaper: no photo is chosen (the pack is empty until Thomas picks
  photos and licences), and the weekly pack download has only been tested
  with a fake network (unit tests), never against a real https address.
  Rendering checked headless on a Windows build with Hune's dunes as
  stand-in photos; not seen by hand. Other languages' strings are machine
  drafts.
- Built-in languages checked headless on Windows only (Marionette: locale
  state, strings, settings, add-ons, error page). Not seen on screen:
  menus opened by hand, Arabic right to left in Hune's window, the
  language switch from about:preferences and its restart (TESTER.md 3f).
  Not yet built by CI.
- Firefox and Mozilla still shown on purpose (`strings.ts --check
  --list`): Mozilla's add-on blocklist and signing messages, "Official
  extension built by Mozilla", Mozilla's certificate store (certificate
  errors, site identity), OpenH264 "installed by Mozilla", about:processes
  "Privileged Mozilla content" (addons.mozilla.org), debugging Firefox for
  Android (about:debugging), the titles of Mozilla's telemetry docs,
  about:mozilla, the location service key in about:support, the import
  from Firefox (Hune's importer). Also not text Hune can change: the user
  agent ("Mozilla/5.0 … Firefox/161.0", needed by websites), add-on ids
  (`…@mozilla.org`), policy names in about:policies (`DisableFirefoxAccounts`),
  domains (addons.mozilla.org, support.mozilla.org) and the licences.
- `-vendor-short-name` is "Flukx Studio" (Thomas, 2026-12-03). Messages that
  mean Mozilla the organisation say a literal "Mozilla" (NAMED "mozilla", 30
  ids, JOURNAL.md 2026-12-03 Vendor). Left as Flukx Studio: crash reports,
  telemetry and usage ping lines (about:preferences, preonboarding, crash
  reporter): off, but if turned on the data would go to Mozilla, not to
  Flukx Studio. The `vendorShortName` property in `brand.properties` is read
  by compiled code Hune cannot list; not seen on any page checked.
- Windows properties: only the `.exe` files are renamed; the DLLs
  (`xul.dll`, `mozglue.dll`…) still say Mozilla Foundation and Floorp in
  Explorer > Properties > Details.
- Linux package: the file name check (`package.ts`) has only run on
  the Windows runtime; a Linux-only file named floorp would stop the
  Linux package until it is renamed or removed in `cleanInstallFolder`.
- Updates, not seen with a real window: the dot and the menu entry by eye
  (the popup is not in headless screenshots; DOM and computed colours
  checked), that no console window flashes when the install script starts,
  a portable copy in a folder the user cannot write to (the script then
  logs "could not unpack" and starts the old Hune), a real GitHub release
  (none yet: no release key, so builds make no request). Windows only;
  Linux builds only log that updates are Windows-only. Per-file updates:
  `hune.update.baseUrl` now names `dl.hunebrowser.app`, whose R2 bucket
  does not exist yet (it must before the first release with a key); the release workflow's new steps have not run; the
  script is ended as soon as it starts the new Hune when Hune started it
  in the headless test setup (cause not proven, `docs/releases.md` "Found
  on 2026-12-03"), so `start` is now its last command.
- Installer, not seen with a real window (TESTER.md 3o, issue #1): the
  wizard's look (Hune's PNG icons on Inno Setup's modern wizard), Hune in
  Settings > Default apps, "Make default" opening Hune's page there
  (`ms-settings:defaultapps?registeredAppUser=Hune`), the uninstall
  question, one taskbar icon for the pinned shortcut and the window.
  An install for all users (Program Files) was not run (needs admin); it
  cannot update itself, so Hune downloads nothing and offers "Update
  available, download the installer" (checked headless with a denied
  folder, `docs/releases.md`). Moving from the portable zip
  to the installer may open a new empty profile (Firefox keeps one profile
  per install folder): not checked. Not signed (SmartScreen warns).
- `Microsoft.*.dll` (Windows App SDK) kept: Firefox 161 loads them for the
  Windows 11 title bar (`WindowsUIUtils::SetIsTitlebarCollapsed`, behind
  `widget.windows.windowsappsdk.enabled`). Test in BACKLOG.md.
- After a language switch, sleeping tabs on websites keep the title the
  site gave them until they load (Hune's own pages and the tab headings
  switch at once since 2026-12-04, #27).
- Menu entries were run with `doCommand` (Xvfb clicks do not reach
  popups); click them on Windows (TESTER.md 3k).
- Import tested only with hand-made fixtures (a Firefox profile, a Chrome
  bookmarks file): try real Firefox and Chrome profiles on Windows, with
  the source browser open and closed (TESTER.md 3l).
- Translate (main menu) not shown here: Marionette turns translations
  off. Check it on Windows on a page in another language.
- Firefox's own pages still have some Firefox words that CSS cannot
  change: the passwords page mentions Sync and breach alerts. Changing
  them means overriding Firefox's Fluent strings in the package.

- **Security:** Firefox 161.0.1 is out, Hune's runtime is 161.0 and
  Floorp has no newer runtime yet. Check Mozilla's advisory for 161.0.1;
  `deno run -A hune/upstream.ts status` tells when it lands
  (`docs/upstream.md`).

- First opening of the main menu after a start paints with light colours in
  Xvfb (the second is right): `hune/chrome/theme/hune.css` "popups, forced".
  Probably a no-compositor artefact; check on Windows (TESTER.md).
- uBlock Origin on demand, not seen on screen: the box and the badge in
  the welcome tour by day and night, the settings switch's "Installing…"
  and its error line (TESTER.md 3, 3j). Closing the welcome tab without
  finishing installs nothing (a choice: Start browsing, Skip and the
  language restart apply the box). Profiles that had it from the policy
  keep it (Firefox's policy code neither uninstalls nor revokes the
  private window permission when the entry goes); not tried on a real
  old profile.
- `private_browsing.exe` in the runtime may still look for `floorp.exe`
  (not tested).
- `deno check` on any feature fails on `#features-chrome/utils/base`
  (extensionless import that only Vite resolves); not Hune-specific.
- Window controls (min/max/close): checked under Xvfb only by forcing
  `CustomTitlebar.systemSupported`; on Windows they should show by
  themselves at the right of the top bar (TESTER.md 3b).
- Languages other than English and French are machine-drafted: native
  review needed (`hune/chrome/pages/locales/*.js`,
  `hune-theme/locale.ts`). Arabic right-to-left layout of the pages seen
  once only.
- The settings hub keeps Floorp's layout (only colours and font are
  Hune's): G9. Its strings now say Hune where Floorp said Firefox,
  machine-replaced in every language (`hune/strings.ts`), and its About,
  Updates and Mozilla account sections are out.

- Import from other browsers not run here (none installed in the sandbox).
  TESTER.md 3 quinquies.

- `hune://` works only typed in the address bar or the new tab search, not
  as a link inside a page (no protocol handler without C++). A known
  limit, documented in `docs/shortcuts.md` ("hune:// addresses"); Hune's
  own pages link to the `about:` address, so none has a broken link.

- Glance "Open in a tab" moves the live page through a short-lived tab
  and quiets one progress-listener removal (`hune-glance/index.ts`,
  `moveIntoTab`). If a Firefox update breaks it, the page is loaded again
  in a new tab (the old behaviour) and the error is logged.
- Weather on the new tab page not tested here (no network to Open-Meteo
  in the sandbox); uBlock Origin switch seen only in its "not installed"
  state.
- G10 leftovers in PROGRESS.md (zoom indicator, reader/print, menus,
  profile switcher).
- `hune/migrate-profile.ts` (Zen or Firefox session into Hune, TESTER.md
  3m) tested on hand-made profiles only, not yet on a real Zen profile.

## Current state (2026-12-05, evening)

**Where we are.** The v1 candidate (CI run 47551529996) was tried for real
by Thomas: "not a stable v1". The interface is too busy and inconsistent,
and Firefox's own pages are still visible. The core bugs he hit are fixed
and merged into `gecko`: Ctrl+T and the new-tab button on a fresh profile,
"Make default" opening Explorer, two tabs at first launch, the full-screen
transition (now a 1.5 s notice), videos pausing on space switch, floating
player off by default. Also merged today: the v1 verification (#49 worked
around on the QA side), Q1 to Q5, the 4-shard visual CI (40 to 19 min),
the visual finishing, and the redesign mock-ups with their plan.

**Known and open.**

- #49: the first page of a session can stay blank (a `file` process that
  does not start). One prelaunched web process reduces it (1 retry in 12
  sessions against 5 in 16) but does not remove it. Figures in JOURNAL.md
  "B5".
- Thomas's first-run points that the redesign covers: top bar, sidebar,
  settings as one section per tab, Hune pages everywhere (no
  `about:preferences` or `about:addons`), onboarding as its own window
  before the browser, native caption buttons.

**Order from here.**

1. The redesign, `design/refonte/PLAN.md` (issue "Redesign"): T0 alone,
   then T1 to T8 and T12 in parallel, then T9 to T11.
2. One installer at the end, tested by Thomas. The list in `TESTER.md`
   ("v1 candidate") is redone after the redesign.
3. If the v1 is good: domain, SignPath, release key, packs on R2
   (`PACKS_BY_DEFAULT`), then the release (issue "v1 release"): merge
   `gecko` into `main`, tag `v1.0.0`, delete `gecko`, point workflows and
   docs at `main`. A `release/1.x` branch only if a maintenance fix needs
   one.

**In progress.** `import-zen` (history limited to 90 days, passwords on
click, extensions), `refonte-t0`, and advert storyboards. Not covered by
the redesign, each with its own issue: a calm loading state with the gust
line, and the advert work.

## Earlier next steps (to 2026-12-05 morning)

Verification before the v1 candidate, 2026-12-05 (`features/verification-v1`):
every screen of the visual bench read day and night (English on the CI,
French here), every QA check, the code since 312bd86; fixes and questions
in `docs/verification-v1.md`, the PDF check in JOURNAL.md, what Thomas
should look at in TESTER.md ("v1 candidate").

Day session 2026-12-04 (cloud, `gecko-day`, merged into `gecko`):
size work, the Windows test workflow, QA fixes. Read JOURNAL.md
"2026-12-04", QA-REPORT.md, docs/light.md "2026-12-04".

1. Laptop session 2026-12-04 (`QA-LAPTOP.md`): the full Windows pass is
   green (run 47316555543). Hune's next start is about twice Firefox's
   (1.6 s against 0.75 s) and uBlock Origin costs about 300 MB with 10
   pages (`docs/light.md`): startup and memory work in progress. Move
   `hune-gecko-test.yml`'s dispatch onto `main` with the merge.
2. Installer now 101.9 MB (CI run 47287411909, green), 5.4 MB above
   Firefox's 96.5 MB.
3. Size, optional packs: built on `features/packs-optionnels`
   (docs/light.md "Optional packs, step 1"). `package.ts --packs` makes a
   light package (installer 92.3 MB, under Firefox's 96.5 MB, CI run
   47486481560); Hune fetches WebGPU's compiler and the AI libraries at
   its first idle start from `hune.packs.baseUrl`, checked by the SHA-256
   written into the build; updates and installer upgrades keep them. One
   setup for both modes: for all users, the setup fetches the packs
   itself (`hune.iss` `InstallPacks`). **Packages stay full by default**
   until the packs are in the bucket: to switch, upload the `hune-packs`
   artifact under `packs/` in the R2 bucket, then set
   `PACKS_BY_DEFAULT = true` in `hune/package.ts` (docs/releases.md
   "Optional packs"). DevTools stay. No own Gecko runtime
   (recommendation).
4. Then the rest of PLAN-2026-12-04: issue #4 (runtime daily-1189), the
   #33, #32, #31.

Startup and memory, 2026-12-04 (docs/light.md, JOURNAL.md): next start
1.63 s to 1.02 s (Floorp-Runtime cleared the startup cache at every
launch unless the profile holds browser/buildid2; Hune now copies it, and
apply.ts writes a new buildid2 per package; Floorp's modal browser no
longer remote outside dev). Memory now under Firefox with uBlock Origin.
Still 0.25 s behind Firefox + uBlock; to look at with Thomas:

- Floorp OS at startup (OSGlue, WebScraperServices hidden frame, 23 ms)
  and the NRWebScraper actor created in every frame of every page:
  defer, load on demand or turn off (Thomas's call).
- Palette commands built at each window (`cacheSelectableCommands`,
  19 ms): defer to idle, adapt the palette's browser tests.
- Spaces startup (31 ms), i18next (21 ms), enterprise policies (24 ms),
  session restore of 2 tabs (70 ms).
- Report the buildid2 bug to Floorp-Runtime (it affects Floorp too).
- Not checked: the modal in dev mode, a real modal dialog by hand, a
  cold start after a reboot.

Thomas's decisions, 2026-12-04 (laptop session):

- Size: yes to optional packs downloaded on first use (local AI, WebGPU,
  DevTools, about -15 MB, docs/light.md), to get the installer under
  Firefox's. Served from the GitHub release until there is a domain.
  Step 0 (2026-12-04): DevTools cannot leave; WebGPU and local AI can;
  the downloader waits for Thomas's answers (Next step, item 3).
- uBlock Origin: offered in the welcome tour, ticked by default, instead
  of always installed (it costs about 260 to 300 MB with 10 pages).
  Done on `features/packs-ublock` (above).
- Search: Google and Bing back in the list (Amazon and eBay stay out),
  DuckDuckGo stays the default with a "Recommended" badge in the welcome
  tour and in settings. Done on `features/packs-ublock`.
- Servo: remove the code; keep the story that Hune started on it. Done
  on 2026-12-05.
- Merge `gecko` into `main` once Thomas's evening test passes.
- New tab photos (#6): look for CC0 photos that fit `.da/`, Thomas picks
  from a contact sheet.
- Release key: not yet. Domain hunebrowser.app: not bought yet; updates
  stay on the GitHub release (full zip).

Thomas's decisions, 2026-12-05:

- Domain hunebrowser.app: Thomas buys it this weekend at Cloudflare. Builds now
  point `hune.update.baseUrl` at `https://dl.hunebrowser.app/updates/`
  (R2 bucket; still no request without a release key); the site's
  `SITE_URL` defaults to `https://hunebrowser.app`. Setup list:
  `docs/releases.md` "Domain setup". No database or Supabase: only static
  files checked by signature or hash.
- Release key and SignPath: after a stable version, not this weekend.
- Optional packs (docs/light.md questions 1 to 4): verify each pack with
  a SHA-256 written into the build (no release key needed); the updater
  carries packs over when it replaces the folder; an all-users install
  keeps every pack in the package; packs are fetched at the first start
  (background), not when a page asks. Goal: the smallest installer.
  Built 2026-12-05 on `features/packs-optionnels` (docs/light.md
  "Optional packs, step 1"). All users, Thomas's answer: one setup, as
  Firefox's stub and Chrome's online installer: an install for all users
  fetches the packs during setup (log line and no pack on failure, the
  next upgrade tries again); packs are served uncompressed so the browser
  and the setup use the same files.
- Firefox 161.0.1: wait for Floorp's runtime.
- Startup and memory: go on cutting Floorp modules loaded at startup or
  in every page (OSGlue, NRWebScraper, palette, spaces...), checked one
  by one against what Hune uses.
- Servo code removed from `gecko` (README, site and research notes keep
  the story).

Startup and memory, 2026-12-05 (`features/demarrage-ram`, not merged;
docs/light.md "Floorp modules at start and in every page", JOURNAL.md):

- Done: Floorp OS (modules, hidden frame, `NRWebScraper`) loads only in a
  profile where it was turned on; `NRProgressiveWebApp` and
  `NRWebPanelClipboard` gone; hub-only actors off Hune's about: pages
  (new tab: 15 Floorp actors to 1); announcements feed not loaded while
  off; palette command list at idle. Measured with `hune/compare.ts`:
  next start 20 to 30 ms shorter, 9 to 14 MB less with 10 local tabs.
  `hune/qa.ts` check `features` guards spaces, palette, Glance, split
  view, mods, importer and the hub.
- Left: `NRKeyboardShortcutFocus` in every frame (could be registered only
  while a bare-key shortcut is set); spaces start, i18next, policies and
  session restore kept (Hune features); Firefox 161.0 not measured again
  beside Hune this time.

Earlier: G0 to G15 are done. Thomas's Windows test (`TESTER.md`), the
first signed release (`docs/releases.md`) and the merge of `gecko`.

## Commands

```bash
cd gecko
deno install
deno run -A hune/package.ts --target linux            # full package
deno run -A hune/package.ts --target linux --skip-ui-build
deno run -A hune/package.ts --target linux --skip-langpacks  # offline dev only
deno run -A hune/sizes.ts _dist/hune-package/windows/Hune --dupes
deno run -A hune/qa.ts --bin _dist/hune-package/linux/Hune   # headless QA
deno run -A hune/apply.ts _dist/hune-package/linux/Hune   # re-apply Hune layer only
deno run -A hune/smoke.ts --target linux --url about:blank
DISPLAY=:99 deno run -A hune/netlog.ts --seconds 120
deno run -A hune/strings.ts --check                    # also the last package's languages
deno run -A hune/strings.ts --check --list --runtime _dist/hune-package/linux/Hune
deno run -A hune/langpacks.ts _dist/hune-package/linux/Hune   # languages only
deno run -A hune/prefcheck.ts                          # needs a running build
deno run -A hune/package.ts --check-names _dist/hune-package/windows/Hune  # no firefox/floorp file name
deno run -A hune/session-smoke.ts --bin <unpacked Hune folder>
deno test -A hune/update_test.ts                       # updater, also in check.ts
deno run -A hune/release.ts files <version> _dist/hune-package/windows/Hune _dist/hune-updates  # per-file set
deno run -A hune/migrate-profile.ts [--apply]          # Zen session into Hune
deno run -A hune/installer.ts [--iscc <ISCC.exe>]      # Windows installer (after package.ts)
pwsh -File hune/installer/smoke.ps1 -Setup <setup.exe> -Dir <short scratch folder>\Hune
```

Live inspection of the packaged build (Xvfb on `:99`):

```bash
HOME=/tmp/hhome DISPLAY=:99 MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 \
  _dist/hune-package/linux/Hune/hune-bin --marionette --no-remote &
echo 2828 > _dist/marionette-port.txt
deno task dev-tool eval "[document.documentElement.getAttribute('hune-theme')]"
DISPLAY=:99 import -window root shot.png
```

`dev-tool eval` wraps the code in `return (...)`: write statements as an
array expression. `navigate` needs `-c content`.
