# Floorp's hub, inventoried before Hune takes it over

Issue #51. Plan decided 2026-12-05: port the useful sections of the hub
(`browser-features/pages-settings/`, `about:hub`) into Hune's own settings
page (`hune/chrome/pages/settings.*`, `about:settings`), then drop the hub
bundle and its actors. This file is the list the work was decided from.
Done on `features/hub-reprise`: the "take" rows are in `about:settings`
(`hune/chrome/modules/HuneSettingsCore.mjs`, `hune/chrome/pages/settings.js`),
`pages-settings` is no longer packaged, the hub actors are deleted
(`NRWorkspaces` stays for the backup), and `about:hub` and `hune://hub`
open Hune's settings. Left in the tree on purpose: the source of
`pages-settings` and `libs/ui` (Floorp's dev server and vite aliases still
point at them). Read on `origin/gecko` at 71c760e.

## How to read the tables

- **In bundle?** Is the Floorp feature behind the setting loaded in Hune
  (`browser-features/chrome/common/mod.ts` exclusions)? "No" means the
  setting is dead today: the hub writes a pref nobody reads.
- **In Hune settings?** Does `about:settings` already cover it?
- **Size** (for a port): small = one row (toggle, choice, button) over an
  existing pref; medium = several rows or a list with add/remove; large =
  a screen with its own state, drag and drop or a data service.

