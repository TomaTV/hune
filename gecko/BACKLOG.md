# Backlog (2026-12-03)

What is left before Hune can be a daily browser and a first public build.
Sources: `HANDOFF.md` "Broken or unverified", the headless Windows test
of CI run 8, and Thomas's requests. Tick items as they land.

## Tonight: order of work

1. Build: dispatch the Windows CI workflow on `gecko`
   (`gh workflow run hune-gecko-windows.yml --ref gecko`), download the
   portable zip (about 4 minutes), unzip it.
2. Agent, headless, while Thomas browses: the "agent can test" list below.
3. Thomas by hand: the "must test by hand" list below, then the Zen
   migration (TESTER.md 3m).
4. Agent: site media. Record one capture or short clip per feature of the
   site's "Made for every day" section, video muted and looping (mp4 or
   webm, a few seconds), into `site/public/media/`, then set `media` in
   `site/content/features.js`:
   - sleeping tabs (wide, 2100 x 900): the tab list grouped by day, one
     tab asleep;
   - spaces (1600 x 1000): the space switcher, switching spaces;
   - Glance and split view (1600 x 1000): a link opened in Glance, then
     split view;
   - mods (1600 x 1200): the mods page in settings, one mod turned on.
   Headless screenshots work (Marionette `TakeScreenshot`); a clip needs
   frames captured in sequence and assembled with ffmpeg, or a screen
   recording made by Thomas. Real UI only, never a mock-up.
5. Site: Thomas reviews http://localhost:4317 (`cd site; npm run dev`),
   then commit the site.
6. Fixes from tonight's findings, one commit per topic, then push.

## Tonight: optimised, light, fast (not started, 2026-12-03)

Same rules: no window, headless, silent installs in the scratchpad, CI
green. Report numbers before/after each step.

