# Verification before the v1 candidate (2026-12-05)

Branch `features/verification-v1`, from `origin/gecko` at 5fae8bf (hub
takeover merged). Goal: find and fix what is broken before Thomas uses a v1
candidate as his main browser. Design and product choices are left as
questions (end of this file).

## What was looked at

- **Fresh Windows CI** on the branch, before any fix: run
  https://github.com/TomaTV/hune/actions/runs/47528573508 (16/16 checks,
  `hune-qa`, `visual`: 249 captures, 68 screens, day and night, 100 % and
  200 %; popups at 100 % only, from the runner's screen).
- **The same screens in French**, headless on this PC with the package of
  run 47522986180 (same code as 5fae8bf): `hune/visual.ts --lang fr
  --scales 1 --only pages,window` (116 captures; the new `--lang` option).
  Popups cannot be taken off the CI.
- **200 % against 100 %**: every 2x capture scaled down and compared with
  its 1x twin; at most 1.1 % of pixels differ (text hinting), so no screen
  lays out differently at 200 %.
- **Two runs compared**: the fresh run against run 47522986180: 206 of 250
  captures identical; the others differ by clock, memory figures, backup
  dates, and the day 1x window screens of the fresh run, whose pages never
  loaded (#49, Q7).
- **Fixes checked** on a copy of that package with this branch's
  `hune/chrome` copied in (`buildp`): captures before and after, rects of
  the window parts measured with Marionette.

Not in a capture on purpose: the robot icon at the left of the address bar
is Firefox's "under remote control" sign (Marionette), never shown to
users; `about:certerror` named as the host is the bench's synthetic error
address.

## Screens

Verdict per theme: **ok**, **fixed** (bug fixed on this branch), **question**
(a choice for Thomas, below), **bench** (the capture was wrong, not the
browser; the bench is fixed).

| Screen | Day | Night | Notes |
| --- | --- | --- | --- |
| newtab-dunes | ok | ok | "New Tab" (Firefox's button) and "New tab" (Hune's page title) differ in case: Q4 |
| newtab-colour | ok | ok | |
| newtab-gradient | ok | ok | |
| newtab-photos | ok | ok | no photo pack yet: the dunes, as documented |
| welcome-welcome | ok | ok | |
| welcome-import | fixed | fixed | "No other browser found on this computer." wrapped after "this": it sat in one card's width of the grid (`import.css:20`) |
| welcome-privacy | ok | ok | |
| welcome-layout | fixed | fixed | French, German, Spanish, Italian, Japanese and Chinese said Ctrl+Shift+S for compact mode; it is Ctrl+B (`docs/shots/v1-welcome-compact-key.png`) |
| welcome-spaces | ok | ok | |
| welcome-default | ok | ok | |
| welcome-done | fixed | fixed | "Some menus switch language after a restart / Restart Hune" showed without any language change: `.choice-row { display: flex }` beat `hidden` (`welcome.css:138`, `docs/shots/v1-welcome-restart.png`) |
| history | ok | ok | |
| bookmarks | ok | ok | |
| memory | fixed | fixed | French showed "648 MB": sizes now in the page language ("Mo") (`usage.js:23`); the runner's figures (612 to 711 MB for two tabs) are for Q6 |
| config | ok | ok | |
| error-cert | ok | ok | |
| error-network | ok | ok | |
| passwords | question | question | Firefox's text about Sync and breach alerts (already in HANDOFF): Q3. The fresh run's day capture was blank (#49 family, Q7) |
| downloads-page | ok | ok | Firefox's own bare empty state |
| addons | ok | ok | |
| preferences | question | question | "Your browser is being managed by your organization" (Hune's enterprise policies) and "Account and sync": Q1, Q2 |
| hune-test | ok | ok | |
| settings-general | ok | ok | |
| settings-general-profile | ok | ok | |
| settings-import | fixed | fixed | French "Trouvé sur cet ordin…" cut in a card: two lines before the ellipsis (`import.css:85`) |
| settings-appearance | ok | fixed | the chosen segment by night was 1.08:1 against its track; lighter chip and violet edge (`settings.css:283`, `docs/shots/v1-night-segments.png`) |
| settings-wallpaper | ok | ok | |
| settings-search | ok | ok | |
| settings-search-palette | ok | ok | |
| settings-privacy | ok | ok | |
| settings-tabs | ok | ok | |
| settings-tabs-memory | ok | ok | |
| settings-tabs-links | fixed | fixed | "Alt+click" and "Ctrl+Alt+click" stayed English in every language (`docs/shots/v1-glance-choice.png`) |
| settings-tabs-backup | ok | ok | |
| settings-menus | ok | ok | |
| settings-passwords | ok | ok | |
| settings-downloads | ok | ok | |
| settings-extensions | ok | ok | |
| settings-shortcuts | fixed | fixed | the keys "click" and "wheel" stayed English (`settings.js:1403`, `docs/shots/v1-shortcut-words.png`) |
| settings-about | ok | ok | |
| window-new | ok | ok | |
| sidebar-tabs | ok | ok | read on run 47522986180; in runs 47528573508 and 47538953247 every window screen by day is blank, "Waiting for 127.0.0.1…": not the bench's timing (it now waits 20 s, in vain) but #49, Q7 |
| sidebar-pinned | ok | ok | |
| sidebar-sleeping | ok | ok | |
| folder | ok | ok | |
| folder-folded | ok | ok | |
| bookmarks-bar | ok | ok | |
| find-bar | fixed | fixed | the find bar followed the system's scheme, not Hune's: by night on a light Windows (CI) and by day on a dark one (this PC) the typed word and the arrows were the same tone as the bar (`hune.css:2359`, `docs/shots/v1-find-bar.png`) |
| update-dot | ok | ok | |
| spaces | ok | ok | |
| space-new | ok | ok | |
| space-edit | ok | ok | |
| compact-full | fixed | fixed | the hidden top bar pulled the page 26 px too high when the bookmarks bar was empty: the top of every page was cut (measured: tab box at y = -22, now 4) (`hune.css:614`) |
| compact-left | fixed | fixed | the tab list sliding in from the edge kept its rise beside the bookmarks bar: its first row ("New Tab") was cut by 30 px (`hune.css:621`) |
| compact-top | fixed | fixed | same two causes: the "New Tab" row was cut at the top (`docs/shots/v1-compact-top.png`) |
| split-view | ok | ok | |
| glance | ok | ok | |
| palette | ok | ok | |
| default-reminder | ok | ok | |
| menu-main | ok | ok | run 47522986180 failed its day capture once ("Browsing context has been discarded"); fine in the fresh run |
| menu-main-update | bench | bench | the bench only sets the dot: the "Update ready" entry appears only with a staged update (checked headless in `docs/releases.md`); left as is |
| menu-tab | bench, fixed | bench, fixed | empty rows: Firefox loads the menu's strings on the first pointer over the tabs, the bench opened it without one (`visual.ts:752`; labels checked with Marionette: all present). "Move Tab to Another Space (K)": the access key was not in the label since "Workspace" became "Space"; now "A" in English and French |
| menu-page | ok | ok | opened by script with no target, so every item shows (two "Open Link in New Tab" among them); a real right click shows only the relevant ones |
| menu-spaces | ok | ok | |
| panel-downloads | ok | ok | |
| panel-urlbar | bench | bench | no results were open: `startQuery()` on a value set by script opens nothing, `search("doc")` does (`visual.ts:805`, checked with Marionette) |
| panel-ctrl-tab | ok | ok | |

French: the 58 pages and window screens read day and night; no raw key
(`settings.xxx`), no "Firefox" or "Floorp" except where the importer names
the browser you import from. English left in French: the three items fixed
above ("click", "wheel", "MB").

## QA reports

Fresh run 47528573508, `hune-qa`: 18 of 18 checks ok, no finding, no
`pdf-retry-*` (the retry of the time).

| Check | Result | Done about it |
| --- | --- | --- |
| pages (13 pages in en-US, fr and de, day and night) | ok, 0 console errors from Hune | other errors: `aboutNetErrorHelpers.mjs` ×2 per run on about:certerror (the bench's synthetic error has no certificate chain) and Marionette's `InactiveActor` on about:logins (the test driver): both from the harness, nothing to fix |
| onboarding | ok | Dutch falls back to English pages; uBlock Origin 1.77.4 active, signed, private windows allowed after Skip |
| bookmarks | ok | no Mozilla default bookmark |
| features | ok | spaces, palette, Glance, split view, mods, importer, settings backup; no trimmed Floorp actor on web pages or the new tab |
| sleeping-titles | ok | a sleeping History tab becomes "Historique" after the language change |
| offline | ok | French menus with no network, no language-tools request |
| reminder | ok | card on the 3rd launch only |
| prefs | ok | 271 Hune prefs, 0 differ; strict tracking protection; no `floorp.*` pref left |
| migration | ok | old `floorp.*`, `noraneko.*` prefs and file names moved |
| network | ok | 6 hosts in 120 s idle, all in `docs/connections.md` |
| check, exe-versions, file-names, hkcu, installer, session-smoke, strings, update-tests | ok | |

Run 47522986180, first attempt: `pages` failed on the PDF in fr-day after
its retry (`pdf-retry-fr-day`): the subject of the next section.

## The PDF check (#49)

See `JOURNAL.md` 2026-12-05 "Verification v1: the PDF check (#49)". In
short: the PDF was never the problem. In about one French or German session
in twelve on the Windows runner (never in English), no content process
starts for the first page that needs one (the certificate error, then the
PDF), whenever it comes; a new tab of the same session stays blank too. The
check now starts a new session for that page (`restart-*` in
`qa-pages.json`). Why Gecko does not launch the process is not known.

Final runs at e057fe3, all green on the first try:
https://github.com/TomaTV/hune/actions/runs/47538953247 (the branch: its
`visual` is the next `--baseline`, its installer the v1 candidate),
https://github.com/TomaTV/hune/actions/runs/47538956692,
https://github.com/TomaTV/hune/actions/runs/47538959862,
https://github.com/TomaTV/hune/actions/runs/47538963552. The new session was
used 5 times (all for the PDF, French or German). In the final run's visual
report the window screens by day (1x and 2x) are blank, "Waiting for
127.0.0.1…": the same failure in English, for the first web page of those
sessions. Those captures are not a valid baseline; the night ones are.

## Code since 312bd86

- Dead hub code removed: the `floorp-open-hub` gesture strings in 29
  languages (`i18n/*/browser-chrome.json`), the never-created hub warning of
  `bridge/startup/src/about-preferences.ts` (its texts, elements, styles;
  `deno lint` now clean on that file; the Floorp Start warning's language
  handlers now update that warning, they only updated the dead one), four
  page strings nothing uses (`hune/chrome/pages/locales/*.js`, including
  the old "Ctrl+Shift+S" compact hint).
- Errors swallowed: a backup call that throws in Hune's settings now logs
  its cause (`HuneSettingsCore.mjs:96`); the page only said "That did not
  work". The other new `catch` blocks return a documented fallback (file
  missing, pref unreadable, folder not writable).
- Prefs under an old name: none (`hune/rename.ts --check`; no
  `getXxxPref("floorp.…")` outside `rename_test.ts`, which tests the
  rewrite itself).
- Tests: `command-palette/test/config.test.ts` uses `floorp-open-hub` only
  as a sample id for a parser (still valid); the backup actor tests still
  name `about:hub`, now an alias of Hune's settings: both left.

## Tests added

All in `hune/check.ts` (`CA-02 : …`):

- `hune/pages_test.ts`: an element written `hidden` in a page stays hidden
  (found the welcome restart row); no size unit hard-coded in a page script
  (found "MB"/"GB" on the memory page).
- `hune/locales_pages_test.ts`: a translation names the same keyboard
  shortcut as the English text (found the six stale Ctrl+Shift+S); a mouse
  word of a settings shortcut is translated in every language.
- `hune/settings_test.ts`: a backup call that throws leaves its cause in the
  console.

CSS fixes without a unit test have their before/after in `docs/shots/v1-*`
(the importer card is not committed: the "after" was taken on this PC and
lists its browsers).

## Questions (design or product, not changed)

- **Q1** about:preferences shows "Your browser is being managed by your
  organization" because Hune ships enterprise policies. Recommended: hide
  the banner in Hune's theme (the policies are Hune's defaults, not an
  employer's); about:policies stays reachable.
- **Q2** about:preferences opens on "Account and sync" although Firefox
  accounts are off. Recommended: open on "General" and hide the sync
  parts.
- **Q3** about:logins still explains Firefox Sync and breach alerts.
  Recommended: override those Fluent strings with Hune's words (known in
  HANDOFF).
- **Q4** "New Tab" (Firefox's button, title case) above "New tab" (Hune's
  page title) in English. Recommended: sentence case for the button too.
- **Q5** The space menu's access key and its "Workspace" wording in
  languages other than English and French (Floorp's chrome strings, e.g.
  Arabic and Italian still in English): a translation pass of those strings
  in Hune's 11 languages.
- **Q6** The memory page shows 612 to 711 MB for two tabs on the runner
  (headless, cold). Which figure on Thomas's PC is "uses almost nothing"?
  Measure before saying it (`docs/light.md`).
- **Q7** #49, the most important: on the Windows runner a session
  sometimes never starts the content process its first web page or PDF
  needs (blank tab), English included (final visual report). The QA works
  around it with a new session; the browser is not fixed. Recommended:
  Thomas checks it in real use first (TESTER.md "v1 candidate", item 9);
  if he sees it, it blocks the v1 and needs a session on its own (try
  `dom.ipc.processPrelaunch.enabled` back on, which Hune turned off for
  memory, then report to Floorp).

## Finishing v1 (Thomas's answers to Q1 to Q5)

Branch `features/finitions-v1`. All five recommendations were accepted.

- **Q1** The banner `#policies-container-content` is hidden in
  `hune/chrome/theme/pages.css`; the policies still apply and
  `about:policies` stays reachable.
- **Q2** With the redesigned settings Firefox has no "General" pane: its
  first pane is "Account and sync", which also holds the default browser,
  import, profiles and backup groups. Hune hides the account, account
  disabled, sync and referrals groups (already in `pages.css`) and names
  that pane "General" (heading, sidebar entry, title) with the General
  icon: `hune/fluent-text.ts` (`{ pane-general-title }`, so every language
  uses Mozilla's own word) and `about-preferences.ts`. It opens on it by
  default.
- **Q3** The passwords intro (shadow DOM, out of CSS reach) and the
  remove-all dialog are reworded in the 12 packaged languages
  (`hune/fluent-text.ts`): no account, no sync, nothing leaves the device,
  export to a file to move them; no breach alerts. The sync variants of the
  dialogs only show with a Firefox account, which Hune never has.
- **Q4** English only (the other languages are already sentence case where
  their grammar has it): `tabs-toolbar-new-tab`, `tabbrowser-empty-tab-title`
  and `newtab-page-title` say "New tab".
- **Q5** The space menu strings (`workspaces.menu.*`, the invalid ID error)
  are in "space" wording, with an access key from the label, in Arabic,
  German, Spanish, Italian, Japanese, Korean, Portuguese, Russian and
  Chinese, so English, French and these nine (11 languages) agree. Not
  translated: the other `workspaces.*`, command palette and mouse gesture
  strings that still say "workspace" in those nine languages (not shown in
  the space menu), and Hindi, which has no Floorp chrome strings at all.

Checks: `hune/fluent_text_test.ts` (CA-01, CA-02), and the QA now looks at
`about:preferences` and `about:logins` (`PREFERENCES_CHECK`, `LOGINS_CHECK`);
both pages were already in the visual bench (`preferences`, `passwords`).