Features out of the bundle (`mod.ts`): addons, browser-share-mode,
browser-tab-color, external-browser, firefox-sidebar, flex-order,
hub-panel-menu, mouse-gesture, panel-sidebar, private-container,
profile-manager, pwa, qr-code-generator, reboot-panel-menu,
reverse-sidebar-position, statusbar, tab, tab-inline-edit, tab-refresh,
tab-stacks, tab-strip-wheel-guard, tabbar, ui-custom, undo-closed-tab,
window-drag, zen-mode. Still in: command-palette, context-menu, designs
(Proton, Lepton and the chrome-extras CSS), keyboard-shortcut, workspaces
(Hune's spaces are built on it), split-view, tab-auto-unload,
idle-memory-reclaim, search-engine-selector, modal-parent, chrome-css and
all `hune-*`.

Hune's settings sections today (`settings.js`, `SECTIONS`): General, Import,
Appearance, Wallpaper, Search, Privacy & security, Tabs & spaces, Menus,
Passwords, Downloads, Extensions & mods, Shortcuts, About.

## Routes of `pages-settings/src/App.tsx` (CA-01)

18 routes, each matched to a section below.

| # | Route | Page | Section |
| --- | --- | --- | --- |
| 1 | `/` | redirect to `/overview/home` | Overview |
| 2 | `/search` | settings search results | Overview |
| 3 | `/overview/home` | dashboard | Overview |
| 4 | `/features/design` | Tab and appearance | Design |
| 5 | `/features/design/chrome-extras` | UI extension settings | Design |
| 6 | `/features/design/lepton` | redirect to chrome-extras | Design |
| 7 | `/features/sidebar` | panel sidebar | Panel sidebar |
| 8 | `/features/workspaces` | spaces | Spaces |
| 9 | `/features/backup` | tab and space backup | Backup |
| 10 | `/features/webapps` | web apps (PWA) | Web apps |
| 11 | `/features/command-palette` | command palette | Command palette |
| 12 | `/features/floorp-os` | Floorp OS | Floorp OS |
| 13 | `/features/accounts` | profile and account | Accounts |
| 14 | `features/gesture` | mouse gestures | Mouse gestures |
| 15 | `/features/shortcuts` | keyboard shortcuts | Shortcuts |
| 16 | `/features/context-menu` | context menu editor (behind an experiment gate) | Context menu |
| 17 | `/features/performance` | performance | Performance |
| 18 | `/about/*` | redirect to home (Hune hides Floorp's About and Updates) | Overview |

## Inventory

Recommendation key: **take** (port into Hune's settings), **drop** (feature
not in Hune or not useful), **already there**.

### Overview (routes 1, 2, 3, 18)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Home dashboard: welcome, setup progress, Privacy card, Extensions card, Support link | A landing page with shortcuts to the other hub pages and to Floorp's docs. | n/a (page only) | Hune's page opens on its own sections, with Privacy and Extensions rows | **drop**: only links; the support link points at Floorp's docs | - |
| Hub search (`/search`) | Searches the hub's settings by name. | n/a | Yes: the filter box at the top of `about:settings` | **already there** | - |
| `/about/*`, `/features/design/lepton`, `/` | Redirects. | n/a | n/a | **drop**: go with the router | - |

### Design (routes 4, 5, 6)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Interface design (Proton, Lepton, Photon, UI Fix, Fluerial) with 10 preview SVGs | Picks one of Floorp's interface skins. | Yes (`designs`), but Hune's own theme (`hune-theme`) is the interface | Theme (day/night) in Appearance | **drop**: Hune has one designed interface; the skins would fight it | - |
| Use favicon colour for the navigation bar | Tints the toolbar with the page's favicon colour. | No (`browser-tab-color`) | No | **drop**: dead | - |
| Tab bar style (horizontal, multi-row, vertical) and position (default, hidden, bottom of toolbar or window), max rows | Moves and shapes Floorp's tab strip. | No (`tabbar`) | "Tabs in a sidebar" (Appearance) | **drop**: Hune's tabs are `hune-tabs`; vertical is already covered | - |
| Tab: switch by scrolling, reverse, loop | The mouse wheel over the tab strip changes tab. | No (`tab`, `tab-strip-wheel-guard`) | No | **drop**: dead | - |
| Tab: show pinned titles, double-click to close, min width and height | Tab strip looks and behaviour. | No (`tab`) | No | **drop**: dead | - |
| Tab: new tab opening position | Opens new tabs at the end or next to the current one. | No (`tab`) | No | **drop**: dead (Hune's tab list has its own order); revisit only if Thomas asks for it | - |
| Tab: drag a tab to create a split view | Dragging a tab onto another makes a split. | Yes (`split-view`, pref `hune.splitView.dragToSplitCreate.enabled`) | No | **take** only if split view ships to users; one toggle | small |
| Open links that request a new window (current tab, new window, new tab) | Where `target=_blank` and `window.open` go (`browser.link.open_newwindow`). | Firefox pref, always works | No | **take**: a plain Firefox pref, useful | small |
| Show tab previews in the taskbar (Windows) | Thumbnails of tabs on the taskbar (`browser.taskbar.previews.enable`). | Firefox pref | No | **take**: one toggle, Windows only | small |
| Tab sleep exclusion (patterns, examples) | Sites the tab unloader leaves alone. | Yes (`tab-auto-unload`) | Yes: "Sites that never sleep" | **already there** | - |
| Tab stacks (enable) | Groups tabs in stacks. | No (`tab-stacks`) | No | **drop**: dead; Hune has folders | - |
| UI customisation: nav bar position (top, bottom), search bar top, bookmark bar position and focus expand | Moves toolbars. | No (`ui-custom`) | No | **drop**: dead | - |
| UI customisation: disable fullscreen notification, round the corners of pages, disable QR button, Tree Style Tab mode, hide back and forward, "Simple Tab Groups"-like spaces, disable Floorp Start, multi-row new tab button | Assorted Floorp tweaks. | No (`ui-custom`, `qr-code-generator`, Floorp Start removed) | Back/forward shown only when possible, in Hune's chrome; corners are the theme's | **drop**: dead or covered by the theme | - |
| Chrome extras (`/features/design/chrome-extras`): auto-hide tabs, toolbar, sidebar, back, forward, page actions; hide tab icons, close buttons, audio, sharing indicators, bars, address-bar icons, bookmark icons and labels, disabled menu items; menu icons; centred tabs, address bar and bookmarks; address-bar layout (icons left, Go button, page actions); tab bar in the title bar or one line; sidebar over content | About 25 optional CSS tweaks on top of the chosen design (marked experimental). | Yes (`designs/chrome-extras-css`), written for Floorp's chrome, not Hune's | Compact mode (Appearance) covers auto-hide of the chrome | **drop**: Hune's chrome is its own; the CSS selectors target Floorp's design. Mods (CSS files) remain the way to tweak | - |

### Panel sidebar (route 7)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Enable, position, hover open, overlay, unload on close, global width; panel list (web, tool, extension panels with icon, width, zoom, container, mobile user agent) | Floorp's sidebar of web panels. | No (`panel-sidebar`, pref `hune.panelSidebar.enabled` is false; `firefox-sidebar` also out) | No | **drop**: dead | - |
| Firefox sidebar settings | Firefox's own sidebar options. | No (`firefox-sidebar`) | No | **drop**: dead | - |

### Spaces (route 8)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Enable spaces | Turns the spaces engine on (`hune.workspaces.enabled`). | Yes: Hune's spaces run on Floorp's workspaces | No (always on) | **drop**: Hune wants spaces always on | - |
| Close the space popup when picking a space | Popup behaviour. | Yes | No (Hune's space switcher is its own) | **drop** unless the popup is still reachable; check | - |
| Show the space name next to the icon (toolbar) | Label on the spaces toolbar button. | Yes | No | **drop**: Hune's switcher is in the sidebar | - |
| Exit Hune when the last space tab closes | Closing the last tab closes the window. | Yes | No | **take**: real behaviour choice | small |
| Manage spaces on the sidebar | Floorp's BMS sidebar option. | No (`panel-sidebar`) | No | **drop**: dead | - |
| Backup block (auto, interval, retention, back up now, list, restore, delete) | Same data as the Backup route, shown under Spaces. | Yes | No | see Backup | - |
| Initialise spaces (danger zone) | Resets spaces to their default state. | Yes | No | **take**: a reset button for broken profiles | small |

### Backup (route 9)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Automatic backup, interval, retention | Saves open tabs and spaces to the profile on a timer. | Yes (`workspaces`, `WorkspacesBackupController`) | No (Hune only keeps `hune.spaces.snapshots`) | **take**: protects people from losing a session | medium |
| Back up now, last backup time | Manual restore point. | Yes | No | **take** with the block above | small |
| Backup list: tabs and spaces backups, restore (with confirm), delete, delete all | Browse and restore restore points. | Yes; needs the `NRWorkspaces` actor on the page | No | **take**: the part that makes backup useful; the heaviest row, it needs the actor or a direct call to the module | medium to large |
| "Reopen tabs" (tab backup, alpha) | Reopens the tabs of a backup in new windows. | Yes | No | **take**, as part of the list | included |

### Web apps (route 10)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Enable PWA, show toolbar, keep running after quit, installed apps (rename, uninstall, container) | Installs sites as desktop apps. | No (`pwa`; actors `NRProgressiveWebApp` unused; `NRPwaManager` still registered) | No | **drop**: dead; no web app can be made in Hune | - |

### Command palette (route 11)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Enable the palette | Turns Floorp's palette (F2 by default) on or off. | Yes | Only its shortcut, in Shortcuts | **take**: one toggle | small |
| Appearance (width, max height, top offset, alignment, font size, reset) | Looks of the palette. | Yes | No | **drop**: Hune owns the look; the palette should follow the theme | - |
| Content: show open tabs, history, bookmarks | What the palette suggests. | Yes | No | **take**: three toggles | small |
| Result limits (per category, bookmarks, history, tabs) | How many results show. | Yes | No | **drop** (defaults are fine) or fold into one "Results" choice | small |
| Category priority (drag to reorder) | Orders command categories. | Yes | No | **drop**: large for little; defaults are fine | - |
| `@prefix` shortcuts (add, remove, reserved list) | Types `@gh` to run a command. | Yes | No | **take** only if Thomas uses it; list with add/remove | medium |

### Floorp OS (route 12)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Status, enable or disable, server token | Floorp's local automation server and its web scraper. | Only in a profile where it was turned on; hidden by default (`hune.os.hidden`) | No | **drop**: off and hidden in Hune. Its actors (`NROSAutomotor`, `NRWebScraper`) and modules can go in a later step | - |

### Accounts (route 13)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Profile name and folder, open profile manager | Shows the profile, opens its folder or Firefox's manager. | Manager out (`profile-manager`); folder is a plain open | No | **take** only "Open profile folder" (small); the manager is **drop** | small |
| Mozilla account card, sync features | Firefox Sync controls. | Account card already removed from the hub (TOUCHED.md); Firefox accounts off by policy | No | **drop** | - |

### Mouse gestures (route 14)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Enable, trail (show, width, colour), label, sensitivity, minimum distance, right-click suppression | Control the browser with mouse movements. | No (`mouse-gesture` out of the bundle; actor `NRMouseGestureScroll` registered) | No | **drop** unless Thomas wants gestures: the feature would have to come back into the bundle first (decision, not a port) | large if kept |
| Gesture actions editor (about 110 actions, drag a pattern), rocker and wheel gestures | Maps patterns to actions. | No | No | **drop** with the above | large if kept |

### Shortcuts (route 15)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Enable custom shortcuts | Master switch for Floorp's shortcut engine. | Yes | Yes: Hune's Shortcuts section reads `hune.keyboardshortcut.*` | **already there** | - |
| Shortcut list: add, edit (record a key), delete, conflict check | Binds any of Floorp's ~100 actions to keys. | Yes | Partly: Hune lists and rebinds its own keys and the palette key | **already there** for Hune's keys. Not covered: free-form binding of every Floorp action (split view, zen mode, etc.); **drop** unless wanted | (large if wanted) |

### Context menu (route 16)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Context menu editor (show, hide, order items of the page menu and tab menu) | Customises right-click menus. Shown only when an experiment gate reports it available. | Yes (`context-menu`, `hune-menus`) | Yes: Menus section (Page menu, Tab menu) | **already there**. The hub's drag-to-reorder and add-separator are not; **drop** | - |

### Performance (route 17)

| Setting | What it does | In bundle? | In Hune settings? | Recommendation | Size |
| --- | --- | --- | --- | --- | --- |
| Tab auto unload: enable, only unload tabs inactive for N minutes, exclusion patterns | Puts inactive tabs to sleep. | Yes | Yes: "Put inactive tabs to sleep", "Sites that never sleep" | **already there** | - |
| Tab auto unload: unload when memory exceeds N MB | Memory trigger of the unloader (`memoryThresholdMB`, default 1536). | Yes | No | **take**: one number; the trigger is part of the sleep story | small |
| Idle memory reclaim: enable, idle time, minimum interval, minimum resident MB | Frees memory while the browser is idle (on by default in Hune). | Yes (`idle-memory-reclaim`) | No (only a link to `about:usage`) | **take** the on/off toggle; leave the three numbers to `hune://config` | small |

## What else breaks or stays orphaned if `pages-settings` stops being packaged

- **`hune/package.ts` and the manifest**: the `pages-settings` mount (line
  208) and `content noraneko-settings pages-settings/` in
  `noraneko.manifest` (line 243). Dropping them also removes the
  `chrome://noraneko-settings/*` URLs everything below matches on.
- **`about:hub` itself**: registered in `NoranekoStartup.sys.mts`; the alias
  `hub: "about:hub"` in `browser-features/chrome/common/hune-pages/url.ts`
  (`hune://hub`) would point nowhere. Remove both, and the `hune://hub` mention
  in docs.
- **Who still opens the hub**: `hub-panel-menu/HubPanelMenu.tsx` (out of the
  bundle already), the gesture action `floorp-open-hub` (gesture catalogue and
  `command-palette/command-registry.ts`, so the palette lists "Open Hune Hub"),
  `bridge/startup/src/about-preferences.ts` (a "hub warning" banner in
  `about:preferences`, and the text "disable Floorp Start from Floorp Hub
  (about:hub#/features/design)" at line 719), `newtab.js` and `pages.css` in
  `hune/`. Each must lose the link.
- **Actors** (`BrowserGlue.sys.mts`): `HUB_ONLY_ACTORS` (`NRExperimemmt`,
  `NRPanelSidebar`, `NRTabManager`, `NRSyncManager`, `NRAppConstants`,
  `NRRestartBrowser`, `NRWorkspaces`, `NRProfileManager`, `NROSAutomotor`,
  `NRI18n`) are matched on `about:hub*`; `NRSettings` and `NRPwaManager`
  are hub-only too. Without the hub their `matches` are empty, so they can be
  deleted (parent, child, registration, `hune/actors.ts` list), except:
  - **`NRWorkspaces`** (parent and child check `about:hub` and
    `noraneko-settings` before answering): the backup actions (back up now,
    list, restore, delete) live here. If Backup is taken, either match
    `about:settings*` or move the calls into the spaces module that
    `about:settings` can reach. Its tests (`workspacesBackupQaG7Actor.test.ts`
    and friends) name `about:hub` and need updating.
  - **`NRI18n`**: serves the hub's i18n; Hune's page has its own
    `i18n.js` and `locales/`. Nothing else is known to use it; check before
    deleting.
  - **`NRRestartBrowser`**: the hub's restart modal. Hune's settings restart
    through `HuneLanguages.restart()`. Check that nothing else sends it.
  - `NRPanelSidebar`, `NRPwaManager`, `NROSAutomotor`: tied to features
    already out of the bundle or hidden.
- **Locales**: the hub has about 30 `locales/*.json` (en-US, en-GB, fr-FR
  maintained by `hune/strings.ts`); `strings.ts --check` rules and
  `TOUCHED.md` rows for `pages-settings` go. The "no Floorp or Firefox in the
  interface" check loses its largest input.
- **Build**: `bridge/loader-features/vite.config.ts` aliases
  `pages-settings/src` and its `node_modules` (react-router-dom, `@dnd-kit/core`)
  for other bundles (lines 17-35, 305); `libs/ui/` (shared React components,
  imported by the hub's `App.tsx`) is not used by `pages-modal-child` or
  `pages-aboutDialog` (grepped) and could go with it. Check what else
  imports `@/` from `pages-settings` before deleting the folder; the dev server
  ports (`libs/shared/dev-ports/defines.ts`) and `tools/src/builder.ts`,
  `injector.ts` list the page.
- **Docs and CI**: `.github/workflows/docs_pipeline.yml` watches
  `pages-settings/src/App.tsx`; `.agents/qa/matrix/workspaces-backup.yaml`
  drives `about:hub#/features/backup`; `TESTER.md` (line 440 "Settings hub"),
  `hune/qa.ts`, `docs/light.md` (reachable-hub paragraph),
  `docs/development/directories/browser-features/pages-settings/*`.
- **Prefs that lose their only editor**: `hune.design.configs`,
  `hune.workspaces.v4.config`, `hune.keyboardshortcut.config` stay read by
  features still in the bundle; a user can no longer change them except
  from `hune://config`. Defaults in `hune/prefs/hune.js` must be right.
- **Stays**: `pages-modal-child`, `pages-aboutDialog`, Hune's own pages.

## Expected saving

No unpacked build with `hune/sizes.ts` was available here, and CI was not
run for this task, so the figure is an estimate:

- Measured earlier (`PLAN-2026-12-04.md`, `BACKLOG.md`): the 131 woff2 fonts of
  `pages-settings/assets` weigh 5.2 to 5.4 MB, and `pages-settings` holds the
  only copy since `pages-welcome` was dropped.
- Estimated, not measured: the JS and CSS chunks (React, router, Tailwind,
  `@dnd-kit`, about 30 locale files, 10 `Floorp_UI_*.svg` previews) add about
  2 to 4 MB.
- Total for `noraneko/pages-settings`: **about 7 to 9 MB unpacked**, out of
  roughly 360 MB; the installer would shrink by about 3 MB (fonts compress
  little, JS and JSON compress well; the zip size was about a third of
  unpacked for earlier steps).

To get the real number: run `deno run -A hune/sizes.ts <unpacked build>
--depth 3 --deflate` on a CI artifact and read the `noraneko/pages-settings`
line. The fonts Hune's own pages need (Red Hat Display, JetBrains Mono,
Instrument Serif) are in `hune/chrome/fonts/`, so none of the hub's fonts
are required once it is gone.

## Summary of recommendations

| Count | Meaning | Items |
| --- | --- | --- |
| take (small) | port as one row | open links preference, taskbar previews, drag-to-split (if split view ships), exit on last tab, initialise spaces, command palette on/off, palette content toggles, open profile folder, memory threshold, idle reclaim toggle |
| take (medium to large) | port as a block | backup (auto, now, list, restore, delete); optionally palette `@prefix` shortcuts |
| already there | nothing to do | search, tab sleep and exclusions, shortcuts, context menu |
| drop | not ported | design skins, tab bar, tab and UI customisation, chrome extras, panel sidebar, web apps, Floorp OS, accounts, mouse gestures, dashboard |
