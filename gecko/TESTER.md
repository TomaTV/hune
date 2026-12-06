# Testing Hune (Gecko) on Windows

Everything the cloud session (Linux) cannot check is here. Times are
estimates. When a check fails, write the exact error in
`gecko/JOURNAL.md` (or send it to me).

## v1 candidate: what only you can check (a few hours of real use)

> This list will be redone after the redesign (`design/refonte/PLAN.md`), for the single installer tested at the end.

Everything a script can see was checked on 2026-12-05
(`docs/verification-v1.md`). Left for you, in order:

1. **Feel.** Start, first window, opening and switching tabs, scrolling a
   long page, the day/night cross-fade. Anything that hesitates, write down
   where.
2. **Speed against Zen.** The same five sites in both; note which one
   feels slower and how it shows (blank page, late images, typing lag).
3. **Your accounts.** Google sign-in (password step), YouTube, Netflix and
   Spotify (turn DRM on in Settings > Privacy first), one video call
   (Meet or Discord).
4. **Zen import.** Settings > Import > Zen (or `hune/migrate-profile.ts`,
   3m): bookmarks, history, open tabs and passwords all there, nothing
   twice.
5. **Memory after a few hours.** Hune's memory page and the Task Manager,
   next to Zen with the same tabs. Write both figures (question Q6 of the
   verification).
6. **Ads.** uBlock Origin ticked in the welcome tour: a news site without
   ads, and the Settings switch says it is on.
7. **French by default.** Menus, context menus (right click a tab, a link,
   a page), the find bar (Ctrl+F) by day and by night.
8. **Compact mode** (Ctrl+B), all three choices, with and without
   bookmarks on the bar: nothing cut at the top of the tab list or the
   page, the bar comes back at the edge.
