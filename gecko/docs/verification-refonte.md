# Verification of the redesign against its mock-ups

Branch `features/refonte-t10`, from `origin/gecko` at ebb1259 (T0 to T9,
T11, T12 and T5b merged). Every capture of the visual bench (day and night,
1x and 2x) was compared with its mock-up in `design/refonte/shots/`.

- **Bench runs.** English run 47602272763 (before the fixes below) and
  French run (`-f lang=fr-FR`) 47607915352, and the final run 47611680804
  (French, green: 356 captures, 95 screens, 0 failed, 0 Hune console error),
  which is the new baseline. The French runs are the ones read for leftover
  English.
- **How the comparison was made.** Day captures at 1x were put beside the
  mock-up of the same screen (the mock-ups are French) and read by eye.
  Night and 2x captures were not read one by one: they were spot-checked
  (passwords, sidebar, memory) and checked for console errors
  (`visual.json`: no capture failed, no Hune console error). A "ok" in the
  Night column therefore means "captured, no error, spot-checked", not a
  full read; the verdict column is from the day reading.
  Screens with no mock-up are judged against the rules of
  `design/refonte/PLAN.md`.
- **Verdicts.** `ok` matches the mock-up; `fixed` was a bug of the redesign
  and is fixed on this branch; `question` is a difference that needs a
  decision or a task of its own; `bench` is an effect of the bench, not of
  the browser.

## Fixed on this branch

| What | Where |
| --- | --- |
| Settings: the page title was clipped by about 30 px on every section (a bench capture and a real layout bug): the section column is a `<main>`, and `base.css` pulls every `<main>` up by `6vh` (54 px at 900 px) | `hune/chrome/pages/settings.css` (`margin-top: 0`) |
| History: the empty tick boxes of the selection mode showed a tick | `hune/chrome/pages/library.css` |
| Extensions: the page background was the older sand `--bg`, not the page surface of the other pages | `hune/chrome/pages/extensions.css` |
| Bench: a session whose web content process never came up (every local page "Waiting for 127.0.0.1", issue #49) is thrown away and restarted, up to three times | `hune/visual.ts` |
| Bench: a page still busy after 20 s is reloaded once, logged | `hune/visual.ts` |
| `hune://test` shows every token and shared component of the redesign (the old sheet used Floorp-era settings classes) | `hune/chrome/pages/hune-test.*` |

## Screens

"New" in the first column is a screen added by this task.

### Main window (mock-up 01)

| Screen | Day | Night | Verdict |
| --- | --- | --- | --- |
| window-new, sidebar-tabs, sidebar-pinned, sidebar-sleeping, folder, folder-folded | ok | ok | bench: pinned sites show a globe (local pages have no icon) and the page card is the bench's plain page |
| sidebar-mockup | ok | ok | question: the address bar sits centred at 720 px (T1b default) where the mock-up draws it across the bar |
| sidebar-right | ok | ok | ok |
| compact-peek, compact-hidden (new) | ok | ok | fixed in `features/refonte-final`: the sidebar has its own raised surface, clipped rounded corners and the shadow, at the page card's height |
| address-side, address-side-hidden, address-side-reduced (new) | ok | ok | ok (reduced: window controls and buttons on one 32 px row) |
| bookmarks-bar, find-bar, update-dot, split-view, glance, palette | ok | ok | ok |
| spaces, spaces-tip, spaces-icons, space-edit, space-new | ok | ok | ok |
| space-theme-gradient, -plain, -rose | ok | ok | question: panel wording differs from the mock-up (Fond / Givré / Repères in the mock-up, Arrière-plan / Verre dépoli / Halo in the build) |
| loading | ok | ok | ok (the gust line and the space background) |

### First launch (mock-up 02)

| Screen | Day | Night | Verdict |
| --- | --- | --- | --- |
| welcome-theme | ok | ok | question: the mock-up draws three previews with "Comme Windows" ticked; the build ticks the bench's theme |
| welcome-language | ok | ok | question: the mock-up writes "Détectée" on the detected language |
| welcome-import | ok | ok | bench: the fixture holds one browser; the mock-up shows four and the counts. Button reads "Import and continue" in French (see English left) |
| welcome-search | ok | ok | question: the mock-up lists DuckDuckGo, Qwant, Ecosia, Brave, Google, Bing, Wikipedia and "Autre moteur"; the build lists You.com and Startpage instead of Wikipedia and "Autre moteur" |
| welcome-adblock | ok | ok | ok |
| welcome-spaces | ok | ok | ok (English space names, see below) |

### Settings (mock-up 03)

| Screen | Day | Night | Verdict |
| --- | --- | --- | --- |
| settings-general, -appearance, -tabs, -search, -privacy | ok | ok | fixed (title clipped); question: the mock-up shows "Sites jamais mis en veille: Gérer" where the build has the inline field and list; "Revoir l'accueil" vs "Fenêtre de bienvenue" |
| settings-advanced, -downloads, -passwords, -shortcuts, -about | ok | ok | ok (no mock-up: read against the rules) |
| settings-general-profile, -search-palette, -tabs-memory, -tabs-links, -tabs-backup | ok | ok | ok |
| settings (width, "Up to 720 px") | ok | ok | question: the mock-up reads "Jusqu'à 1 120 px"; T1b's range is 360 to 1200, default 720 |

### Menus (mock-up 04)

| Screen | Day | Night | Verdict |
| --- | --- | --- | --- |
| menu-main, menu-main-update | ok | ok | question: the build's menu is a little wider than the mock-up's; English labels (see below) |
| menu-main-history (new) | ok | ok | fixed in `features/refonte-final`: Firefox's own sub-view header is hidden (`menus.css`), the view keeps one header with a back arrow; it still replaces the main view instead of opening beside it (a panel view cannot open beside; the recently closed tabs show once there are some) |
| menu-tab, menu-page, menu-spaces, menu-layout, menu-layout-address-side | ok | ok | ok |
| panel-downloads, panel-urlbar, panel-ctrl-tab | ok | ok | ok |

The popup captures come from the runner's screen (1024 x 768, taskbar
visible): the window is smaller than at 1440 x 900.