- [ ] **A. Size.** Measured so far (CI build 0.1.0-gecko.1): installer
      126.4 MB (lzma2/max, solid), zip 175.4 MB, unpacked 395 MB in
      12,879 files; Firefox 161's official installer 96.5 MB, 76 files,
      362 MB unpacked (`xul.dll` 172 MB, `omni.ja` 48 MB +
      `browser/omni.ja` 54 MB). Hune's runtime ships its chrome and
      resources as loose files (browser 63.5 MB, noraneko 36.9 MB, chrome
      21.4 MB, modules 10.5, moz-src 10.5, localization 4.8, hyphenation
      5.4). Biggest leads: `noraneko/pages-newtab/assets/*.avif` 9.9 MB
      (Floorp's wallpapers, only for `hune.newtab.page` = `floorp`; also
      another product's assets), the same 131 woff2 fonts twice
      (`pages-welcome` and `pages-settings`, 5.2 MB each; is
      `pages-welcome` reachable?), devtools 19.9 MB (keep). To do: try
      `lzma2/ultra64` (size and install time), test packing the loose
      chrome/resources into `omni.ja` (only if it loads and
      `session-smoke.ts` passes, else write why not), remove only what is
      proven unused; before/after for each step.
- [x] **B. Updates that use no storage.** Done 2026-12-03 on
      `work/per-file-updates` (issue #45, JOURNAL.md "Updates that download
      only changed files"); waits for the update server. Per-file updates instead of the
      full zip: the signed manifest lists every file (path, SHA-256, size,
      compressed size); Hune compares with the installed files and
      downloads only changed files, compressed one by one; staging folder
      only for those; swap at restart (same .cmd, rollback kept); delete
      everything downloaded after install; full zip only as fallback when
      too many files change (runtime update). Base URL pref (will be
      `https://hunebrowser.app/updates/` on Cloudflare R2; domain not
      bought yet, test with a local server). `release.ts` and the release
      workflow produce the per-file set. Tests: unit and end to end on a
      scratch install (one changed file downloads only that file,
      tampered file refused, rollback). Update `docs/releases.md` and
      `docs/connections.md`.
- [x] **C. Default browser reminder.** On the 3rd launch, if Hune is not
      the default, one discreet Hune-styled prompt (Make default / Not
      now); "Not now" hides it forever; a pref turns it off; en/fr
      written, other languages machine-drafted and marked. Uses
      `HuneDefaultBrowser.sys.mjs`.

## Tonight: clean public GitHub (Thomas agreed to rewrite history)

- [ ] Site alone to `main` first (copy `site/` from `gecko`, one commit).
- [ ] Clean `gecko` before merging: squash the many small agent commits
      (CI run requests, journal wording) into a few readable ones; decide
      whether JOURNAL.md, HANDOFF.md, BACKLOG.md stay public.
- [ ] Force push only on Thomas's go at that moment; check nothing
      private (profile data, keys) was ever committed before pushing.

## Tonight: Thomas must test by hand

Needs a real window, real eyes, real profiles or real accounts. An agent
cannot do these.

- [ ] Start the new Windows build (CI run on `gecko`, 417492f or later).
- [ ] Window controls (minimise, maximise, close) at the right of the top
      bar; drag the window by the top bar.
- [ ] Menus opened with the mouse: main menu (first opening at night has
      the right colours), tab menu, link menu, bookmarks menu.
- [ ] Ctrl+Tab panel, Ctrl+K palette, compact mode (Ctrl+Shift+S),
      split view and Glance: feel, motion, nothing stuck.
- [ ] Look of every Hune page day and night at real size: new tab,
      welcome, settings, history, bookmarks.
- [ ] YouTube (video plays, fullscreen), Gmail (signed in), a video call
      with camera and microphone (permission prompts).
- [ ] Onboarding in French; switch to another language; "Restart Hune".
- [ ] Import from Zen with Hune's importer: what came, what is missing.
- [ ] Profile migration script from Zen: dry run, apply, then 2 or 3 sites
      still signed in; passwords visible in the passwords page.
- [ ] Taskbar right click on Hune > New private window.
- [ ] Translate (main menu) on a page in another language.
- [ ] Set Hune as default browser, open a link from another app.
- [ ] A normal hour of browsing: anything slow, ugly or broken goes here.

## Tonight: an agent can test (headless, while Thomas browses)

- [ ] `hune/session-smoke.ts --target windows` on the new build.
- [ ] `hune/prefcheck.ts`: 0 pref differs; strict tracking protection on.
- [ ] `hune/strings.ts --check --runtime <build>`: 0 name left, 12 languages.
- [ ] Every Hune page and about: page loads with 0 Hune console error,
      day and night, in English, French and German (Marionette screenshots).
- [ ] First start offline from the language-tools API: no language pack
      download; network at idle compared with `docs/connections.md`.
- [ ] uBlock Origin installed and enabled on a fresh profile.
- [ ] Onboarding default language follows the system; `nl` falls back to
      English; first space name translated.
- [ ] No default bookmarks in a new profile.
- [ ] Version info of the `.exe` files says Flukx Studio and Hune.
- [ ] `private_browsing.exe` patched (`hune.exe` inside, no `floorp.exe`).
- [ ] Migration script on hand-made profiles (its own tests).
- [ ] Memory after 3 and 10 pages, with and without sleeping tabs
      (for `docs/light.md`, not for publishing yet).

## Before a first public build

- [ ] Code signing through SignPath Foundation (free OSS program): they
      sign only what CI builds from Hune's sources, and Hune does not
      compile Gecko, so ask for the installer only. Installer first,
      then the request (`docs/signpath-application.md` to adapt).
      Application text written: `docs/signpath-application.md` (to-do list
      and risks at the end).
- [x] Windows installer (Inno Setup): per user by default
      (`%LOCALAPPDATA%\Programs\Hune`), all users on request, Start menu,
      registration in Settings > Default apps (never the default by
      itself), uninstaller that keeps the profile unless asked, Flukx
      Studio as publisher, English and French; built, installed, upgraded
      and uninstalled silently in CI (`docs/releases.md`, "Installer";
      JOURNAL.md 2026-12-03 Installer). Thomas: TESTER.md 3o with a real
      window (issue #1).
- [x] Hune detects an install for all users (Program Files): no download,
      "Update available, download the installer" opens the release page
      (`docs/releases.md`).
- [x] Clean install folder: `hune.VisualElementsManifest.xml`, `hune.js`,
      `hune-branding.js`; `updater.exe` and its files, `pingsender.exe`,
      `default-browser-agent.exe`, `confused_fox.pdf` removed;
      `application.ini` says Hune; package check fails on "firefox" or
      "floorp" in a file name (JOURNAL.md 2026-12-03 Install folder).
- [ ] Thomas (TESTER.md 3n): Windows 11 title bar with the
      `Microsoft.*.dll` (Windows App SDK,
      `widget/windows/WindowsUIUtils.cpp`): set
      `widget.windows.windowsappsdk.enabled` = false in hune://config,
      restart, check the window controls, snap layouts on the maximise
      button, dragging and double-click on the top bar. Same as before:
      the DLLs can go with that pref in `hune.js`. Different: they stay.
      DLL version info still says Mozilla or Floorp.
- [x] Automatic updates in the browser: signed manifest at each launch,
      background download, dot and menu entry, install on restart
      (`docs/releases.md`; tested headless with a throwaway key).
- [ ] Thomas: see one update with a real window (TESTER.md 3n), once
      a first signed release and a newer one exist.
- [ ] First release key (`HUNE_RELEASE_KEY`), public key committed: until
      then builds make no update request.
- [ ] Security: Firefox 161.0.1 is out, runtime is 161.0; follow
      `hune/upstream.ts status` until Floorp ships it.
- [ ] Merge `gecko` into `main`.
- [ ] Site: Gecko version, download button (then waitlist or disabled
      until v1 is signed), see the site agent's list of gaps.

## Daily use

- [ ] Measure memory, sleeping tabs included (`docs/light.md`). No figure
      on the site before that.
- [ ] Native review of the 10 machine-drafted languages (Hune pages,
      credits, hub replacements, "Personal").
- [ ] Crash reports: kept local, sent only if the user chooses to.
- [ ] A feedback channel without telemetry.
- [ ] Profile backup and export (no sync service).
- [ ] `hune://` links clicked inside a page (today: typed only).
- [ ] User scripts, after CSS mods.
- [ ] Leftovers: blue focus ring in Ctrl+Tab, "PDFs just got easier" bar,
      Floorp's workspace edit dialog look and "Workspace" word, settings
      hub layout, tab menu access keys in brackets, sleeping tabs keep
      their old title after a language change.
- [ ] Vendor messages for crash reporter and telemetry say Flukx Studio;
      they are off. Keep them off, or reword if ever turned on.

## New tab wallpaper (built 2026-12-03, photos to choose)

- Shown on the new tab page only.
- Settings > Wallpaper: Hune deserts (default, day and night with the
  theme), plain colour, gradient (from `.da` tokens), photo collection.
- [x] Modes, settings, live change, readability, pack architecture,
      tests (JOURNAL.md 2026-12-03).
- [ ] Choose the photos and check each licence (Thomas), resize and
      compress them, write `photos.json`, host the pack, then set
      `hune.wallpaper.packUrl` (empty today: no request).
- [ ] Ship a few photos in the package (first start offline).
- Photo collection: a new photo at each Hune launch.
- Source (fast, private, free): Hune's own photo pack, not a live API.
  A curated set of public domain or CC0 photos (Unsplash, Pexels and
  NASA licences allow it; check each licence when picking), resized
  and compressed, with a `photos.json` listing photographer and source.
  - A few photos ship in the package, so the first start works offline.
  - The rest is a static file Hune hosts itself (GitHub release asset
    or the site), fetched in the background at most once a week: the
    only request goes to Hune, never to Unsplash, no API key, nothing
    about the user sent. Listed in `docs/connections.md`.
  - Rotation is local: the next photo is picked and cached at launch, so
    the new tab never waits on the network.
  - Credit to the photographer shown discreetly on the new tab.
- Rejected: calling the Unsplash API from the browser (API key in the
  app, rate limits, the user's IP sent to Unsplash at every launch).

## Interface colours (separate feature)

- Custom background colour for the sidebar and the top bar, in settings,
  day and night. To spec with Thomas.

## Competitors and feature ideas (browsers.to, 2026-12-03)

Source: https://browsers.to/compare (directory by Hein de Wilde; no
published method, no memory figures; listing on request by e-mail,
info@heindewilde.com). Ask for a listing once v1 is public and signed.

- [ ] Study the browsers we do not know yet, one short note each in
      `docs/research/` (what they do that Hune could learn from):
      Helium, Orion, Dia, Comet, Thorium, Mullvad Browser, Waterfox,
      Pale Moon, Ungoogled Chromium. Also their own pages for Zen,
      Floorp and LibreWolf.
- [ ] Check Hune against their 25-feature grid. To verify or add:
  - private search engine by default;
  - cookie consent pop-ups blocked (Firefox's cookie banner setting,
    uBlock Origin annoyance lists);
  - anti-fingerprinting protection;
  - one-tap history clearing (forget button);
  - all of Firefox's AI features turned off;
  - email spy pixels (not in Hune);
  - "native ad blocker": uBlock Origin is an extension, they may count
    it as no.
- Later, after the base is solid (each one a public issue once the
  repository is public): sync, an AI agent (off by default, local model
  first), a proxy or WireGuard setting per space with the user's own VPN
  provider. No VPN run by Hune (servers, cost, legal duty, trust).
- [ ] Proxy setting per space (HTTP, SOCKS, or the user's own VPN
      provider): first step towards a VPN, no server needed.
- [ ] Later, a free VPN option: study Cloudflare WARP (free, WireGuard)
      and partner offers before building anything; a VPN run by Hune
      needs servers paid per user (bandwidth), and free VPNs usually pay
      with data or ads, which Hune refuses.
- [ ] Domain: hunebrowser.app chosen (Cloudflare, $8.20 first year,
      renews $14.20); Thomas buys it this weekend (Cloudflare for DNS), then site, update
      manifest, wallpaper pack and photos can live there (Pages,
      Workers, R2).
- [ ] Turn this backlog into GitHub issues with labels (bug, feature,
      good first issue); the repository is already public.
