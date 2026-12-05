# Light by default (G7)

What Hune changes so the browser uses less memory and CPU, why, and how
to measure it on Windows. **Nothing here has been measured on Hune yet**:
the cloud session is Linux without a GPU and cannot give numbers that mean
anything for Windows (AGENTS.md: every performance claim is measured
before it is published). The measurement plan is at the end.

All prefs live in `hune/prefs/hune.js`, section "Light by default (G7)".
Fission (one process per site) stays on: it is a security boundary, and
turning it off is not considered.

| Pref | Firefox default | Hune | What it does | Source |
| --- | --- | --- | --- | --- |
| `dom.ipc.processPrelaunch.enabled`, `dom.ipc.processPrelaunch.fission.number` | `true`, `3` | `true`, `1` (was `false` until 2026-12-05) | One spare content process waits in the background instead of three: the first page of a session starts in it. Turned off in G7 for memory; back on, with one spare, against the blank first pages of #49 (fewer on the CI, not gone) and the slow first YouTube load (B5): about 20 to 30 MB more at idle on a PC, nothing measurable on the runner, first page time unchanged (JOURNAL.md 2026-12-05 "B5"). | Firefox `modules/libpref/init/StaticPrefList.yaml`; the spare process is visible in `about:processes` as "Preallocated". `hune/qa.ts` check `prelaunch` measures both modes. |
| `browser.tabs.unloadOnLowMemory` | `true` on Windows, `false` on Linux (runtime's `firefox.js`) | `true` | When the system is low on memory, unload tabs least recently used first, skipping tabs with media, picture-in-picture or calls. | Firefox 93 release notes; Mozilla Hacks, "Reducing Out-of-Memory Crashes" (2021): it prevents crashes, did not lower average memory in Mozilla's tests (note 19 §1.4). |
| `browser.low_commit_space_threshold_percent` | not set in `firefox.js` (built-in default, not checked) | `20` | Windows only: "low memory" starts when less than 20 % of commit space is left, so the unloading above starts earlier. | Firefox `browser/components/tabunloader/TabUnloader.sys.mjs` reads it. |
| `browser.tabs.min_inactive_duration_before_unload` | `600000` | `600000` (kept, written for clarity) | A tab is a candidate only after 10 min without use. | Same module. |
| `hune.tabs.autoUnload` | off | on, 30 min, above 1.5 GB | Floorp's timer: tabs unused for 30 min are discarded while the whole browser holds more than 1.5 GB. Uses `gBrowser.discardBrowser`, which keeps history, scroll position and form data through session restore. | `browser-features/chrome/common/tab-auto-unload/` |
| `hune.memory.idleReclaim` | off | on | After 5 min of user idle and above 600 MB, asks Gecko to minimise memory (GC, CC, heap trim). | `browser-features/chrome/common/idle-memory-reclaim/` |
| `browser.sessionstore.restore_on_demand` | `true` | `true` | At start, only the selected tab loads; others load when clicked. | Firefox session restore docs. |
| `browser.sessionstore.restore_pinned_tabs_on_demand` | `false` | `true` | Same for pinned tabs. | Same. |
| `browser.sessionstore.restore_tabs_lazily` | `true` | `true` | Restored tabs have no browser until shown. | Same. |
| `browser.sessionstore.interval` | `15000` (Firefox; not re-checked in this runtime) | `60000` | Session state written every 60 s instead of 15 s: fewer disk writes; a crash loses at most a minute of tab changes. | Firefox `browser/app/profile/firefox.js`. |
| `media.autoplay.default` | `1` (block audible) | `1` | Sites cannot start sound by themselves. | Firefox autoplay docs. |
| `media.autoplay.blocking_policy` | `0` | `0` | Standard user-gesture rule. | Same. |
| `browser.newtab.preload` | `true` | `false` | No hidden new tab page kept ready in the background. Hune's new tab is a small local page, so the gain of preloading is small. | Firefox `browser/app/profile/firefox.js`. |

Sites that never sleep: Settings > Tabs & spaces lists them (a host,
which covers its subdomains, or an address with `*`), and the memory
page has "Keep this site awake" on each row. Both write
`excludePatterns` in `hune.tabs.autoUnload`; Floorp's timer marks the
matching tabs `undiscardable`, so Firefox's low-memory unloading skips
them too.

The memory page (`about:usage`) shows what sleeping tabs gave back:
the whole browser's memory (`ChromeUtils.requestProcInfo`) is measured
before a sleep started from the page and 3 s after, and the difference
is added up since Hune started (a default-branch pref, not saved). The
tabs Floorp's timer put to sleep are counted, not measured (its
`hune.tabs.autoUnload.stats`). Linux test build, one `file:` page of
3000 lines put to sleep: 57 to 58 MB given back over two runs
(`_scratch/sleep2.ts`, not committed). Windows numbers come from the
measurement plan below.

Hidden tabs are already throttled by Gecko (background timers clamped to
1 s and budget-throttled; `requestAnimationFrame` stopped): Hune does not
change that.

## Measurement plan (Windows, Thomas's PC)

Use the protocol of `docs/research/19-servo-firefox-cef.md` §11 and its
script `measure-engines.ps1` (§11.3), engine `firefox`, which works for any
Gecko build:

1. Baseline: Firefox 161 release, portable, no ad blocker:
   `.\measure-engines.ps1 -Engine firefox -Exe C:\t\firefox\firefox.exe -Url <page> -Runs 3`.
2. Hune: the CI zip unpacked to `C:\t\Hune`:
   `.\measure-engines.ps1 -Engine firefox -Exe C:\t\Hune\hune.exe -Url <page> -Runs 3`.
   The script's `user.js` is harmless for Hune (same prefs).
3. Pages and cases: §11.2 (simple, GitHub, Reddit, YouTube home and video,
   10 tabs, sleeping tab, scroll CPU, Speedometer 3.1).
