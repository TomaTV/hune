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