### Library, extensions, memory (mock-up 05)

| Screen | Day | Night | Verdict |
| --- | --- | --- | --- |
| history | ok | ok | fixed in `features/refonte-final`: coloured icons where Places has one (the bench now seeds icons), a coloured letter tile otherwise. Still different: the space dot and the "Tous les espaces" filter; the bench's own local page appears in the list |
| history-select (new) | fixed | fixed | fixed (tick boxes); the mock-up's selection bar matches |
| bookmarks | ok | ok | the bench now seeds nested folders (Imported > Trips > Maps, Reading) and the tree opens its first two levels; coloured icons. The breadcrumb is not drawn |
| downloads-page, downloads-states (new) | ok | ok | ok: in progress, paused, blocked and done lines match. A paused line shows a bar the mock-up does not draw |
| passwords, passwords-detail (new) | ok | ok | ok (reused tags, detail, hidden password) |
| passwords-signed-in, passwords-refused (new) | ok | ok | ok: the test stub (`hune.test.reauth`, test builds only) shows the password after "sign-in" and keeps it hidden with the toast after a refusal |
| extensions-installed (new), addons | fixed | ok | fixed (page surface); the bench's hand-made extension is listed with its toggle. The mock-up's three extensions with an open row are not seeded |
| memory | ok | ok | ok |
| memory-spaces (new) | ok | ok | bench: tabs added in the background have no content process, so lines read "0 MB, Built in" and the title is the address; real figures cannot be seeded |
| hune-test-* (new, 10 sections) | ok | ok | ok: colours, interface and space colours, radii and shadows, type, buttons, controls, header and lists, dense lists, menus and dialog, cards |

### Other pages

| Screen | Day | Night | Verdict |
| --- | --- | --- | --- |
| newtab-dunes, -colour, -gradient, -photos | ok | ok | ok (no mock-up) |
| config, error-cert, error-network, preferences | ok | ok | ok |
| default-reminder | not captured | not captured | listed in the report as not covered (3rd launch of a registered copy) |

### Not covered, and why

See `NOT_COVERED` in `hune/visual.ts` (also in the report): the uBlock
Origin popup, a link context menu, Ctrl+Tab held down, a photo background
before the pack is fetched, the default browser reminder, hover and focus
animations.

## English left in the French run

Found on the captures of the French run 47607915352 (the 10 other languages
share the same files). **Fixed on `features/refonte-final`.**

- **Why T9's test missed it.** `locales_pages_test.ts` read only literal
  `t("...")` and `tr("...")` calls and a few `label:`/`hint:` fields. The
  missing text was built elsewhere: the choices of an option array
  (`["left", "On the left"]`, `[0, "Ask each site"]`), the notes of a table
  (`"DuckDuckGo": "Does not follow you"`), the tuples of the first-launch
  space ideas, labels passed to a helper (`ibtn("folder", "Open the folder")`,
  `searchField("Search passwords")`, `field("Username")`), a ternary
  (`c?.sources ? "Import and continue" : "Continue"`) and the main menu's
  `tr(page.label)` where the label is a variable (`"Bookmarks"`,
  `"Downloads"`, `"Passwords"` were in the pages file but not in the
  window's table). The default space names went through `t(name)` but
  "Work" and "Studies" were not in the pages files.
- **The test now reads all of those** (`addBuiltStrings`). Before the
  translations it failed with 95 missing strings per language; after, it
  passes. Strings that are not words (key names, Quad9, Mullvad, SQL) are
  listed as exceptions.
- **Translated in the 11 languages:** the settings choices (side, address,
  top bar, speed, text size, history, permissions, proxy, space icons), the
  permission labels and hint, "Customise...", "Search passwords",
  "Username", "Password", "Site", "All time" and the other periods, the
  menu's "Bookmarks", "Downloads", "Passwords", "Extensions", the first
  launch notes ("Does not follow you"...), the colour names, "Import and
  continue", "Open Hune", the space names "Work" and "Studies", the
  download and password tooltips, the file picker titles and the keyboard
  shortcut line "Go to space 1 to 9".
- **Still English on purpose:** `hune://test` (test builds only), the names
  of search engines and brands.
- **To check on the final French run:** the 10 other languages are
  machine-drafted, as before; only French is read.

## Bench notes

- Local pages that waited for ever ("Waiting for 127.0.0.1") hit whole
  shards: 2 of 4 in each earlier run. The cause is a session whose web
  content process never starts; every local page of that session waits.
  The bench now loads one local page first and starts a new session if it
  is not drawn in 40 s. The final run restarted 2 of 4 sessions once each
  (no page reload was needed after that): the cause is not removed, the
  bench recovers from it.
- Marionette not opening its port on the runner: three start attempts, each
  with a new profile.
- Menus and panels come from the runner's screen; they are captured at 100 %
  only.

## Final run (`features/refonte-final`)

Windows CI run 47614251774 (`-f test=true -f lang=fr-FR`): green, all jobs
(build, test, 4 visual shards, merge). Day 1x captures read: history submenu
(one header "Historique" with a back arrow, no second header), compact peek
(floating card with shadow, aligned on the page card, rounded), history
(coloured icons, the bench's local page keeps a globe). The bookmarks
capture of that run showed no sub-folders (the tree opened only along the
selected path); the tree now opens two levels, to be read on the next run.
Night captures: no error, not read one by one.
