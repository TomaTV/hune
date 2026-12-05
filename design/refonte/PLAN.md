# Redesign: implementation plan

From the mock-ups in this folder (open `index.html`) to Hune's code in
`gecko/`. Thomas approved the redesign on 2026-12-05, after two review
passes. Bookmarks, passwords, extensions, the main menu, first launch and
night mode are approved as a first version: do not change them beyond
this plan.

## Decisions

Thomas's answers (2026-12-05):

- **Video.** Changing tab leaves the video alone by default. A floating
  player when changing tab is an option, off by default. Leaving a space
  pauses that space's videos while music keeps playing; on by default,
  with a setting to keep everything playing. The bugs-coeur task
  currently pauses on tab change: its default must follow this rule
  (coordinate before T2 and T4 start).
- **Extensions.** A page of its own, `hune://extensions`, opened from the
  main menu; not in the settings nav.
- **Logos.** Real logos, loaded at run time and never copied into the
  repository: the search engine's favicon, and the icon read from the
  installed browser's `.exe` for import. No grey placeholders.
- **Address bar.** Both positions, on top (default) or at the head of the
  sidebar, chosen in the right-click layout menu and in Settings ›
  Appearance.
- Pinned sites (three tiles) and the theme row in the main menu stay.
- **Top bar: not settled.** Thomas will review the top bar and its
  buttons later. T1 keeps only what fixes reported bugs (native caption
  buttons, right-click menu instead of the Windows system menu) and waits
  for that review before changing the address bar or the button set.
- **Icon or text.** A clear action (copy, delete, clear, open folder,
  retry, options, edit, new folder) is an icon button with a tooltip; the
  main action of a page or one that needs a word stays text.

Second review (2026-12-05):

- **Peek.** In compact mode the sidebar slides over the page card with
  exactly its height (same top, same bottom); it never covers the top bar.
- **Address in the sidebar.** Kept. In that mode the top bar can be normal,
  reduced (32 px) or hidden (its buttons move to the head of the sidebar,
  the Windows buttons appear at the top edge on hover).
- **Address on top.** Its alignment (left, centre, right) and width are
  settings in Appearance. Default alignment: left (Thomas, 2026-12-05).
- **Switching space by its name.** A click on a space's name switches to
  it at once, without today's 500 ms delay. Renaming moves to the space's
  right-click menu; double-click no longer renames. Task T2.
- **Space icons.** Each space has an icon, chosen in Settings and in the
  theme panel; the space bar can show icons instead of dots.
- **History.** A History submenu in the main menu (show all, reopen the
  last closed tab, recently closed tabs, recent pages, clear recent
  history), and several lines selected and deleted at once in
  `hune://history`.
- **Space theme (what matters most to Thomas).** A panel, opened from the
  space bar and from Settings › Appearance, sets per space: icon, plain
  colour or gradient with its orientation, frost (blur, transparency), a
  glow in the bottom-left corner, and controls that follow the colour
  (active tab, current space, toggles, primary buttons). Mock-up
  `07-space-theme.html`, task T12.
- **Design system.** Thomas likes it; a large improvement pass comes
  later (T13).

Sizes: **S** under half a day, **M** one to two days, **L** three days or
more. Every task ends with `deno run -A hune/check.ts` and
`deno task test:host` passing (in `gecko/`), its screens added to the
visual bench, and a side-by-side check against `design/refonte/shots/`.
Never compile Gecko.

## Order

```
T0 foundation ──┬─ T1 top bar ───────────┐
                ├─ T2 sidebar, compact ──┤
                ├─ T3 main menu ─────────┤
                ├─ T4 settings ──────────┤
                ├─ T5 library pages ─────┼─ T9 translations
                ├─ T6 extensions ────────┼─ T10 visual bench
                ├─ T7 memory ────────────┼─ T11 remove Firefox page styles
                ├─ T8 first launch ──────┤
                └─ T12 space theme ──────┘   later: T13 design system pass
```

T0 runs alone because it moves shared files. T1 to T8 and T12 then run in
parallel: each owns its files and touches no file of another. T9, T10 and
T11 run after the others are merged. T13 comes after the first public
build.

