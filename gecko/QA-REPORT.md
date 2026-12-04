# QA report, 2026-12-04

What the headless test pass found, its severity and what happened to it.
Severities: **blocks daily use**, **visible bug**, **cosmetic**.

## How it was run

- **Windows: not run today.** The full pass is
  `.github/workflows/hune-gecko-test.yml` (installer, HKCU, `.exe`
  version info, strings in 12 languages, session smoke, updater tests,
  `hune/qa.ts` on the installed copy). This cloud session cannot start
  workflows (GitHub dispatches only workflows the default branch knows,
  and the session's token gets 403 on dispatch; JOURNAL.md 2026-12-04).
  Start it with `gh workflow run hune-gecko-windows.yml --ref gecko -f
  test=true`; the report is `qa-report.json` in the `hune-qa` artifact.
- **Linux, here.** `deno run -A hune/qa.ts --bin
  _dist/hune-package/linux/Hune --langs en-US --themes day,night`
  (pages, onboarding, bookmarks, offline, reminder, prefs, network 120 s),
  `hune/session-smoke.ts`, `hune/netlog.ts`, on Linux packages of
  `gecko-day` built with `--skip-langpacks` (archive.mozilla.org is
  blocked here, so English only). Three runs: before the fixes (c7a0161),
  after the first fix, after the #27 fixes (2e8e996).

## Findings

| # | Finding | Where | Severity | State |
| --- | --- | --- | --- | --- |
| 1 | about:logins refuses Hune's font: two console errors at every visit ("downloadable font: failed to start download", "Content-Security-Policy: ... font-src ... chrome://hune-fonts/content/RedHatDisplay.ttf") | `hune/chrome/theme/pages.css:141` (the `@font-face` for Firefox's pages) | visible bug | Fixed (c7a0161): no `@font-face` on about:logins, which falls back to `system-ui`. Run 3: 0 Hune errors on 13 pages, day and night |
| 2 | PDF viewer shows "PDFs just got easier in Hune. Split, merge, and more." although `pdfjs.featuresNotificationDismissed` is true: Firefox 161 decides with an impression budget | `chrome/pdfjs/content/PdfJsFeaturesNotification.sys.mjs`; `hune/prefs/hune.js` | visible bug | Fixed (2e8e996): `pdfjs.featuresNotificationImpressionLimit` = 0. Run 3 screenshot `pdf-en-US-night.png`: no bar |
| 3 | `services.addons.mozilla.org` contacted at idle, not in `docs/connections.md` (`/api/v4/addons/search/?guid=default-theme@mozilla.org,...`: add-on metadata cache) | `docs/connections.md` | visible bug (privacy doc) | Turned off (Thomas, 2026-12-04): `extensions.getAddons.cache.enabled` = `false` in `hune/prefs/hune.js`, moved to "Removed" in `docs/connections.md` |
| 4 | Floorp's logo and design previews still shipped and shown in the settings hub (`Floorp_Logo_*.svg`, `Floorp_UI_*.svg` in `noraneko/pages-settings/assets`) | `browser-features/pages-settings` (design and about views) | none | Closed (afternoon): only the file names say Floorp. `Floorp_Logo_B_*.svg` hold Hune's mark and wordmark since G1 (`TOUCHED.md`, names kept so no import changes); the 10 `Floorp_UI_*` previews are abstract tab and toolbar sketches with no mark or text (rendered and looked at). No visible change needed |
| 5 | Tracking protection reads "standard" for the first 2 to 5 s of a new profile, then "strict" once Hune applies it (`hune.privacy.strictApplied`). The prefs behind it (cookie behaviour 5, lists) are Hune's from the start; only the category label and the features it switches lag | Hune's strict-category step (runs after startup) | cosmetic | Checked (afternoon, Marionette, prefs under privacy., network.cookie., browser.contentblocking., network.http.referer., urlclassifier. at first connection and 12 s later): 4 prefs reached strict only then (strict list annotation, bounce tracking protection mode 1, consent manager skip in private windows off, no relaxed referrer on top-level cross-site navigation). Now Hune defaults (`hune.js`): with them only the category label changes in those seconds. Label lag kept |
| 6 | about:certerror with a made-up address logs two Firefox errors (`errorInfo.certChainStrings is undefined`) | Firefox's `aboutNetError`; the QA sample has no real certificate | none (test artefact) | Kept as is; a real bad certificate is needed for a clean sample |

Fixed at the same time from issue #27 (not found by the pass, which does
not open menus or dialogs): Ctrl+Tab's 2px blue border (`#45a1ff`) is
Hune's detail colour; the space edit dialog uses Hune's colours, day and
night, and says "space" in 11 languages (machine drafts for de, es, it,
pt, ru, zh, ja, ko, ar; Hindi falls back to English); the two Firefox
menu entries whose access key is not in their label ("Open Link in Split
View (M)", "Copy Clean Link (U)") lose that access key in Latin-script
languages. Computed styles and the dialog were not seen on screen.

## Passed (Linux, English)

- `sleeping-titles` (added in the afternoon, #27): a sleeping tab on
  about:history restored with the title "Historique" shows "History" and
  stays asleep; a forced title goes back on `intl:app-locales-changed`
  (by hand, Marionette). The first build failed the check
  (`gBrowser._setTabLabel` is gone in Firefox 161), the second passed.

- 13 pages, day and night (newtab, welcome, settings, history, bookmarks,
  config, memory, downloads, passwords, add-ons, preferences, certerror
  sample, PDF): all load, window theme right, 0 Hune console errors
  after fix 1. Screenshots in `_dist/hune-qa-linux3/shots/` (not
  committed).
- Onboarding: system language preselected (English here); `nl` requested
  → pages in English; first space named ("Personal").
- No default bookmark from Mozilla or Floorp in a new profile.
- `prefcheck.ts` with Marionette's own prefs off (`remote.prefs.recommended`
  false): 260 Hune prefs, 259 applied, 1 known exception
  (`toolkit.telemetry.enabled`, computed by the build), 0 differ.
- Network at idle, 120 s: 6 hosts, all in `docs/connections.md` after
  finding 3.
- `session-smoke.ts`: OK, 0 errors from Hune.

## Not checked today (needs the Windows pass or a real window)

French and German pages and menus, offline first start in French
(language packs), installer, HKCU before and after, `.exe` version
information, strings in 12 languages, the default browser reminder (needs
the registered installed copy), updates end to end (only `update_test.ts`
runs in the workflow: the end-to-end run with a local server and throwaway
keys is still the manual one of 2026-12-03, JOURNAL.md), the switch to
French in the `sleeping-titles` check (needs the French language pack).