4. Hune-specific cases:
   - **Start:** time to first paint of the new tab, and memory 25 s after
     start, with and without `dom.ipc.processPrelaunch.enabled`.
   - **Sleeping tabs:** 10 tabs, wait 31 min idle (or set
     `minInactiveMinutes` to 1 in `hune.tabs.autoUnload` for the test),
     check `about:unloads`, measure again; then click each tab and check
     scroll position and a half-filled form come back.
   - **uBlock Origin on/off** on Reddit and YouTube (offered in the
     welcome tour, ticked by default).
5. Results as JSON lines outside the repository (note 17); a summary table
   in this file with the date, the build and the medians.

## Measured on Windows (2026-12-04, issues #5 and #34)

Not for publishing yet: headless (no window drawn, so no GPU process and
no compositor memory), under Marionette (which applies its recommended
prefs: fewer background updates and services than daily use), one
machine, real sites whose ads and content change from run to run.

- Machine: Intel Core Ultra X7 358H (16 threads), 31.4 GB RAM, Windows 11
  Home 26200, Defender on, on battery or mains as Thomas used it.
- Build: CI run 47301653026 (commit a53c0be), portable zip, runtime 161.0.
- Command: `cmd /c start /belownormal /b /wait deno run -A hune/measure.ts
  --exe <unpacked>\hune.exe` (5 start runs, 3 memory runs, below normal
  priority while Thomas worked on the PC).
- Start: `sessionRestored` minus process creation
  (`Services.startup.getStartupInfo()`). "First start" is a new profile;
  "next start" the same profile again. A true cold start (files out of the
  system cache) needs a reboot and was not measured.
- Memory: private bytes of every process of the profile, 20 s after the
  pages loaded (second start of a new profile; uBlock Origin is installed
  by policy on the first start, not checked in each run), then 10 s after
  every background tab was put to sleep (`gBrowser.discardBrowser`): the
  pages and the first new tab, all but the last page. Pages: Wikipedia, YouTube, GitHub
  Explore for 3; then Le Monde, BBC News, MDN, Hacker News, Stack Overflow,
  The Verge, OpenStreetMap for 10.

| Case | Median | Runs |
| --- | --- | --- |
| First start | 1.80 s | 14.54, 1.79, 1.94, 1.80, 1.68 |
| Next start | 1.63 s | 1.78, 1.55, 1.61, 1.63, 1.95 |
| 3 pages, awake | 1432 MB | 1417, 1450, 1432 |
| 3 pages, background tabs asleep | 1237 MB | 1237, 1267, 1151 |
| 10 pages, awake | 2177 MB | 2201, 2074, 2177 |
| 10 pages, background tabs asleep | 852 MB | 852, 858, 851 |

The first start right after unpacking took 14.5 s (probably files read
for the first time, or scanned by Defender); the four next first starts
are under 2 s. Sleeping tabs give back 1.3 GB of 2.2 GB with 10 pages.

Same command, same session, same pages, other browsers: Firefox 161.0
(official installer, signature checked, unpacked with `/ExtractDir`, not
installed), Zen 1.24.3b (installed, Firefox 160.0.1), and Hune again with
uBlock Origin removed from `distribution/policies.json`. Medians:

| Browser | First start | Next start | 3 pages | 10 pages | 10 pages, background asleep |
| --- | --- | --- | --- | --- | --- |
| Hune | 1.80 s | 1.63 s | 1432 MB | 2177 MB | 852 MB |
| Hune without uBlock Origin | 1.57 s | 1.47 s | 1171 MB | 1879 MB | 728 MB |
| Firefox 161.0 | 1.36 s | 0.75 s | 1220 MB | 1994 MB | 738 MB |
| Zen 1.24.3b | 1.72 s | 0.76 s | 1234 MB | 2133 MB | 912 MB |