## Rules that keep the tasks apart

- **Strings.** Parallel tasks write English source strings only, through
  the existing `t()` fallback. T9 translates them all in the 11 locale
  files at the end, so no two tasks edit `hune/chrome/pages/locales/*.js`
  or `hune-theme/locale.ts`.
- **Prefs.** T0 splits `hune/prefs/hune.js` into one file per area; a task
  adds prefs only to its own file.
- **CSS.** T0 splits `hune/chrome/theme/hune.css` into area files and adds
  the shared tokens and components; a task edits only its area file.
- **Routes.** T0 reserves every page name and address (`hune://…` and the
  `about:` page behind it); later tasks fill the page files only.
- **Wiring.** `hune-theme/index.ts`, `controller.ts`, `keys.ts` and
  `shortcuts.ts` belong to T2. `topbar.ts` and `appmenu.ts` are already
  wired there, so T1 and T3 change only their own modules. T1 refers to
  T2's layout menu by its id only; T5 and T7 use T2's spaces and sidebar
  through exported functions, without editing T2's files.
- **TOUCHED.md.** Each task adds its own lines to `gecko/hune/TOUCHED.md`
  in a section named after the task, so merges only append.

## T0. Foundation (M, alone, first)

Tokens, shared components and the file split that lets the rest run in
parallel. No visible change except fonts.

- `hune/chrome/theme/tokens.css` (new): the tokens of
  `design/refonte/refonte.css` (type scale, heights, radii, interface and
  space colours, shadows, motion), day and night.
- `hune/chrome/pages/ui.css` (new): buttons (danger with its rose tint),
  icon buttons and their tooltip, fields, selects, segmented controls,
  toggles, checkboxes, radios, chips, tags, lists and rows, dense 32 px
  lists, the page header. Imported by `base.css`.
- `hune/chrome/fonts/`: add JetBrains Mono (OFL, with its licence) next to
  Red Hat Display; record it in `THIRD-PARTY-NOTICES.md` and in the
  dependency notes.
- Split `hune/chrome/theme/hune.css` by its existing sections, as a pure
  move, into `frame.css`, `topbar.css`, `sidebar.css`, `menus.css`,
  `compact.css` and `misc.css`, imported in that order by `hune.css`;
  plus an empty `space-theme.css` for T12.
- Split `hune/prefs/hune.js` into `hune.js` plus empty `topbar.js`,
  `sidebar.js`, `pages.js`, `firstrun.js`, `space-theme.js`; `hune/apply.ts` appends them
  in a fixed order (with its test).
- `browser-features/chrome/common/hune-pages/url.ts`: final route table:
  `hune://settings/<section>`, `hune://history`, `hune://bookmarks`,
  `hune://downloads`, `hune://passwords`, `hune://extensions`,
  `hune://memory`, `hune://config`, and subpaths kept in the shown
  address. `about:preferences*`, `about:addons`, `about:logins`,
  `about:downloads`, `about:usage` and Floorp's hub redirect to their Hune
  page. Empty page files for the new pages, registered.
- Check: the visual bench shows no difference except the fonts.

## Files each task owns (after T0)

T0 is done on `features/refonte-t0`. Paths are under `gecko/`. A task
edits only its own files; a shared file below says how to add to it.

