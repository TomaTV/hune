# QA on Thomas's PC, 2026-12-04

Part L of `PLAN-2026-12-04.md`, run headless at below normal priority
while Thomas worked. Machine: Intel Core Ultra X7 358H, 31.4 GB RAM,
Windows 11 Home 26200. Build: CI run 47301653026 (commit a53c0be).

## Windows test pass (CI)

`gh workflow run hune-gecko-windows.yml --ref gecko -f test=true`:
run https://github.com/TomaTV/hune/actions/runs/47303161716, failed on
two checks, 14 others passed (pages, onboarding, bookmarks, offline,
reminder, prefs, sleeping titles, check, `.exe` versions, file names,
installer, session smoke, strings, update tests).

| # | Finding | Severity | State |
| --- | --- | --- | --- |
| 1 | `hkcu`: after uninstall, empty `Software\Clients`, `Software\Clients\StartMenuInternet` and `Software\Classes\Applications` stay on a Windows that did not have them | visible bug | Fixed: `hune/installer/hune.iss` lists the three parents with `uninsdeletekeyifempty` before their subkeys. Not rebuilt yet: the next test pass confirms |
| 2 | `network`: www.recaptcha.net, www.gstatic.com, www.gstatic.cn, videos.cdn.mozilla.net, a.nel.cloudflare.com flagged at idle | none (test bug) | Never contacted: the names come from response headers in the log (addons.mozilla.org's Content-Security-Policy, Cloudflare's Report-To on ublockorigin.pages.dev); no DNS lookup for any of them (`nsHostResolver:5`, 70 s). `hune/qa.ts` now counts DNS lookups and request lines only. Rerun here: ok |
| 3 | `network`: versioncheck-bg.addons.mozilla.org | none | Add-on update check (background variant): added to `docs/connections.md` and the check's list |

Second pass on cfb8049 (fixes above):
https://github.com/TomaTV/hune/actions/runs/47312587158. `network` passed,
`Software\Clients` and `Classes\Applications` no longer left. Two
failures:

| # | Finding | Severity | State |
| --- | --- | --- | --- |
| 4 | `hkcu`: `Software\Mozilla\Firefox\Default Browser Agent` and `DllPrefetchExperiment` (`C:\Program Files\Mozilla Firefox\firefox.exe`) appear between the snapshots | none (runner noise) | The runner image's own Firefox wrote them (its default browser agent task); Hune ships no agent and its path is not in them. `hune/installer/hkcu-snapshot.ps1` skips `Software\Mozilla\Firefox` and writes an emptied root as missing. Tested here with a throwaway `HKCU\Software\Flukx Studio` key |
| 5 | `pages`: PDF, French, night, "page not drawn after 20 s" | to watch | Passed in the first pass and in the 5 other PDF cases of this one: likely timing on the runner. `hune/qa.ts` now waits 40 s for the PDF page |

## Installer on a real machine

`pwsh -File hune/installer/smoke.ps1 -Setup <setup.exe> -Dir %TEMP%\hs\Hune`:
all checks passed (install, HKCU entries, upgrade, uninstall, defaults and
UserChoice unchanged). This PC already had `Software\Clients`, which is why
finding 1 shows only on the CI runner.

## Start and memory

Table in `docs/light.md` ("Measured on Windows"), `hune/measure.ts`.
Firefox is not installed here: no comparison yet.

## Import (issue #30)

Hune's Gecko importer (`hune/chrome/pages/import.js`, `runGecko`) run
headless into a throwaway profile, deleted after. Counts only.

- Chrome, Edge, Firefox: not installed (no source found, as expected).
- Zen (open during the import, which reads copies of its files): one
  profile found with bookmarks, history, tabs, cookies, passwords.
  Imported in 40 s: 154 bookmarks, 93,784 history entries (93,715 pages
  with visits in Hune), 417 cookies, 2 tabs. Passwords not run: for
  Gecko sources they go through a CSV export by hand.
- To check by hand: "2 tabs" from an open Zen; whether that is all the
  open tabs.

## Not done

- `deno task test:host`: 4 Floorp tool tests fail on this PC
  (`tools/src/setup.test.ts:249`, `:272`, `runtime_archive.test.ts:544`,
  `initializer.test.ts:668`): symlink copies, which need a Windows
  privilege. Not touched by this session's changes.

## Third pass and comparison

- Windows test pass on baf18eb:
  https://github.com/TomaTV/hune/actions/runs/47316555543, all 16
  checks passed.
- `hune/qa.ts` network check now deletes its profile (one was left in
  `%TEMP%` at every run).
- Firefox 161.0 and Zen measured with `hune/measure.ts`: table in
  `docs/light.md`. Hune's next start is about twice Firefox's (#34).
