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
| `dom.ipc.processPrelaunch.enabled` | `true` | `false` | No spare content process waiting in the background; a new tab's process starts on demand (a few tens of ms later). | Firefox `modules/libpref/init/StaticPrefList.yaml`; the spare process is visible in `about:processes` as "Preallocated". |
| `browser.tabs.unloadOnLowMemory` | `true` on Windows, `false` on Linux (runtime's `firefox.js`) | `true` | When the system is low on memory, unload tabs least recently used first, skipping tabs with media, picture-in-picture or calls. | Firefox 93 release notes; Mozilla Hacks, "Reducing Out-of-Memory Crashes" (2021): it prevents crashes, did not lower average memory in Mozilla's tests (note 19 §1.4). |
| `browser.low_commit_space_threshold_percent` | not set in `firefox.js` (built-in default, not checked) | `20` | Windows only: "low memory" starts when less than 20 % of commit space is left, so the unloading above starts earlier. | Firefox `browser/components/tabunloader/TabUnloader.sys.mjs` reads it. |
| `browser.tabs.min_inactive_duration_before_unload` | `600000` | `600000` (kept, written for clarity) | A tab is a candidate only after 10 min without use. | Same module. |
| `floorp.tabs.autoUnload` | off | on, 30 min, above 1.5 GB | Floorp's timer: tabs unused for 30 min are discarded while the whole browser holds more than 1.5 GB. Uses `gBrowser.discardBrowser`, which keeps history, scroll position and form data through session restore. | `browser-features/chrome/common/tab-auto-unload/` |
| `floorp.memory.idleReclaim` | off | on | After 5 min of user idle and above 600 MB, asks Gecko to minimise memory (GC, CC, heap trim). | `browser-features/chrome/common/idle-memory-reclaim/` |
| `browser.sessionstore.restore_on_demand` | `true` | `true` | At start, only the selected tab loads; others load when clicked. | Firefox session restore docs. |
| `browser.sessionstore.restore_pinned_tabs_on_demand` | `false` | `true` | Same for pinned tabs. | Same. |
| `browser.sessionstore.restore_tabs_lazily` | `true` | `true` | Restored tabs have no browser until shown. | Same. |
| `browser.sessionstore.interval` | `15000` (Firefox; not re-checked in this runtime) | `60000` | Session state written every 60 s instead of 15 s: fewer disk writes; a crash loses at most a minute of tab changes. | Firefox `browser/app/profile/firefox.js`. |
| `media.autoplay.default` | `1` (block audible) | `1` | Sites cannot start sound by themselves. | Firefox autoplay docs. |
| `media.autoplay.blocking_policy` | `0` | `0` | Standard user-gesture rule. | Same. |
| `browser.newtab.preload` | `true` | `false` | No hidden new tab page kept ready in the background. Hune's new tab is a small local page, so the gain of preloading is small. | Firefox `browser/app/profile/firefox.js`. |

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
     `minInactiveMinutes` to 1 in `floorp.tabs.autoUnload` for the test),
     check `about:unloads`, measure again; then click each tab and check
     scroll position and a half-filled form come back.
   - **uBlock Origin on/off** on Reddit and YouTube (Hune ships it).
5. Results as JSON lines outside the repository (note 17); a summary table
   in this file with the date, the build and the medians.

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
  `about:hub` (Floorp's settings, `pages-settings`) is still reachable
  (hub panel, mouse gesture), so it stays. Checked on the build after the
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