| Task | Owns |
| --- | --- |
| T1 top bar | `hune/chrome/theme/topbar.css`, `hune/prefs/topbar.js`, `hune-theme/topbar.ts`, `hune-site/*`, `hune-privacy/*` (site button), their tests |
| T2 sidebar | `hune/chrome/theme/sidebar.css`, `compact.css`, `hune/prefs/sidebar.js`, `hune-theme/{layout,index,controller,keys,shortcuts,sleeping-titles}.ts`, `hune-spaces/*`, `hune-tabs/*`, their tests |
| T3 main menu | `hune/chrome/theme/menus.css`, `hune-theme/appmenu.ts`, its test |
| T4 settings | `hune/chrome/pages/settings.{html,js,css}`, `settings-wallpaper.js`, `wallpaper.css`, `modules/HuneSettingsCore.mjs`, `modules/HuneDefaultBrowser.sys.mjs`, `pages_test.ts`, `settings_test.ts`; the `settings` route; prefs in its section of `hune/prefs/pages.js` |
| T5 library | `hune/chrome/pages/library.{css,js}`, `history.*`, `bookmarks.*`, `downloads.*`, `passwords.*`; the `history`, `bookmarks`, `downloads`, `passwords` routes; its section of `pages.js` |
| T6 extensions | `hune/chrome/pages/extensions.*`, `hune-mods/*`, `hune/chrome/mods/`; the `extensions` route; its section of `pages.js` |
| T7 memory | `hune/chrome/pages/usage.{html,js}` (renamed `memory.*`); the `memory` route; its section of `pages.js` |
| T8 first launch | `hune/chrome/pages/welcome.{html,js,css}`, `import.{js,css}`, `modules/HuneAdblock.sys.mjs`, `modules/HuneLanguages.sys.mjs`, new `modules/HuneFirstRun.sys.mjs`, `hune/prefs/firstrun.js`, the first-run lines of `NoranekoStartup.sys.mts` |
| T12 space theme | new `browser-features/chrome/common/hune-space-theme/`, `hune/chrome/theme/space-theme.css`, `hune/prefs/space-theme.js`, their tests |
| T9, T10, T11 | as in their sections below |
| Nobody after T0 | `hune/chrome/theme/hune.css` (imports only), `frame.css`, `misc.css`, `tokens.css`, `hune/chrome/pages/ui.css`, `base.css`, `hune/apply.ts`; until T13, a change to them is a question for Thomas |

Shared files and how to add to them:

- **Routes** (`browser-features/chrome/common/hune-pages/url.ts`). Every
  page name and address is reserved in `HUNE_ROUTES`. A page task edits
  only its own route: when its page is ready, it removes `until` (the
  Firefox page that stands in meanwhile) and moves its `pending` entries
  into `redirects`. Registration at startup, the address bar's
  `hune://<name>/<section>` and the new tab's search follow the table
  (`hune/routes_test.ts` checks all three; `newtab.js` keeps a copy of the
  table, update both). `hune://settings/<section>` opens
  `about:settings#<section>`; `about:preferences#<pane>` maps to a section
  through `PREFERENCE_PANES`. New pages are registered as
  `about:hune-<name>` (Firefox owns about:downloads and about:memory).
- **Prefs.** `hune/apply.ts` appends `hune/prefs/` in the order of
  `PREF_FILES` (hune.js, topbar, sidebar, pages, firstrun, space-theme); a
  later file wins. Shared `pages.js`: one section per task, named after it.
- **CSS.** `hune.css` imports `tokens.css`, `frame.css`, `topbar.css`,
  `sidebar.css`, `menus.css`, `compact.css`, `misc.css`, `space-theme.css`
  in that order; a later file wins a tie. The split moved each section of
  the old `hune.css` as it was (the 29 rule pairs whose order changed were
  checked to style different elements).
- **Tokens and components.** `tokens.css` holds the values of
  `refonte.css` (with `.da/tokens.css`'s colours, fonts and radii), day on
  `:root` and night on `:root[hune-theme="night"]`, in the window and in
  Hune's pages. `pages/ui.css` holds the components of
  `06-design-system.html`; they apply only inside `class="ui"` (put it on
  `<html>`), so pages not yet redrawn keep their look. Buttons (`.btn`,
  `.primary`, `.quiet`, `.ghost`, `.danger`, `.sm`, `.lg`, `.xl`), icon
  buttons (`.ib`, `.xs`, `.boxed`) with a tooltip from `data-tip`, fields
  (`.field`), selects (`.select`, also on `<select>`), segmented controls
  (`.seg`), toggles, checkboxes and radios (`.toggle`, `.check`, `.radio`,
  also on `<input>`), chips, tags, `kbd`, lists and rows (`.list`, `.row`),
  dense lists (`.dhead`, `.drow`), the page header (`.hp-inner`,
  `.hp-head`, `.group-title`). States: `.on`/`.hovered` as in the
  mock-ups, or `:checked`, `:hover`, `aria-pressed`, `aria-checked`,
  `aria-selected`. `base.css` still sets its older `--field` (opaque by
  day) after the tokens, so its pages keep their fields; a page task that
  moves off `base.css`'s own styles gets the token's. `--focus` is
  base.css's deeper sunset (3:1 for a focus ring), not `--dusk`.
- **TOUCHED.md**: one section per task, appended at the end.

## T1. Top bar and caption buttons (M)

Owns: `hune-theme/topbar.ts`, `theme/topbar.css`, `prefs/topbar.js`,
`hune-site/*`, `hune-privacy/*` (site button), their tests.

Start with the last two items (caption buttons, right-click menu). The
rest follows the mock-up only after Thomas's review of the top bar (see
Decisions).