- Next start: Hune takes about twice as long as Firefox and Zen
  (1.47 to 1.63 s against 0.75 s), with or without uBlock Origin. To find
  in Hune's or Floorp's startup work (issue #34).
- Memory: without uBlock Origin, Hune uses a little less than Firefox
  with 10 pages. uBlock Origin costs about 260 to 300 MB here (its process
  and filter lists), while blocking the ads of these sites.

### Next start: the cause and the fix (2026-12-04, laptop)

Found with the Gecko profiler at start (`MOZ_PROFILER_STARTUP`) and
`Services.startup.getStartupInfo()`, Hune against Firefox 161.0, same
machine, headless:

- **Gecko's startup caches were deleted at every start.** Hune's main
  thread compiled every chrome script from source (Firefox: none), and
  the profile's `startupCache/` held no `scriptCache-current.bin`.
  Watching the profile folder showed `compatibility.ini` rewritten and
  `startupCache/` emptied about 150 ms after each start: the "caches are
  invalid" branch of `toolkit/xre/nsAppRunner.cpp`. Firefox's DLLs with
  Hune's files keep the caches; Hune's `hune.exe` with Firefox's DLLs
  too: the cause is in Floorp's runtime. Its patch
  `.github/patches/upstream/toolkit-xre-nsAppRunner.cpp.patch`
  (Floorp-Runtime, "NORANEKO PATCH [updater]") declares the caches
  invalid unless `<profile>/buildid2` equals `<install>/browser/buildid2`,
  and nothing writes the profile copy. Fix:
  `hune/chrome/modules/HuneStartupCache.sys.mjs` writes it at idle
  (production builds only), and `hune/apply.ts` writes a new
  `browser/buildid2` for every package, because the caches are not
  checked against the files: an update must drop them once. Checked:
  caches kept from one start to the next, dropped once when `buildid2`
  changes, kept again after.
- **The script cache was never written either.** Gecko's script cache
  waits for the scripts of the first web content process before it
  writes. Floorp's modal dialog (`modal-parent`) created a remote
  `<browser>`, which started a web process for `about:blank`, then moved
  its `chrome://` page to the parent process and dropped that web
  process before it reported. The browser is now remote only in dev
  builds (same final state in production: page in the parent, its actor
  answers).

Same command, `measure.ts`, 5 start runs and 3 memory runs, this build
(tip of `laptop/2026-12-04` with the fixes, `package.ts --target
windows`) and Firefox 161.0 in the same session:

| Browser | First start | Next start | 3 pages | 10 pages | 10 pages, background asleep |
| --- | --- | --- | --- | --- | --- |
| Hune before (table above) | 1.80 s | 1.63 s | 1432 MB | 2177 MB | 852 MB |
| Hune after | 1.57 s | 1.02 s | 1389 MB | 2090 MB | 848 MB |
| Firefox 161.0 | 1.50 s | 0.72 s | 1266 MB | 1941 MB | 685 MB |
| Firefox 161.0 with uBlock Origin (same policy as Hune) | 1.36 s | 0.77 s | 1479 MB | 2108 MB | 872 MB |

With uBlock Origin on both sides, Hune now uses less memory than Firefox
(10 pages: 2090 against 2108 MB awake, 848 against 872 MB with the
background asleep) and its next start is 0.25 s longer (1.02 against
0.77 s). Where that 0.25 s goes, from one profiled next start of each
(main-thread CPU before `sessionstore-windows-restored`, inflated about
twice by the profiler: Hune 913 ms, Firefox with uBlock Origin 366 ms):

- Floorp's interface (`chrome://noraneko/…`, `resource://noraneko/…`):
  152 ms. Largest parts: spaces (workspaces) start 31 ms; the command
  palette's command list built and saved in a pref for the settings
  page (`command-palette/service.ts` `cacheSelectableCommands`) 19 ms;
  Floorp OS at `final-ui-startup` (`OSGlue`, `WebScraperServices`'
  hidden frame) 23 ms; i18next lookups 21 ms.
- Session restore of two tabs (Hune restores the session; Firefox opens
  its home page): `SessionStore` restore 70 ms, the initial tab's browser
  17 ms.
- Enterprise policies at start: 24 ms (Firefox with only uBlock Origin's
  policy: 12 ms).
- Chrome scripts compiled from source: 3 ms (51 ms before the fix).

### Floorp modules at start and in every page (2026-12-05, issues #34 and #5)

Each module and window actor of Floorp that ran at start or in pages,
checked against what Hune uses (a Hune feature, or a Floorp feature Hune
keeps, that calls it). `hune/actors.ts --exe <build>` lists what a build
loads: the actor modules in each content process, the actors a web page
matches, the actors created on the new tab, Floorp's startup modules in
the parent process. `hune/qa.ts` check `features` keeps it that way on
every Windows test pass. Times are from the profiled next start above.

Window actors (`browser-features/modules/modules/BrowserGlue.sys.mts`):

| Actor | Where it was created | Used by | Now | Why |
| --- | --- | --- | --- | --- |
| `NRWebScraper` | every frame of every web, file and about: page (`DOMContentLoaded`); its module in every web process | Floorp OS only (page scraping for local AI agents), off and hidden in Hune | Removed from start | Registered with Floorp OS, only in a profile where `hune.os.enabled` or `hune.mcp.enabled` was set |
| `NRProgressiveWebApp` | every frame of every web page, a message to the parent at each `pageshow` | web apps (`pwa`), out of the bundle since the removal pass | Removed | Nothing listens to its message |
| `NRWebPanelClipboard` | every frame of every web page | web panels (`panel-sidebar`), out of the bundle | Removed | No web panel can exist |
| `NRKeyboardShortcutFocus` | every frame of every page (focus events) | Floorp's shortcuts (F2) | Kept | Keeps a shortcut on a bare printable key from firing while the user types in a page. Later, maybe: register it only while such a shortcut is set (Hune's default, F2, does not need it) |
| `NRMouseGestureScroll` | never: no event, created only when asked | mouse gestures, out of the bundle | Kept | Costs nothing |
| `NRWorkspaces` | every about: page in the parent and privileged processes: Hune's new tab (at start and at each new tab), settings, history... | the backup of tabs and spaces in Hune's settings | Deferred to the settings | Matches `about:settings*` and `about:hub*` (its alias) instead of `about:*` |
| `NRExperimemmt`, `NRPanelSidebar`, `NRTabManager`, `NRSyncManager`, `NRAppConstants`, `NRRestartBrowser`, `NRProfileManager`, `NROSAutomotor`, `NRI18n`, `NRSettings`, `NRPwaManager` | Floorp's hub (`about:hub`) only | the hub, which is no longer packaged (issue #51) | Removed | Registration and sources deleted; Hune's settings page needs none of them |
| `NRStartPage`, `NRWelcomePage`, `NRSearchEngine` | same | Floorp's new tab and welcome pages, not packaged | Removed from about: pages | Their own `chrome://` pages keep them |
| `NRAboutPreferences`, `NRContextMenu`, `NRChromeModal` | `about:preferences`, the bookmarks windows, the modal dialog | Firefox's settings, menus, space editing | Kept | Only on their pages |
| `NRChromeWebStore`, `NRPluginStore` | only on the Chrome Web Store and Floorp's plugin store | | Kept | Nothing on other pages |
| Hune's `HuneGlance`, `HuneZoom` | a frame's first click; a tab's `pageshow` | Glance, zoom at the pointer | Kept | Hune features |

On a build before the change, Hune's new tab created 15 Floorp actors
(the 13 above, `NRKeyboardShortcutFocus` and `NRWebScraper`), and a web
page loaded four actor modules in its process (`NRKeyboardShortcutFocus`,
`NRProgressiveWebApp`, `NRWebPanelClipboard`, `NRWebScraper`).

Startup modules (`NoranekoStartup.sys.mts`, the features loader):