9. **The first site and the first PDF.** Several times: start Hune, open
   a website, then a PDF from your disk. If a tab stays blank (white,
   "Waiting for…" or "about:blank"), note it, then restart Hune: it is
   what the CI hits now and then (#49), mostly in French or German. If
   you see it once, the v1 waits.
10. **Installer and default browser.** Install, Settings > Default apps
    shows Hune, links from another app open in Hune.

## 1. Get the portable build (5 min)

**Option A: the CI build (recommended).**

1. Open https://github.com/hune-browser/hune/actions and the workflow
   "Hune Gecko: Windows portable": the last successful run on the `gecko`
   branch. Sign in to GitHub: artifacts download only for a signed-in
   account. Artifacts are kept 14 days (3 before run 8).
2. At the bottom, under *Artifacts*: download
   `Hune-…-windows-x86_64-portable.zip` (about 145 MB).
   GitHub wraps it in a second zip: unzip twice.
3. You should get a `Hune\` folder with `hune.exe` in it. Nothing is
   installed: the folder runs from anywhere (a USB stick too), and the
   profile goes to `%APPDATA%\Hune`. Windows may say "Windows protected
   your PC" (the exe is not signed): *More info*, *Run anyway*. A school
   computer that blocks unknown programs will refuse it; use your own.

To start a new run (the workflow is not on `main` yet, so there is no
"Run workflow" button): change `gecko/ci/RUN` on the `gecko` branch and
push. Nothing else starts the CI. Once the workflow is on `main`, the
*Run workflow* button works (pick the `gecko` branch).

**Option B: build it yourself (15 min the first time).**

```powershell
winget install DenoLand.Deno      # or https://github.com/denoland/deno/releases
git fetch origin gecko
git checkout gecko
cd gecko
deno install
deno run -A hune/package.ts --target windows
```

Result: `gecko\_dist\hune-package\Hune-…-windows-x86_64-portable.zip` and
the unpacked folder `gecko\_dist\hune-package\windows\Hune\`. Without
`--rcedit`, `hune.exe` keeps Floorp's icon (everything else is Hune's).

## 2. First start (5 min)

1. Start `Hune\hune.exe`. SmartScreen may warn (unsigned binary): "More
   info" → "Run anyway".
2. Check:
   - [ ] The window opens, title "… — Hune", not "Floorp".
   - [ ] The profile is created in `%APPDATA%\Hune\` (type `%APPDATA%\Hune`
         in Explorer) and **no** `%APPDATA%\Floorp` folder appears.
   - [ ] The default search is DuckDuckGo (address bar: "Search with
         DuckDuckGo").
   - [ ] uBlock Origin is **not** installed before the welcome tour ends
         (`about:addons`): it is offered in the tour (section 3,
         step 3).
   - [ ] `about:policies`: status "Active", no error.
   - [ ] Taskbar icon: Hune's night tile (if the build comes from the CI).
3. Close and start again: the tabs come back (only the active tab loads).

## 3. Video, calls, everyday sites (15 min)

- [ ] YouTube at 1080p (MSE), a live Twitch stream.
- [ ] A test call on https://meet.jit.si (camera and microphone: the
      permission prompts show). A few minutes after the first start,
      "OpenH264" should be listed in `about:addons` > Plugins (the cloud
      cannot download it); tell me if not.
- [ ] Gmail or Outlook web, Google Docs, Discord web, GitHub.
- [ ] Netflix/Spotify: **expected broken** (DRM off by default,
      `media.eme.enabled = false`). It can be turned on in the settings:
      this tests the switch, Hune requests no licence.

## 3a. Day and night theme (5 min)

- [ ] On first start the theme follows Windows (Settings → Personalization
      → Colors → light/dark mode). Change the Windows mode: Hune follows
      without a restart.
- [ ] The half-disc button at the top right cycles system → day → night;
      web pages follow too (a site with a dark mode switches with it).
- [ ] New tab (Ctrl+T): the Hune logo, "Good evening" in italics, the
      search field; after a few visits, frequent sites appear below with
      their icons.
- [ ] Main menu (≡) at night: dark from the **first** opening. In the cloud
      (no compositor) the first opening was light and the second right:
      tell me what you see on Windows.
- [ ] Typing about:hub or hune://hub opens Hune's settings (about:settings),
      in Hune's colours (sand by day, dark night).
- [ ] Red Hat Display in the tabs and the address bar (not Segoe UI).

## 3b. Layout (5 min)

- [ ] Vertical tabs on the left, "New Tab" at the top, a "TODAY" heading
      above today's tabs ("EARLIER" for tabs restored from another day).
- [ ] At the top: sidebar button and reload on the left, a wide centred
      address bar, then extensions, theme, menu, and Windows'
      **minimise / maximise / close** buttons on the right (not visible in
      the cloud: no window manager).
- [ ] Back/forward only appear when you can go back.
- [ ] Ctrl+Shift+S: compact mode, sidebar and top bar hidden; the pointer
      at the left edge brings the tabs back, at the top edge the address
      bar. Ctrl+Shift+S again to leave.
- [ ] The page is a card with rounded corners and a margin around it; in
      full screen (F11) or full-screen video, no margin.

## 3c. Features (10 min)

- [ ] Ctrl+K: the command palette opens (tabs, history, commands, search).
      Escape closes it.
- [ ] Ctrl+Tab (hold Ctrl): a panel with tab **previews** (black in the
      cloud, no compositor). Tell me if a blue outline is left around the
      selected preview.
- [ ] Bottom left: "Personal" (or the name chosen during onboarding) and
      one dot per space. "+" creates a space (a dialog opens), a click on a
      dot switches space, the wheel goes to the next/previous space, a
      right click on the name renames it. Floorp's spaces button must
      **not** appear at the top right, even on the 2nd or 3rd start.
- [ ] Right click on a tab → add to a group: the group appears in the
      vertical list.
- [ ] Right click on a tab → split view with another tab.

## 3d. Onboarding on first start (10 min)

On a **new** profile (delete `%APPDATA%\Hune` or start `hune.exe -P` and
create a profile). Keep Chrome, Edge or Firefox installed: this is the
import test.

- [ ] On first start a "Welcome to Hune" tab opens by itself. It does not
      come back on the next start.
- [ ] Step 1: Follow the system / Day / Night change the theme at once,
      page and window.
- [ ] Step 2 (import): your installed browsers appear as cards (Google
      Chrome, Microsoft Edge, Firefox…). "Import…" opens the import wizard.
      Import from Chrome **and** from Firefox: bookmarks, history,
      passwords. Tell me what is missing. (No other browser is installed in
      the cloud: I only saw "No other browser found".)
- [ ] Step 3: search engines as pills, DuckDuckGo selected with a
      "Recommended" badge, Google and Bing listed too; picking another one
      changes the address bar.
- [ ] Step 3: "Block ads (uBlock Origin)" is ticked. Finish the tour:
      uBlock Origin is in `about:addons` within a minute, allowed in
      private windows. On another new profile, untick it and finish: no
      uBlock Origin.
- [ ] Step 4: Sidebar / Compact; Compact hides the bars at once.
- [ ] Step 5: type two space names (e.g. Work, Home), continue: bottom
      left, the first space has the first name and the second exists.
- [ ] Step 6: "Make Hune the default" opens Windows' default apps on
      Hune's page (installed build, 3o); the portable build says to use
      the installed version, that is expected.
- [ ] "Start browsing" leads to Hune's new tab. Typing `about:welcome`
      starts onboarding again. "Skip" at any step ends it.

## 3e. Settings (10 min)

- [ ] Menu ☰ > Settings opens Hune's settings page, not Firefox's. Same
      with the gear at the bottom of the sidebar: tell me which one opens.
- [ ] Type `hune://settings` then `hune://config` in the address bar: each
      page opens (the address shown stays `about:…`, that is expected).
- [ ] In the settings: the search filters ("cookie", "dns"), every switch
      moves, the theme changes at once.
- [ ] Change 3 settings (e.g. secure DNS Quad9, tabs sleep after 1 h, DRM
      on), close Hune **normally**, start it again: they are kept.
- [ ] "Make default": Windows' default apps page opens on Hune's page
      (installed build, 3o; the portable build says to use the installed
      version).
- [ ] "All settings" opens the full settings, in Hune's colours.
- [ ] With DRM on: do Netflix or Spotify work? (Widevine is downloaded
      from Google only if you turn it on; tell me whether it works.)

## 3f. Everyday use (10 min)

- [ ] Ctrl+Shift+P: a private window, dark and tinted violet, Hune logo
      (no Floorp, no fox).
- [ ] A page that does not exist (e.g. `https://hune-test.invalid`): error
      page in Hune's colours, Hune drawing.
- [ ] Ctrl+F, Ctrl+H, Ctrl+Shift+Y, right click on a page and on a tab:
      everything readable by day and by night.
- [ ] Open a PDF: it follows the theme. A "PDFs just got easier" bar may
      show once: close it, tell me if it comes back.
- [ ] Windows in French: the menus (☰, right click, Settings) are in
      French on the first start and say "Hune", never "Firefox" or
      "Floorp" ("À propos de Hune", "Paramètres de Hune"). Hune's own
      pages (welcome, new tab, settings) are in French too.
- [ ] Welcome page (new profile): "Langue" shows Français; pick Deutsch:
      the page and the menus switch to German at once; the last step
      offers "Hune neu starten"; after it everything is German (also
      "HEUTE" in the tab list).
- [ ] Firefox's settings (about:preferences) > Language: the 12 built-in
      languages are listed, the one picked in Hune's settings is selected;
      pick another, restart: menus and Hune's pages in that language.
- [ ] Bookmarks of a new profile: no "Mozilla Firefox" folder, nothing in
      the bookmarks bar.
- [ ] Menu ☰ > About: "Hune, par Flukx Studio" and the not-affiliated
      line; no other Firefox, Floorp, Mozilla or Ablaze in the window.
- [ ] Explorer > hune.exe > Properties > Details: company "Flukx Studio",
      product "Hune"; Task Manager shows Hune, not Floorp.
- [ ] Menu ☰ > About: Hune's starry night background, no jellyfish.

## 3g. Mods (5 min)

- [ ] Settings > Extensions & mods: three mods offered (quiet tabs, no day
      headings, thin scrollbars).
- [ ] "Add" on "No day headings": "Today / Earlier" disappear from the tab
      list at once.
- [ ] Turn the mod's switch off: the headings come back. Turn it on, quit
      and start Hune again: the state is kept.
- [ ] "Open the mods folder" opens Explorer on the folder; a `.css` file
      you drop there appears in the list.

## 3h. Top bar, bookmarks, history (10 min)

- [ ] No buttons at the bottom left of the sidebar except the spaces.
- [ ] Top right: theme, a settings gear (opens Hune's settings), the menu.
- [ ] The extensions button is inside the address field, on the right;
      it opens the extensions panel.
- [ ] The bookmarks bar is under the address bar; Ctrl+D on a page adds it
      there (choose the bookmarks bar folder). In compact mode it hides
      with the top bar.
- [ ] Ctrl+H opens Hune's History page: days, search, the × on a row
      removes it, "Clear recent history…" opens the dialog.
- [ ] Ctrl+Shift+O opens Hune's Bookmarks page: open a folder,
      rename a bookmark (✎, Enter), delete one, "New folder", "Import…".
- [ ] Menu ☰ > History > Manage history opens the same History page.

## 3i. Polish and languages (10 min)

- [ ] Top right: minimise / maximise / close in Hune's style (no grey
      squares), close turns red on hover; double click on the empty top bar
      maximises.
- [ ] Address field at rest: the shield, the address (on the left), the
      extensions button, nothing else; it starts on the same line as the
      page, also once Back appears. Copy and the star appear on hover or
      when typing; the star stays when the page is bookmarked.
- [ ] Tab list: even rows, the selected tab's pill lines up with "New
      Tab", icons and "TODAY" on one column; × only on the selected or
      hovered tab.
- [ ] Settings > General > Language: pick Español, then 日本語, then
      العربية (the page is right to left). New tab, settings, history and
      the menus follow; "Restart Hune" finishes the switch (Arabic: the
      window turns right to left after it). Back to English. Tell me any
      translation that reads wrong.
- [ ] Language "Automatic" with Windows in French: pages and menus in
      French.

## 3l. Big pass (25 min)

- [ ] Ctrl+Alt+wheel on a page: it zooms around the pointer, the wheel
      then moves around; Escape: back to 100 %. Right click > "Zoom here"
      does the same.
- [ ] Address field: copy button, then "Without tracking" in the toast on
      an address with `?utm_source=x`: the pasted address has no
      `utm_source`. The star is always there.
- [ ] Ctrl+B: compact mode on and off. Settings, Layout, "Compact mode
      hides": try Top bar and Tabs. In a page editor (Gmail, a forum),
      Ctrl+B makes bold and does not hide the bars.
- [ ] New tab, day and night: dunes picture, clock, search with your
      engine's icon; "node.js" searches, "example.com" opens. Panel
      (bottom right): Plain, then Your image (pick a photo): it shows in
      another open new tab too.
- [ ] Settings, Import (Firefox installed, closed, then open): bookmarks,
      history, cookies (still signed in to a site), open tabs (asleep).
      Chrome or Edge: bookmarks and history; passwords through the CSV,
      then "Delete the file". `%TEMP%` has no `hune-import-*` folder after.
- [ ] Import from Zen or Firefox with a big history: "History to bring"
      is "Last 90 days" by default, "Everything" brings all of it; the count
      climbs while the window stays usable. No file picker opens by itself:
      passwords show "Skipped" (grey, not red) until you click "Choose the
      passwords file". The profile's extensions are a ticked list: nothing
      installs until "Install the selected extensions". Chromium: names only.
- [ ] Spaces: "+": choose "Work", change the icon and the colour, Create:
      the window takes the colour; a private window stays violet. Double
      click the space name: the card for that space.
- [ ] Shield in the address field: safety only (connection, tracking
      protection, permissions). Allow the camera on a site: it is listed
      with a Remove button.
- [ ] Menu top right: Zoom, Reader view (on an article, Hune's colours),
      Translate (on a page in another language).
- [ ] Tabs left asleep since yesterday: "Earlier · n asleep" with a
      chevron at the end of the row; click the heading: they show (chevron
      down); click again: folded.
- [ ] Selected tab in a space with a colour: its background takes the
      colour, no mark on its left edge. Night: its icon and × readable.
- [ ] Extensions button with no extension: Hune's words and gust line,
      no picture or recommendations from Firefox.
- [ ] Settings > All settings: no Mozilla account, Sync, Firefox
      Suggest or Floorp hub.
- [ ] Motion: a page loading shows a dusk arc turning in its tab and a
      gust of light under the address field. Download a file: the arrow
      drops into the downloads button, a dusk ring fills, a check rises at
      the end. Ctrl+D then Save: a small "Saved" note in Hune's colours,
      the star turns dusk (no blue). Theme in the menu: day and night
      cross-fade. Switch space: the tab list slides in and the colour
      glides. A new tab slides in. Windows "Show animations" off: none of
      this moves.
- [ ] Ctrl+Alt+Z does nothing (zen mode removed).
- [ ] Removal pass: right click a tab: no "Open in external browser",
      no private container, no empty line. Right click a link: no "Zoom
      here", no container items. Menu > Help: Get Help, Troubleshoot
      Mode, More Troubleshooting Information, About Hune only. Spaces,
      split view, Ctrl+K and F2, tab sleep and mods still work.

## 3m. Move your Zen session into Hune (15 min)

Copies cookies (signed-in sites), saved passwords, site data, site
permissions and certificate exceptions from Zen's profile into Hune's.
Settings, add-ons, Zen's interface styles, bookmarks, history and tabs stay
as they are in Hune (Settings, Import brings bookmarks, history and tabs).

1. Start Hune once if you never have, then close it.
2. Close Zen: every window, then `Ctrl+Shift+Q` if one is left. Close
   Hune. In Task Manager (`Ctrl+Shift+Esc`), no `zen.exe` and no
   `hune.exe` remain.
3. In PowerShell:

   ```powershell
   cd C:\Users\devul\Desktop\PROJET\Hune\gecko
   deno run -A hune/migrate-profile.ts
   ```

   It writes nothing. Check the two lines `From` (a folder under
   `%APPDATA%\zen\Profiles`) and `To` (under `%APPDATA%\Hune\Profiles`),
   then the list: cookies.sqlite, logins.json, key4.db, cert9.db,
   permissions.sqlite, storage/default. "is running" or "looks open":
   go back to step 2. "Primary password: Zen has one": Hune will ask for
   that same password to show or fill the passwords.
4. Same window:

   ```powershell
   deno run -A hune/migrate-profile.ts --apply
   ```

   It ends with "Done." and the two folder names to restore from. Keep
   that window open.
5. Start Hune and check:
   - [ ] 2 or 3 sites you use signed in on Zen (mail, GitHub, a forum):
         still signed in, no login page.
   - [ ] A site that remembered something locally (a theme, a draft):
         still there.
   - [ ] `about:logins` in the address field: your Zen passwords are
         listed.
   - [ ] Hune's own settings, uBlock Origin and spaces are unchanged.
6. To go back: close Hune; in Explorer, `%APPDATA%\Hune\Profiles`: rename
   the profile folder (for example `xyz.default-release`) to
   `xyz.default-release.migrated`, then rename
   `xyz.default-release.backup-<date>` to `xyz.default-release`. The exact
   names are the last two lines of step 4. Start Hune.
7. Once everything works for a few days, delete the
   `….backup-<date>` folder (it holds Hune's old cookies).

## 3n. Install folder and updates (15 min)

Title bar without the Windows App SDK files (`Microsoft.*.dll`):

1. Type `hune://config` in the address field, Enter. Search
   `widget.windows.windowsappsdk.enabled`, double-click it: it shows
   `false`.
2. Close Hune (`Ctrl+Shift+Q`), start it again.
3. Check:
   - [ ] Minimise, maximise and close at the right of the top bar work.
   - [ ] Pointer on maximise: Windows 11's snap layouts appear.
   - [ ] Drag the window by the top bar; double-click the top bar
         maximises and restores.
4. Back in `hune://config`, double-click the pref again (`true`).
   Tell the agent "same" or what changed: same means the DLLs can go.

Updates (once a first signed release and a newer one exist):

1. Unzip the older release into a folder in your user folder (not
   Program Files), start its `hune.exe`, wait one minute.
   - [ ] A small orange (day) or violet (night) dot on the menu button at
         the top right.
2. Open the menu.
   - [ ] First entry: "Mise à jour prête, redémarrer pour l'installer".
3. Click it.
   - [ ] Hune closes; no black window flashes.
   - [ ] Hune opens again by itself within about 10 seconds, same tabs.
   - [ ] `HUNE-BUILD.txt` in the install folder shows the newer version;
         no `Hune.old` or `Hune.update` folder next to it.
4. `Ctrl+Shift+J` (browser console), type `hune-update` in its filter:
   - [ ] "update installed: Hune <newer version>".

## 3o. Installer (15 min)

Tested by the CI and by the agent without a window (silent install,
registry, upgrade, uninstall: JOURNAL.md 2026-12-03 Installer). What only
a person can see:

1. On https://github.com/hune-browser/hune/actions, workflow "Hune Gecko:
   Windows portable", last green run on `gecko`, under *Artifacts*:
   download `Hune-…-windows-x86_64-setup.exe` (about 100 MB, unzip once).
2. Double-click it. SmartScreen ("Windows a protégé votre ordinateur"):
   *Informations complémentaires*, *Exécuter quand même* (not signed yet).
   - [ ] First window "Choix du Mode d'Installation": click
         "Installer seulement pour moi (recommandé)". No admin prompt.
   - [ ] The window title is "Installation - Hune", texts in French, Hune's
         icon top right. Tell me how the wizard looks (screenshot).
   - [ ] "Dossier de destination" shows
         `C:\Users\<you>\AppData\Local\Programs\Hune`. *Suivant*.
   - [ ] "Tâches supplémentaires": "Créer une icône sur le Bureau", not
         ticked. *Suivant*, *Installer*, then *Terminer* with "Exécuter
         Hune" ticked: Hune opens.
3. Start menu: type `Hune`.
   - [ ] "Hune" with Hune's icon; it starts Hune. Pin it to the taskbar,
         start Hune from the pin: one taskbar icon, not two.
4. Windows: *Paramètres* > *Applications* > *Applications par défaut*.
   - [ ] "Hune" is in the list, with its icon. Click it: `.htm`, `.html`,
         `.pdf`, `HTTP`, `HTTPS` (and `.shtml`, `.xht`, `.xhtml`) are
         listed. Nothing changed by itself: your current browser is still
         the default.
5. In Hune: Menu ☰ > Settings, "Make default".
   - [ ] Windows' *Applications par défaut* opens directly on Hune's page.
         Choosing Hune there for HTTPS is up to you; if you do, a link
         clicked in another app opens in Hune.
6. *Paramètres* > *Applications* > *Applications installées*.
   - [ ] "Hune", "Flukx Studio", version `0.1.0-gecko.N`, Hune's icon.
7. Upgrade: open a few tabs and add a bookmark, close Hune, run the same
   setup again (or a newer one); if the mode is asked, "Installer
   seulement pour moi".
   - [ ] No question about the folder; Hune starts with the same tabs and
         bookmark.
8. Uninstall: *Applications installées*, `…` next to Hune,
   *Désinstaller*, *Désinstaller*.
   - [ ] Question "Supprimer aussi vos données Hune sur cet ordinateur … ?":
         answer *Non*.
   - [ ] `C:\Users\<you>\AppData\Local\Programs\Hune` is gone, "Hune" is
         gone from the Start menu and from *Applications par défaut*.
   - [ ] `%APPDATA%\Hune` (type it in Explorer's address bar) still holds
         your profile; installing again finds your tabs and bookmarks.
9. If you used the portable zip before on this PC: does the installed Hune
   open your old profile or an empty one? Tell me (Firefox keeps one
   profile per install folder; `about:profiles` lists both).

## 3p. Day session fixes, 2026-12-04 (10 min)

On the build of `gecko` after 2026-12-04 (installer or zip):

- [ ] Installer: does it install as before (it now needs about 256 MB of
      memory to unpack); note its size.
- [ ] Ctrl+Tab: the selected preview has an orange (day) or violet
      (night) border, no blue.
- [ ] Right click a space > edit: the dialog has Hune's colours day and
      night, a dark (day) or sand (night) Save button, says "space".
- [ ] Right click a link: "Open Link in Split View" and "Copy Clean Link"
      without "(M)" or "(U)".
- [ ] Open a PDF: no "PDFs just got easier" bar.
- [ ] Passwords page (about:logins): text in a normal font, nothing odd.
- [ ] Settings, Tabs & spaces: Backup of tabs and spaces. Save now adds a
      line to the list; Restore (click twice) brings the tabs of that copy
      back; the cross deletes it. Automatic backup switches off and on.
- [ ] Settings, Search: the command palette switch and the three
      "Palette finds" switches change what F2 suggests.
- [ ] Settings, Tabs & spaces: links that ask for a new window, tab
      previews in the taskbar (Windows), quit on the last tab of a space,
      reset spaces, sleep memory (GB), free memory when idle. General:
      Profile folder opens in Explorer.

Afternoon fixes (same build or later):

- [ ] In Google Docs or Slack: Ctrl+K inserts a link (no palette),
      Ctrl+H is find and replace (no history), Ctrl+B is bold. On a plain
      page (Wikipedia): Ctrl+K opens the palette, Ctrl+H the history
      page, Ctrl+B compact mode (not the bookmarks sidebar).
- [ ] Settings > Search > Search suggestions: the switch turns on, and
      typing in the address bar shows the engine's suggestions.
- [ ] A space with its own cookies: sign in to a site there; Alt+click a
      link to that site: the Glance is signed in too. Save a snapshot of
      that space, close its tabs, open the snapshot: still signed in.
- [ ] Swipe on a touchpad over the spaces switcher: one space per swipe.
- [ ] Copy the address button on `https://user:pw@example.com`: the
      pasted address has no `user:pw@`.
- [ ] A sleeping tab on Hune's history page, switch the language in
      Settings: its title changes without waking it.
- [ ] Settings > Tabs & spaces > Sites that never sleep: add
      `www.YouTube.com/watch`: it shows `youtube.com`. On the memory
      page, a YouTube tab says "Let this site sleep", and "Put the other
      tabs to sleep" leaves it awake. The fourth meter shows the MB given
      back; clicking a row switches to that tab.
- [ ] Settings > Shortcuts: Change on "Compact mode", press Ctrl+Alt+U:
      refused, it names what uses it. Press Ctrl+Alt+J: shown at once.
      On a page, Ctrl+Alt+J toggles compact mode and Ctrl+B does nothing
      of Hune's. Turn off "History": Ctrl+H does nothing. Restart: both
      kept. Reset: Ctrl+B and Ctrl+H work again.
- [ ] Accessibility (#31, `docs/accessibility.md`): with NVDA, Tab
      through the sidebar, the top bar, Settings and the palette (Ctrl+K):
      every control is read with a name and its state (switches "on" or
      "off"). Windows "Show animations" off: no slide or fade on the
      copy toast, the zoom pill, the space card.
- [ ] Update (needs a release newer than the build): with an antivirus
      running, restart to update; `install.log` in the profile's
      `hune-update` should say "installed" or a clear reason. If it fails,
      the menu now offers the installer at the next start.

## 3q. Visual bench: every screen, day and night (2 min to read)

One command takes a capture of every screen, day and night, at 100 % and
200 %, and writes one page to look at them all. Nothing is clicked on your
computer: the windows are headless, the pages are local, no data of your
browsers is read. The importer still lists the browsers it finds on the
computer (names and profile counts, seen on 2026-12-05); every profile
name is replaced by "Profile N" before a capture, or no capture is taken.

On GitHub (no build on your side): run the Windows workflow with the test
pass, `gh run list --workflow hune-gecko-windows.yml`, then
`gh workflow run hune-gecko-windows.yml --ref <branch> -f test=true`
(the run has `build`, then `test` and four `visual` shards, theme by scale,
in parallel, then `visual-merge`; add `-f visual=false` to skip the bench
when the interface is untouched). The
artifact `visual` holds `visual-report.html` and the captures; download it
and open `visual-report.html`.

On a build you already have (portable folder or installed copy):

```
cd gecko
deno run -A hune/visual.ts --bin <Hune folder> --out _dist/hune-visual
```

Useful options: `--themes night`, `--scales 1`, `--lang fr` (another
language, English by default), `--only pages`,
`--only history,palette` (a group or screen ids), `--popups` (menus and
panels, see below), `--baseline <folder>` (compare, next paragraph).

Reading the report: one block per screen, day and night side by side, one
row per scale. Click a capture for the full size. A red line under a capture
is a console error from Hune on that screen. "Failed captures" lists what
could not be taken, with the reason. "Not captured by design" lists what the
bench cannot show.

Comparing two runs: keep the `shots` folder of a run you checked by eye
(not committed: the captures are of local test pages only, but they are
big), then `--baseline <that folder>`. Every capture is compared with the
one of the same name (pixel by pixel, a few levels of noise ignored per
pixel); a screen with more than 16 changed pixels (a small icon, a border
colour) has a red frame in the report and a `diff/` image with the changed
pixels in red. A capture the baseline has and this run lacks (a screen gone,
or one that failed) is listed as "removed". `--fail-on-change` makes the
command fail when a screen changed or was removed.

`about:hune-test` (or `hune://test`) shows the buttons, switches, fields,
cards, colours and fonts of Hune on one screen, day and night. It is only in
builds made with `package.ts --test-page` (the Windows test pass does it);
release builds do not have it.

Menus and panels (main menu, tab menu, page menu, space menu, downloads,
address bar results, Ctrl+Tab): a headless window draws no popup, so these
are taken from the screen of a real window, cropped to the Hune window. That
is on by default on the Windows runner and refused everywhere else:
`--popups` stops with an error unless `CI=true` or `GITHUB_ACTIONS` is set,
because a desktop with your own windows over Hune would end up in the
captures. Elsewhere the popups are listed as not captured.

On the runner the popups are cut by its small screen (1024 x 768): the menu
is whole, the window behind it is not. The profile names the importer finds
on the computer are replaced by "Profile N" before every capture; if that
cannot be done the capture is not taken and the screen is listed as failed.
The job summary of the CI run gives the number of captures and failures. The new tab is captured with its clock
and date off (they change every run and would mark every comparison).

Not covered:

- the uBlock Origin popup, installed and not installed (the add-on comes
  from addons.mozilla.org, the bench has no network, and an extension popup
  cannot be opened by script);
- the link context menu (a trusted right click needs the OS pointer; the page
  and tab menus are captured);
- Ctrl+Tab held down (the switcher opens by script only);
- the new tab with a photo of the pack or your own picture (the pack is
  downloaded on demand, a custom picture is a user file);
- the default browser reminder on a portable copy (it shows on a copy
  registered by the installer: on the installed copy of the CI it is taken);
- animations, hover and focus states (one still capture per screen).

## 4. Memory (20 min, later)

Protocol of note 19 §11: `gecko/docs/light.md` gives the commands.

## Known broken or incomplete

See `gecko/HANDOFF.md`, section "Broken or unverified".

## 3j. Daily features (20 min)

- [ ] Ctrl+T: the window blurs, the address field floats in the middle
      and has the cursor. Type an address, Enter: it loads, the blur goes.
      Ctrl+T then Escape: back to the tab you were on, no empty tab left.
- [ ] The "+" at the top of the tab list opens the normal new tab page
      (with an extension that changes the new tab page, that page).
- [ ] New tab page: clock, frequent sites, recently closed, recent pages.
      The settings button bottom right: turn on Weather, type your city.
- [ ] Alt+click a link: it opens in a card over the page. Type in a
      field of that page, then "Open in a tab": the text is still there
      (no reload). Escape closes it. Shift+click still opens a new
      window. Settings > Tabs & spaces > Glance changes the key.
- [ ] Drag a tab onto the page: the drop preview shows where it goes; make
      a split of 3 or 4. On the selected pane, top right: the arrows fill
      the split (again to go back), × takes the tab out of the split.
- [ ] Fold a tab folder: its tabs show a small moon (asleep). Pinned
      tabs show as tiles under "Essentials" in every space.
- [ ] A tab playing sound shows a sound button.
- [ ] `hune://memory`: total memory, tabs with their share; "Put the other
      tabs to sleep" works.
- [ ] Create a new space with "+": sign in to a site in it, then check the
      same site in the first space is still signed out (own cookies).
- [ ] Right click the space name: "Save a snapshot of this space", close
      its tabs, then open the snapshot again: the tabs come back asleep.
- [ ] The shield at the left of the address field: no fox picture, a
      "Forget this site…" entry that asks before removing.
- [ ] Settings > Privacy: Tracking protection says **Strict** on a new
      profile, and still after a restart. "Block ads (uBlock Origin)" can
      be switched off and on; on a profile without it, on shows
      "Installing…" and then installs it.
- [ ] A site with a cookie banner (a news site): no banner. Switch "Hide
      cookie banners" off: it comes back after a reload.
- [ ] Settings > Menus: untick "Take Screenshot": gone from the page menu.

## 3k. Review fixes (15 min)

- [ ] The address field's left edge, the bookmarks' first item and the
      page's left edge line up. "New Tab" sits just under the top bar.
- [ ] Top right: one menu button only. In it: "Theme: …" changes the
      theme each click (the menu stays open), "Memory" opens the memory
      page, "Magnifier", "Settings" opens Hune's settings. No profiles,
      AI window, web apps, restart.
- [ ] Ctrl+T: lightly blurred, a large field, no engine button, results
      say "Suggestions" (not "Floorp Suggest" / "Firefox Suggest").
- [ ] The address field never shows the engine button at its left; the
      empty field says "Search or enter address".
- [ ] New tab page: centred; add two tasks, tick one, open another new
      tab: same list; "Clear done" removes the ticked one. Night: icons
      readable.
- [ ] A tab playing sound: a small speaker at the top right of its
      favicon; click it: muted (crossed speaker). A sleeping tab: a faded
      grey favicon and a small moon at the end of its row. Collapse the
      sidebar (button top left): the sound badge on the favicon only.
- [ ] Split two tabs: in the tab list they are on two rows, in one tinted
      card, joined by a short line.
- [ ] Ctrl+Alt+M on a page with text: a round lens follows the mouse,
      sharp text; the wheel zooms (a "3×" label shows), Escape or a click
      closes. Right click a page > "Magnify here". With an AltGr keyboard
      (French, German), AltGr+M types its character and does not start it.