- Back, and forward only when there is history; reload/stop; sidebar
  toggle (Ctrl+B).
- Address bar fills the space up to 1120 px: one site button (padlock,
  opens site info and permissions, replaces the tracking shield and
  permission icons), domain in ink and path muted, uBlock Origin count,
  bookmark star. Reader, translate, zoom and picture-in-picture shown only
  when they apply. The gust loader stays.
- Out of the toolbar: extensions button and icons (an extension reaches
  the address bar only when pinned in `hune://extensions`), home,
  downloads, Floorp's buttons.
- Caption buttons: back to Gecko's Windows titlebar buttons (Segoe Fluent
  glyphs, Windows 11 Snap Layouts on maximise), no custom drawing.
- Right-click on the top bar opens `#hune-layout-menu` (built by T2), not
  the Windows system menu (Alt+Space keeps it).
- Address bar on top: alignment (left, centre, right) and width from
  `hune.urlbar.align` and `hune.urlbar.maxWidth` (set in Settings ›
  Appearance).
- Top bar reduced (32 px) or hidden when the address is in the sidebar
  (`hune.topbar.mode`); hidden: the Windows buttons appear at the top edge
  on hover.

## T2. Sidebar, spaces and compact mode (L)

Owns: `hune-theme/layout.ts`, `index.ts`, `controller.ts`, `keys.ts`,
`shortcuts.ts`, `sleeping-titles.ts`,
`hune-spaces/*`, `hune-tabs/*`, `theme/sidebar.css`, `theme/compact.css`,
`prefs/sidebar.js`, their tests.

- Order: New tab (top), pinned sites, folders, tabs, space bar. No
  "TODAY" heading, no bookmarks bar or its "Pour un accès rapide…" text,
  no resize line, no invisible bar above the spaces.
- Space bar: name, one dot per space in its colour, a click switches,
  hover shows name and Ctrl+1…9 (new shortcuts), long dot for the current
  space. Option: each space's icon instead of its dot. Each space stores
  an icon and its look (T12 writes them through T2's exported API).
- A click on a space's name switches to it immediately (remove the
  500 ms delay that waited for a double-click); rename from the space's
  right-click menu only, no double-click rename.
- `#hune-layout-menu` (right-click on the sidebar and, through T1, the top
  bar): compact mode off / hide sidebar / hide top bar too, sidebar
  left/right, address on top/in the sidebar, and, only when the address is
  in the sidebar, top bar normal / reduced / hidden. Nothing else in that
  menu: no tab commands, no shortcut hints. Styled in `sidebar.css`.
- Compact mode: the page takes the full width; the sidebar peeks over the
  page card with exactly its height (same top, same bottom), never over
  the top bar. One animation at a time; duration from
  `hune.ui.animationMs` (0, 160, 240, 320; default 240).
- Sidebar on the right: mirror the layout.
- Address in the sidebar (option, default on top): the address bar moves
  to the head of the sidebar, domain only until focused. With the top bar
  hidden, its buttons (sidebar toggle, back, reload, menu) move to the
  head of the sidebar. T2 moves the address field and the buttons; T1
  styles them.
- Leaving a space pauses its videos (music keeps playing), unless the
  setting says to keep everything playing.

## T3. Main menu (S)