| Module | Used by | Now | Why |
| --- | --- | --- | --- |
| `OSGlue` (`WebScraperServices` and its hidden frame, `TabManagerServices`, `BrowserInfo`, `WorkspacesApiService`), `os-server`, `OSAutomotor-manager` (23 ms) | Floorp OS | Removed from start | Loaded only in a profile where Floorp OS was turned on, or when its prefs change; the hub's Floorp OS page, hidden, was the only way to turn it on from the interface and is gone with the hub |
| `FloorpRemoteNotificationService` | Floorp's announcements feed, off (`hune.notifications.enabled`) | Removed from start | Loaded only when the feed is on |
| Command palette `cacheSelectableCommands` (19 ms per window) | the settings page's list of commands for shortcuts | Deferred to idle | The palette itself is unchanged |
| `I18n-Utils`, i18next lookups (21 ms) | the words of every kept Floorp feature (palette, spaces, menus) | Kept | Needed before the first window is drawn |
| Spaces start (31 ms) | spaces | Kept | The window shows the selected space's tabs |
| Enterprise policies (24 ms) | Hune's 19 policies (privacy, no Firefox accounts, search engines) | Kept | Firefox's engine reads them at start |
| Session restore (70 ms) | restoring the last session | Kept | A Hune feature |
| `SsbCommandLineHandler`, `SsbRestart` | web apps started from a desktop shortcut | Kept | Small (one command-line handler, two observers); no web app can be made in Hune, so both could go with the hub's web apps page |
| `Experiments` (no remote manifest, G2), `FloorpIPProtectionUI` (keeps Firefox's VPN offers off) | | Kept | Small; the second one is a privacy guard |
| Kept chrome features (`mod.ts`): chrome-css, command-palette, context-menu, designs, idle-memory-reclaim, keyboard-shortcut, modal-parent, split-view, tab-auto-unload, workspaces and the `hune-*` ones | Hune | Kept | Removal pass of 2026-12-03 (`JOURNAL.md`) |

After the change (`hune/actors.ts`, same machine, both builds): Hune's
new tab creates one Floorp actor (`NRKeyboardShortcutFocus`) instead of
15; a web page's process loads one actor module instead of four; none of
the Floorp OS modules nor the announcements feed is loaded. A profile
with `hune.os.enabled` set loads all of Floorp OS at start as before,
and setting `hune.mcp.enabled` while running loads it then (its server
answered on its port, `NRWebScraper` registered).

Measured on Thomas's PC (machine above), headless, below normal
priority while he used it, `hune/measure.ts` (5 start runs, 3 memory runs,
real sites) on the CI builds of `gecko` before (run 47479427068, commit
312bd86) and after (run 47492761483, commit 80d4584). Both without uBlock
Origin: since `features/packs-ublock` it is offered in the welcome tour,
which these runs never end, so these numbers do not compare with the
tables above.

| Build | First start | Next start | 3 pages | 3 pages, background asleep | 10 pages | 10 pages, background asleep |
| --- | --- | --- | --- | --- | --- | --- |
| Before | 1.29 s | 0.79 s | 1120 MB | 1012 MB | 1821 MB | 738 MB |
| After | 1.42 s | 0.90 s | 1113 MB | 993 MB | 1813 MB | 679 MB |

The two runs were 20 minutes apart and the starts moved the other way
(the PC was in use), so both builds were then compared with their runs
alternated in one session: `hune/compare.ts` (12 next starts of one warm
profile each, the order swapped every round; memory with 10 tabs of a
local page that never changes, two sites, three iframes each, private
bytes 15 s after loading, 4 runs each). Two sessions, medians:

| Session | Next start before | Next start after | Rounds where after was faster | 10 local tabs before | 10 local tabs after |
| --- | --- | --- | --- | --- | --- |
| 1 (scratch version of the script) | 864 ms | 834 ms | 11 of 12 | 749 MB (743 to 749) | 740 MB (735 to 743) |
| 2 (`hune/compare.ts`) | 701 ms | 681 ms | 10 of 12 | 752 MB (744 to 752) | 738 MB (734 to 741) |

So: about 20 to 30 ms off the next start and 9 to 14 MB off 10 tabs,
small but seen in every session. In session 2 one memory run of the build
before read 2536 MB (left out of the range; cause not found, the median
is the same with it). On real sites, memory awake did not move beyond its
noise; with the background asleep 738 to 679 MB in one pair of runs,
larger than the local test explains (the hidden frame and Floorp OS's
modules are in the parent, which stays awake), not confirmed.

Where Hune stands: next start 0.68 to 0.83 s here without an ad blocker,
depending on the session; Firefox 161.0 measured 0.72 s plain and 0.77 s
with uBlock Origin on 2026-12-04 (not measured again: that Firefox copy
is not on this machine). Still done at Hune's start and not at Firefox's:
spaces, i18next, Hune's policies and session restore (kept, table above).

## Package size

Measured on this PC, 2026-12-03, Windows package 0.1.0-gecko.1 built by
`deno run -A hune/package.ts --target windows` and `hune/installer.ts`
(Inno Setup 6.7.4). MB are 10^6 bytes. Install times are silent installs
into a short scratch folder (`/VERYSILENT /DIR=...`), then uninstalled;
Defender is on, so the first install is slower and times vary by a few
seconds. Before this work: installer 126.3 MB, zip 175.4 MB, unpacked
421.7 MB in 12,958 files.

| Step | Installer | Zip | Unpacked | Files |
| --- | --- | --- | --- | --- |
| Start (CI build) | 126.3 MB | 175.4 MB | 421.7 MB | 12,958 |
| 1. Floorp new tab wallpapers (`pages-newtab/assets/*.avif`, 97 files) removed | 115.8 MB | | 411.3 MB | 12,861 |
| 2. Rest of Floorp's new tab and welcome pages removed (`pages-newtab`, `pages-welcome`, second copy of the 131 woff2 fonts) | 111.0 MB | 158.7 MB | 403.1 MB | 12,692 |
| 3. `Compression=lzma2/ultra64` (was `lzma2/max`) | 108.0 MB | 158.7 MB | 403.1 MB | 12,692 |
| 4. `--omni` (opt-in, not the default) | 108.8 MB | 151.1 MB | 405.6 MB | 59 |

Steps 1 to 3 are in the default package. Checks on the default (non-omni)
build: `session-smoke.ts --bin` OK (0 console errors), `prefcheck.ts` 0 differ
(256 prefs, 5 known Marionette exceptions), `strings.ts --check --runtime`
0 visible strings, `package.ts --check-names` none.

The start line differs from the issue's (395 MB, 12,879 files): 421.7 MB is
402.2 MiB, so units explain only the part up to about 402 against 395;
the rest (about 7 MiB and 79 files) is a different build: the issue's
numbers come from the CI build of an earlier `gecko` commit, these from the
tip of `gecko` on 2026-12-03 (same version string 0.1.0-gecko.1). The
installer (126.3 MB) and zip (175.4 MB) match the issue's, so the compressed
sizes were the same. All "before" figures here are from the same tip build.

Details:

- **Wallpapers, new tab, welcome (steps 1 and 2).** `hune.newtab.page` and
  `hune.welcome.page` (`floorp`) were only reachable by editing them in
  about:config: no Hune screen, shortcut or link opens Floorp's pages
  (search of `hune/`, `browser-features/chrome`, `bridge`; `about:newtab`,
  `about:home` and `about:welcome` are Hune's pages by default). Both prefs
  are removed, `NoranekoStartup.sys.mts` always uses Hune's pages when
  they exist, and `package.ts` no longer copies the two folders or
  registers `noraneko-newtab` and `noraneko-welcome`. Their source stays
  (the dev server still builds them). Fonts: with `pages-welcome` gone,
  `pages-settings` holds the only copy, so no sharing mechanism is needed.
  `about:hub` (Floorp's settings, `pages-settings`) was still reachable
  (hub panel, mouse gesture) at that step, so it stayed (taken out in
  "Floorp's hub taken out", below). Checked on the build after the
  change (Marionette, headless): `about:newtab`, `about:home` ("Nouvel
  onglet"), `about:welcome` ("Bienvenue dans Hune"), `about:settings` and
  `about:hub` all load their page.
- **`lzma2/ultra64` (step 3).** 111.0 to 108.0 MB (-3.0 MB). Compile time
  about 91 s to 127 s on this PC (64 MB dictionary); silent install 32 s
  and 31 s against 40 s and 36 s for `max` in the same session: not slower
  to install. Kept.
- **`omni.ja` (step 4), `hune/omni.ts`, `package.ts --omni`.** Chrome,
  modules, resources, localization, `noraneko/` and `hune/` of the install
  folder and of `browser/` go into two stored (not deflated) zip archives,
  the way Firefox ships them. The root manifest inside lists every manifest
  (Gecko does not read the loose `chrome.manifest` of a folder that has an
  `omni.ja`; a first try that left `noraneko/` and `hune/` loose failed with
  "Failed to load resource://noraneko/modules/..."). With it: 12,692 files
  become 59 (48 at the top), silent install 31 s to 10 s, window ready
  2.45 s to 2.06 s (3 runs each, `session-smoke.ts` `startSeconds`), zip
  -7.6 MB. But the installer is 0.8 MB bigger (stored archives compress a
  little worse than the loose files in one LZMA stream) and the size on disk
  does not shrink. Checks on the packed build: `session-smoke.ts --bin` OK
  (4 of 4 runs; one run on the unpacked build failed because the welcome tab
  opened over the settings tab, a race that exists without omni.ja),
  `prefcheck.ts` 0 differ, the pages above load. **Not the default**,
  because `strings.ts --check --runtime` and `package.ts --check-names`
  read loose files and would pass without looking at anything on a packed
  folder, and CI runs them on the package: they must run on the unpacked
  folder first (or learn to read the archives). To turn it on: add `--omni`
  to the package step of `.github/workflows/hune-gecko-windows.yml` after
  moving those two checks before it; the update zip is the same folder, so
  it benefits too.
- **Nothing else removed.** DevTools (19.9 MB) stays. The 131 `pages-settings`
  fonts are the subsets of the font families by script; not checked file by
  file. `hyphenation` (5.6 MB) and `dictionaries` stay: they are features.
- Windows paths over 260 characters make `ISCC.exe` fail with "path not
  found" and silent installs roll back; build and install from a short path
  (here a junction `C:\hs`) when the checkout is deep.

### 2026-12-04: size without removing a feature

Cloud session, Linux. Archive.mozilla.org and CI artifacts are blocked
there, so these numbers are of a Windows package assembled on Linux
(`hune/package.ts --target windows --skip-langpacks`, tip of `gecko-day`,
Firefox 161 runtime `daily-1188`) without the 11 language packs (about
17 MB unpacked, 6.5 MB as `.xpi`). Every figure is from
`deno run -A hune/sizes.ts <folder>` (MB are 10^6 bytes); "LZMA" is
`xz -9e`, LZMA2, 64 MB dictionary, one item at a time, close to what each
item costs in the installer. Last CI numbers, for reference (run
47190537485, 2e39416): installer 108.0 MB, zip 158.7 MB, 403 MB unpacked.

| Step | Unpacked | Files | Zip (`zip -9`) | Installer |
| --- | --- | --- | --- | --- |
| Start (gecko fe5dd7f, no language packs) | 386.3 MB | 9,086 | 152.2 MB | CI: 108.0 MB with languages |
| Floorp's notes and profile manager pages, module tests removed | 385.1 MB | 9,076 | 151.9 MB | |
| LZMA settings (xz estimate on the same files) | | | | -2.2 MB (106.1 to 103.9 MB in xz) |
| Windows CI build with both (run 47280807395, a59dcb6, with languages) | | | 158.4 MB (CI zip) | **106.2 MB** (was 108.0 MB) |
| Firefox's scripts without comments and indentation (`hune/minify.ts`, d7c2f36) | 355.2 MB* | | 144.3 MB (was 151.9 MB) | -4.2 MB in xz (103.9 to 99.7 MB): about 102 MB expected |
| Windows CI build with the scripts (run 47287411909, ffd52d4, with languages) | | | 150.8 MB (CI zip, was 158.4) | **101.9 MB** (was 106.2 MB) |

- **Scripts (step 5).** 4,484 `.js`/`.mjs` of the runtime printed again by
  esbuild with whitespace minification only (no renaming): 69.2 to 39.4
  MB. xz estimate with the installer's settings (256 MB dictionary, nice
  273, files sorted by extension, whole package as one stream):
  103,898,805 to 99,669,545 bytes. *Unpacked: `du -sb` of the minified
  Windows package (no language packs). Windows CI: 101,946,196 bytes (run 47287411909), as estimated.
  CSS without comments was measured too: -0.16 MB LZMA for 786 files with
  `-moz-` syntax to keep intact: not done.
- **Dead files (step 2).** `noraneko/pages-notes` and
  `noraneko/pages-profile-manager`: only the panel sidebar and the profile
  manager button opened them, and both features are out of the bundle;
  `noraneko/resource/test` (unit tests). Proof in JOURNAL.md 2026-12-04.
  Duplicates (`sizes.ts --dupes`): 0.44 MB in 34 groups, each a name some
  page loads: kept. Not proven dead, kept: Lepton (the hub's Design page
  still offers it), Firefox's built-in `newtab` add-on (6.6 MB; Firefox's
  own modules import `resource://newtab/`), hyphenation (serves web pages
  in every language).
- **Compression (step 3).** Sorting files by extension before the solid
  LZMA stream, 273 fast bytes and a 256 MB dictionary (was 64 MB): -2.1 %
  with xz. In `hune.iss` (`sortfilesbyextension`, `LZMADictionarySize`,
  `LZMANumFastBytes`, `LZMAUseSeparateProcess`). Setup then needs about
  256 MB of memory to unpack. Real installer: 108.0 to 106.2 MB (CI run
  47280807395), against Firefox 161's 96.5 MB: 9.7 MB above.

#### Kept big items, and how to keep them out of the first download

What each kept item costs, LZMA (installer) and unpacked:

| Item | Unpacked | LZMA | Used by |
| --- | --- | --- | --- |
| `dxcompiler.dll` (WebGPU shader compiler) | 24.2 MB | 6.9 MB | Sites that use WebGPU (few today) |
| `onnxruntime.dll`, `mozinference.dll` (local AI) | 14.9 MB | 4.3 MB | Firefox's local AI features; Hune's planned local AI (issue #40) |
| `browser/chrome/devtools` | 20.8 MB | 3.1 MB | Developer tools (F12) |
| `*.map` (Hune's and Floorp's interface) | 7.0 MB | 0.9 MB | Debugging Hune's interface |
| Together | 66.9 MB | 15.2 MB | |

Ways to keep all of them while the first download shrinks (information
for Thomas, nothing built today):

1. **Optional packs fetched on first use.** The installer leaves out the
   four items; the first use downloads a signed pack (same Ed25519 key and
   manifest as updates, `docs/releases.md`) into the install folder.
   Feasibility differs: `dxcompiler.dll` is loaded by the GPU process when
   a page asks for WebGPU, and Gecko only checks that the file exists, so a
   missing DLL means WebGPU is unavailable until the pack is there (the
   page sees no adapter; Hune would need to fetch the pack in the
   background and say "restart to enable"). The AI DLLs are loaded by the
   inference process on demand: same pattern. DevTools are a chrome
   package: a missing package breaks F12 until fetched; the menu entry
   would have to start the download (tried since: without it the browser
   does not finish starting, see "Optional packs, step 0" below). Source maps are only read when
   DevTools open on Hune's chrome: they can ship inside the DevTools pack.
   Estimate: the installer would lose about 15 MB, from about 106 MB to
   about 91 MB, under Firefox's 96.5 MB.
2. **A stub installer.** A small setup (Inno Setup's download page, or a
   few hundred KB of NSIS/Inno) that downloads the full package from the
   release host, checks its SHA-256 against the signed manifest and
   installs it. The first download is under 1 MB, but the total is the
   same and installing needs the network; Firefox offers both (stub and
   full). Cheap to make once releases have a host (the update server,
   `hune.update.baseUrl`).
3. **`omni.ja`** (2026-12-03): no gain on the installer (+0.8 MB), a gain
   on install time and file count; independent of the above.

#### Optional packs, step 0 (2026-12-04, Windows CI)

Thomas chose point 1 (HANDOFF.md, "Thomas's decisions"). Before any
downloader, the runtime was tried without each piece on the Windows CI
runner: `hune/qa.ts --only packs` copies the installed build, takes the
pieces out, starts it on a new profile, puts them back while it runs,
then starts it again (`qa-packs.json` in each run's `hune-qa` artifact).
Runs on `features/packs-ublock`: 47327875867, 47331109330, 47335938102,
47339382446, 47343111390 (the last one is the clean WebGPU result). The
runner has no GPU: Windows' software adapter (Microsoft Basic Render
Driver, DX12) is what WebGPU finds there, in a real window (headless
runs have no GPU process).

| Piece | Unpacked (CI build) | Without it | Put back, no restart | Put back, restart | Verdict |
| --- | --- | --- | --- | --- | --- |
| `dxcompiler.dll` (WebGPU) | 24.2 MB | Starts, 0 console errors, GPU process fine; `navigator.gpu.requestAdapter()` gives `null` (also with `forceFallbackAdapter`), so pages see no WebGPU | Still no adapter | Adapter found, `dxcompiler.dll` loaded | Can leave; needs a restart once fetched |
| `onnxruntime.dll` (local AI, ONNX) | 11.9 MB | Starts; a native inference engine fails with "onnxruntime shared library could not be loaded" | Works (feature extraction ran, DLL loaded) | Works | Can leave; no restart |
| `mozinference.dll` (local AI, llama.cpp) | 3.0 MB | Starts (taken out with the one above) | Not tried (needs a GGUF model) | Not tried | Loaded on demand by `LlamaRuntimeLinker`, which remembers a failed load for the life of the process (Firefox source): fetch then a new inference process |
| `browser/chrome/devtools` | 13.2 MB | **The first window never finishes its startup** (no `browser-delayed-startup-finished` in 120 to 240 s, runs 47335938102 to 47343111390); Marionette gets no session either | | | **Stays in the package.** Taking it out breaks the start, and fixing that means patching Firefox's startup code |

Other facts from the same runs:

- Neither DLL is loaded at start or idle (`modulesBefore` empty in every
  round): they cost disk and download, no memory.
- Hune turns Firefox's local AI off (`browser.ml.enable` = `false` in
  `hune/prefs/hune.js`), so no screen of Hune asks for the AI pack today;
  only Hune's planned local AI (issue #40) would.
- WebGPU's "first use" is a page calling `navigator.gpu.requestAdapter()`.
  Chrome code does not see that call without a content script that wraps
  the page's function (visible to the page), and the answer is `null`
  until a restart anyway.
- Run 47339382446 started the whole build first and every later real
  window of that run had "Failed to launch GPU process after 3 attempts",
  with the DLLs back too; run 47343111390 (DLLs out first, installed
  folder last) had the GPU process in every round. The failure belongs to
  the runner, not to the DLLs.
- The probe's own WebGPU page returns nothing whenever an adapter exists
  (device on the software adapter); the adapter itself is read from
  about:support's data (`Troubleshoot.snapshot()`), which is the result
  above.

What it gives: `dxcompiler.dll` and the two AI DLLs are about 11.2 MB of
the installer (LZMA estimates above), so about 101.96 to about 90.8 MB,
under Firefox's 96.5 MB; not measured, since nothing was taken out of the
package. Without the WebGPU pack the AI one alone (about 4.3 MB) leaves
the installer about 1 MB above Firefox's.

The four questions of step 0, answered by Thomas on 2026-12-05
(HANDOFF.md, "Thomas's decisions, 2026-12-05") and built in step 1 below:

1. **No release key yet.** Resolved: each pack file's size and SHA-256
   are written into the build at packaging (`HuneBuild.mjs` `PACKS`, as
   the key is), so no release key is needed.
2. **Updates and upgrades replace the install folder.** Resolved: the zip
   update, the per-file update and the installer's upgrade keep the pack
   files that have the new build's SHA-256, and drop any other; a missing
   one is fetched again at the next start.
3. **An install for all users** cannot write its folder. Resolved (Thomas,
   later the same day: one setup, as Firefox's stub and Chrome's online
   installer do): the one light setup installs per user or for all users;
   for all users the setup itself fetches the packs into Program Files.
4. **When to fetch WebGPU's pack.** Resolved: in the background at the
   first idle start, not when a page asks.

#### Optional packs, step 1: built (2026-12-05)

`hune/package.ts --packs` makes a **light package**; without it the
package stays **full**, as before, until the packs are online
(`PACKS_BY_DEFAULT = false` in `hune/package.ts`: setting it to `true`
makes every build light, and `--full` still makes a full one).

- **Packaging** (`hune/packs.ts`). `dxcompiler.dll` (pack `webgpu`),
  `onnxruntime.dll` and `mozinference.dll` (pack `ai`) leave the package
  into `_dist/hune-package/packs/<sha256>.dll` (each file as it is, named
  by its SHA-256: the same name for every build that does not change the
  runtime). Not compressed: the installer fetches the same files and Inno
  Setup cannot unpack gzip, so one set serves both (39.1 MB to download
  once, against 16.1 MB in gzip). Size and SHA-256 go into
  `HuneBuild.mjs` (`PACKS`) and into `hune-packs.txt` next to `hune.exe`
  (`<pack> <sha256> <size> <file>`, read by the install script and the
  installer). DevTools stay (step 0). The CI uploads the folder as the
  artifact `hune-packs`; it goes under `packs/` in the bucket.
- **First start** (`hune/chrome/modules/HunePacks.sys.mjs`, logic in
  `HunePacksCore.mjs`). At `browser-idle-startup`, every pack file of the
  build that the install folder lacks is fetched from
  `<hune.packs.baseUrl><sha256>.dll` (default
  `https://dl.hunebrowser.app/packs/`; https only, or http on 127.0.0.1
  for tests), written as it arrives into `<file>.<id>.hune-part` in the
  install folder (`<id>` unique to the launch, so two Hune on two
  profiles never write into each other's file; never more than the
  build's size), checked (size and SHA-256 of the build), then renamed. A
  `.hune-part` older than an hour (a Hune closed while downloading) is
  removed at the next start. A failure (network, HTTP, other
  bytes) installs nothing, writes one warning line ("[hune-packs]") and is
  tried again at the next start. With every file there, no request. An
  install folder that cannot be written asks for nothing. Files already
  there are checked by size, and by SHA-256 once per build and install
  folder (`hune.packs.checked`). The pack serves from the next start
  (WebGPU); the AI libraries are loaded on demand. No request carries
  anything about the user (`docs/connections.md`).
- **Updates** (`HuneUpdateCore.mjs`). Zip update: after the swap the
  install script moves the old folder's pack files whose size and
  SHA-256 match the new `hune-packs.txt` (`certutil`) into the new folder.
  Per-file update: `release.ts files` copies the pack list into the
  per-file list (`packs`), and `planUpdate` keeps pack files with the
  release's SHA-256 instead of removing them. Anything else is dropped and
  fetched again.
- **Installer** (`hune/installer/hune.iss`). `installer.ts` passes the pack
  list (`HunePacks`); the upgrade's `ClearFolder` keeps the files whose
  `GetSHA256OfFile` is the build's. Per user or for all users, as a full
  setup. **For all users** (Program Files, which Hune cannot write), the
  setup fetches each missing pack file itself after the install
  (`InstallPacks`, `ssPostInstall`): `DownloadTemporaryFile` from the
  build's `hune.packs.baseUrl` (passed by `installer.ts`; `/PACKSURL=` on
  the command line for tests), which checks the build's SHA-256, then a
  copy into the folder, whose SHA-256 is checked again (a copy cut short
  or changed is deleted: no unchecked DLL stays in Program Files). A pack
  it cannot fetch, or that does not match, is a line in the setup log
  and is left out: the install goes on, WebGPU or local AI stay off, and
  the next upgrade tries again (Hune itself asks for nothing there). Per
  user, the setup fetches nothing: Hune does at its first start.

Proof:

- Unit tests: `hune/packs_test.ts` (in `check.ts`; `CA-02 :` tests: right
  SHA-256 installed, wrong SHA-256 refused and nothing written, network
  failure or HTTP 404 then a later success, files present make no request,
  non-https address makes no request, read-only folder makes no request),
  `hune/update_test.ts` and `hune/installer_test.ts` (`CA-04 :` tests: zip
  update keeps the right pack files and drops another build's, per-file
  plan keeps them, the per-file list carries the pack list, installer
  keeps them).
- Windows CI, light package (run 47486481560, f37c07f, `-f test=true -f
  packs=true`): `package.ts --packs` left out the three DLLs (24.2, 11.9
  and 3.0 MB, `sizes.ts`: none of them in the 333.0 MB, 12,688-file
  package); `qa-packs-download.json`: a local server stood in for the
  bucket, the first start fetched the three files (SHA-256 all match), the
  second start made no pack request, found WebGPU (Microsoft Basic Render
  Driver fallback adapter, `dxcompiler.dll` loaded); installer smoke:
  "upgrade kept pack file dxcompiler.dll / onnxruntime.dll", "upgrade
  removed mozinference.dll of another build".
- Windows CI, light package, one setup for both modes and packs served as
  they are (run 47491833343, 4624297, `-f test=true -f packs=true`):
  **17/17 green**, 0 finding. Same `qa-packs-download` result with
  `<sha256>.dll` files. Installer smoke, install for all users with a
  local server (`/ALLUSERS /PACKSURL=`): installed in Program Files, the
  setup fetched the three pack files (SHA-256 match) and logged them; an
  upgrade with the server down still installs, keeps the two packs there,
  leaves out the removed one and logs "Hune pack not installed:
  dxcompiler.dll"; uninstall removes the folder and the HKLM key.

Sizes (CI, same commit):

| Package | Installer | Zip | Unpacked |
| --- | --- | --- | --- |
| Full (default), run 47488129263 (043f6aa, same code) | 102.0 MB (101,964,482 bytes) | 150.8 MB | 372.1 MB, 12,690 files |
| Light (`--packs`), run 47486481560 (f37c07f) | **92.3 MB** (92,271,616 bytes) | 135.2 MB | 333.0 MB, 12,688 files |
| Light, one setup for both modes, run 47491833343 (4624297) | **92.3 MB** (92,278,168 bytes) | 135.2 MB | |
| Packs, downloaded once (first start, or setup for all users) | | | 39.1 MB as they are (24.2 + 11.9 + 3.0 MB); 16.1 MB if they were gzip |

The light installer is 9.7 MB smaller than the full one (step 0
estimated 11.2 MB) and 4.2 MB under Firefox 161's 96.5 MB. The full
package's installer is about 13 KB larger than at the tip of `gecko`
before this work (run 47479427068: setup artifact 101,951,788 bytes, an
artifact being about 200 bytes more than its file; here the file is
101,964,482 bytes): the two new modules and the pack code, the same
files otherwise.

#### Floorp's hub taken out (issue #51)

The useful rows of Floorp's hub moved into Hune's settings (`docs/hub.md`),
then `pages-settings` stopped being packaged and the hub's actors were
deleted (`NRWorkspaces` stays, for the backup). `about:hub` and
`hune://hub` open Hune's settings.

Measured on CI, `hune-gecko-windows.yml` with `test=true`, same full
package. Before: run 47516901110 (71c760e, the tip of `gecko` before the
inventory merge, no code change since). After: run 47522986180 (c22d29b,
`features/hub-reprise`). Installer and zip are the artifacts' sizes (an
artifact is about 200 bytes more than its file); unpacked is
`hune/sizes.ts` on the folder.

| | Before | After | Change |
| --- | --- | --- | --- |
| Installer | 101,966,770 bytes (102.0 MB) | 96,099,794 bytes (96.1 MB) | **-5.87 MB** |
| Zip | 150,809,461 bytes (150.8 MB) | 144,383,465 bytes (144.4 MB) | -6.43 MB |
| Unpacked | 372.2 MB, 12,696 files | 363.6 MB, 12,467 files | -8.6 MB, -229 files |

`noraneko/pages-settings` alone was 8.45 MB in 198 files before (the
estimate in `docs/hub.md` was 7 to 9 MB unpacked and about 3 MB on the
installer: the installer lost more, the fonts and chunks compress less
than guessed).

#### An own Gecko runtime build (research, nothing compiled)

`xul.dll` is 174.9 MB unpacked, 74.1 MB in the zip: half the download.
Only a runtime built by Hune could change it.

- **What it could save.** The runtime is already a release build
  (`--enable-release`, optimised, Floorp's daily build of Firefox 161):
  Firefox's own `xul.dll` is 172 MB, so Floorp adds about nothing. The
  build switches that shrink `xul.dll` remove features: `--disable-webrtc`
  (calls: Meet, Teams, Jitsi), `--disable-accessibility` (screen readers),
  `--disable-webspeech`, the crash reporter, the updater, Marionette and
  the remote agent. Hune keeps WebRTC and accessibility (product scope);
  what is truly unused by Hune is small (updater, maintenance service,
  crash reporter client, tests are already out of a release package).
  Old measurements (Firefox OS, 2014, bug 984306) put WebRTC at a few MB;
  no current figure was found. Honest estimate: a few MB of `xul.dll`,
  a few percent of the installer, for features Hune keeps anyway.
- **What it would cost.** A full Firefox build is several hours on a
  4-core GitHub Windows runner (Mozilla builds on large machines with
  sccache; Floorp moved its release builds from GitHub's runners to
  Buildjet's larger ones, according to one of its release notes), needs
  about 40 to 60 GB of disk for the source and objects (a standard runner
  has about 14 GB free, so a larger runner or a self-hosted one), PGO and
  LTO need two builds and a training run, and every Firefox security
  release means a new build within days. It also breaks the project's
  rule "never compile Gecko" and its source of truth (Floorp's runtime,
  `floorp-runtime.lock.json`).
- **Recommendation.** No own runtime for size. The download is better
  served by the optional packs (point 1, about -15 MB, below Firefox's
  installer) and later a stub installer (point 2). Revisit an own runtime
  only for another reason (a security fix Floorp does not ship in time).

Sources: Floorp's Windows build docs
(https://docs.floorp.app/docs/building/windows), Mozilla's build options
(https://firefox-source-docs.mozilla.org/setup/configuring_build_options.html),
Mozilla bug 984306 (https://bugzilla.mozilla.org/show_bug.cgi?id=984306).
The "several hours" and disk figures are general knowledge of Firefox
builds, not measured here.