Owns: `hune-theme/appmenu.ts`, `theme/menus.css`, its test.

- One menu in the mock-up's order: new tab, new window, new private
  window · history, bookmarks, downloads, passwords, extensions · zoom
  row, find, print, more tools · theme row, memory (live total), settings,
  help · quit. "Redémarrer pour mettre à jour" on top when an update is
  ready.
- History is a submenu: show all history (Ctrl+H), reopen the last closed
  tab, recently closed tabs, recent pages, clear recent history.
- Firefox's app menu (PanelUI) and its Help submenu are never shown.

## T4. Settings (L)

Owns: `hune/chrome/pages/settings.{html,js,css}`,
`settings-wallpaper.js`, `wallpaper.css`, `modules/HuneSettingsCore.mjs`,
`modules/HuneDefaultBrowser.sys.mjs`, `pages_test.ts`, `settings_test.ts`.

- Left nav of ten sections, each its own page at
  `hune://settings/<section>`; search field that jumps to a setting.
- Fold in every row of the table in `03-settings.html` (notes): startup,
  default browser, language and website languages, import entry, updates,
  theme, layout, animation duration, new tab background, text size and
  zoom, sleeping tabs, video when leaving a tab, Ctrl+Tab, spaces (colour,
  gradient direction, own cookies), search engine and address bar sources,
  tracking protection, uBlock entry, cookie banners, history, clear on
  close, cookies and site data, HTTPS-only, secure DNS, permissions, DRM,
  certificates, passwords and autofill, downloads folder and file types,
  shortcuts, smooth scrolling, autoscroll, find as you type, caret
  browsing, hardware acceleration, proxy, menus, `hune://config`, reset,
  about and credits.
- "Définir par défaut" opens Windows' default apps page (B2).
- Search engine logos: the engine's own favicon, loaded at run time
  (Gecko's search service already keeps one per engine), nothing stored in
  the repository.
- Video, in Tabs and spaces: "Mettre en pause les vidéos de l'espace que
  vous quittez" (on) and "Lecteur flottant quand vous changez d'onglet"
  (off). The behaviour itself is T2's (space switch) and the bugs-coeur
  task's (tab switch).
- Address bar position (on top / in the sidebar) in Appearance, the same
  pref as T2's layout menu; with it, the address bar's alignment and
  width, and the top bar mode (normal, reduced, hidden).
- Spaces in Tabs and spaces: an icon per space, "show space icons in the
  space bar", and a "Thème…" button that opens T12's panel; Appearance
  links to the same panel.

## T5. History, bookmarks, downloads, passwords (L)

Owns: `hune/chrome/pages/library.{css,js}`, `history.*`, `bookmarks.*`,
and the new `downloads.*`, `passwords.*`.

- One page pattern (header with search and icon buttons, grouped lists),
  no library nav between pages.
- History: dense 32 px lines (time, icon, title, domain, space dot) under
  day headings, no cards; one space/period select; clear behind a trash
  icon; open and delete icons on hover. Several lines at once: a select
  button, Ctrl+click or Shift+click shows boxes, and the header becomes
  "N sélectionnées · Tout désélectionner · Supprimer".
- Bookmarks: dense folder tree and 32 px lines; new folder and
  import/export as icon buttons; edit and delete icons on hover; favicons
  drawn from a 32 px source.
- Downloads: by day, progress in dusk colour, plain-French failures; open
  folder, clear, show in folder, retry and cancel as icon buttons, "Ouvrir"
  in words; a running download also shows at the bottom of the sidebar (a
  small hook exposed by T2, wired here).
- Passwords: list and detail; the detail on the page colour with a thin
  outline (no sand block); copy, reveal, open, edit and delete as icon
  buttons; CSV import only on demand. Secrets never logged, wiped from
  memory after use.

## T6. Extensions and mods (M)

Owns: new `hune/chrome/pages/extensions.*`, `hune-mods/*`, `hune/chrome/mods/`.

- Extensions and Mods tabs; per extension: on/off, options (icon button),
  private windows, site access (select), pin to the address bar, and
  "Retirer" as a real danger button on its own row.
- uBlock Origin listed like the others. "Trouver des extensions" opens the
  catalogue; Gecko keeps its install confirmation.

## T7. Memory (M)

Owns: `hune/chrome/pages/usage.{html,js}` (renamed `memory.*`).

- Total with what it covers, bar by space plus "Hune et extensions", tabs
  per space with memory and state, sleep actions in place, the "Ce que
  compte cette page" panel. No link to another page.
- Reads spaces through the API of `hune-spaces` (read only, no edit to
  T2's files); memory from `ChromeUtils.requestProcInfo`.
- No figure published outside this page until measured.

## T8. First launch window (L, starts with a spike)

Owns: `hune/chrome/pages/welcome.{html,js,css}`, `import.{js,css}`,
`modules/HuneAdblock.sys.mjs`, `modules/HuneLanguages.sys.mjs`, a new
`modules/HuneFirstRun.sys.mjs`, `prefs/firstrun.js`,
`browser-features/modules/modules/NoranekoStartup.sys.mts` (first-run
lines only).

- Spike (S, first): open a chrome window (1080 × 700, native minimise and
  close, no maximise) before the first browser window, without C++. If it
  cannot come first, the browser window starts hidden and appears when the
  onboarding window closes. Write the result in `gecko/JOURNAL.md`.
- Steps: theme, language (language pack applied before the browser
  window), import (choose what; history 90 days by default; passwords only
  if ticked), search engine, ad blocking (uBlock ticked, can be unticked),
  first spaces. Each step can be skipped; Settings › General reopens it.
- Real logos: each detected browser's icon read from its installed `.exe`
  (Windows shell icon, through `moz-icon://`), each engine's favicon from
  the search service; nothing copied into the repository.
- Then the browser opens on one tab (B3).

## T9. Translations (M, after T1 to T8)

Owns: `hune/chrome/pages/locales/*.js`, `hune-theme/locale.ts`.
All new strings in the 11 languages; `hune/strings.ts --check` passes.

## T10. Visual bench and hune://test (M, after T1 to T8)

Owns: `hune/visual.ts`, `visual-diff.ts`, `qa.ts`, `hune-test.*`.
Shots for every state in `design/refonte/shots/` (both themes, both
sizes); `hune://test` covers panel, menus, colours (feedback 26).

## T11. Remove Firefox page styling (S, last)

Owns: `hune/chrome/theme/pages.css`. Drop the rules for Firefox pages
that are now redirected (preferences, add-ons, passwords, downloads,
Floorp hub); keep error pages, `about:config` and reader view.

## T12. Space theme panel (L, in parallel with T1 to T8, starts with a spike)

Owns: a new `browser-features/chrome/common/hune-space-theme/`,
`theme/space-theme.css`, `prefs/space-theme.js`, their tests. Reads and
writes each space's icon and look only through T2's exported API.

- Spike (S, first): on Floorp's Firefox 161 runtime, check that the window
  frame can be translucent over the desktop with the Windows 11 backdrop
  (`widget.windows.mica` and related prefs, or a transparent chrome
  background) without C++, and what it costs in memory and GPU. Write the
  result in `gecko/JOURNAL.md`. If it cannot, frost falls back to a blur
  of the space's own gradient.
- The panel of `07-space-theme.html`, opened from the space bar (click on
  the space name, or right-click › "Thème et fond…") and from Settings:
  icon, plain colour or two-colour gradient with presets and a custom
  colour, orientation (dial and eight quick directions), blur and
  transparency, the bottom-left glow, controls that follow the colour.
  Changes apply live.
- The colours drive CSS variables on the window (`--g1`, `--g2`,
  `--angle`, `--sp-ink`, `--glow`); the chrome and Hune's pages read
  them. Text contrast is checked for every preset, day and night (4.5:1
  for text).
- Switching space crossfades the look within the user's animation
  duration; no other motion at the same time.

## T13. Design system, large pass (later, after the first public build)

Thomas likes the current sheet (`06-design-system.html`) and wants a
larger improvement pass later: to be scoped with him then. Until then
every task uses the tokens and components of T0 as they are.
