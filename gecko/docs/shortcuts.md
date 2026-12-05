# Keyboard shortcuts (Hune on Gecko)

Hune keeps Firefox's shortcuts and adds a few, chosen to match the Servo
prototype (removed, in the git history). On macOS read Cmd for Ctrl.

## Hune's own

| Shortcut | Action | Where it is implemented |
| --- | --- | --- |
| Ctrl+K | Command palette: open tabs, history, bookmarks, commands, search. A page that uses Ctrl+K itself (insert link) keeps it | `hune-theme` (takes over Firefox's `key_search`, `keys.ts`) |
| F2 | Command palette (Floorp's default, kept) | Floorp `keyboard-shortcut` |
| Ctrl+B | Compact mode: hide the tab sidebar and/or the top bar (setting "Compact mode hides"), reveal them at the window edge. A page that uses Ctrl+B itself (bold in an editor) keeps it | `hune-theme` (takes over Firefox's `viewBookmarksSidebarKb`; prefs `hune.compact.enabled`, `hune.compact.mode`) |
| Ctrl+Alt+Right / Ctrl+Alt+Left | Next / previous space. A page that uses the combination keeps it. Also listed in Settings > Shortcuts | `hune-theme` (`SPACE_KEYS` in `shortcuts.ts`, run by `index.ts`) |
| Ctrl+1 to Ctrl+9 | The space of that number (hover a dot of the space bar to see it). With one space, or no space of that number, Firefox's tab of that number. A page that uses the key keeps it | `hune-theme` (`SPACE_NUMBER_KEYS` in `controller.ts`, run by `index.ts`) |
| Ctrl+Alt+wheel (or pinch) | Zoom on a spot of the page; the wheel then moves around, Escape or Ctrl+0 goes back to 100 % (also "Zoom here" in the page's context menu) | `hune-zoom` (actor `HuneZoom`) |

Ctrl+K, Ctrl+B and Ctrl+H can be changed or turned off in Settings >
Shortcuts (pref `hune.shortcuts`, `hune-theme/shortcuts.ts`). A changed
shortcut disables Firefox's `<key>` and adds Hune's own, so pages still
have the key first; turned off, the key goes to the page alone. A
letter or a digit needs Ctrl, Alt or Cmd; F1 to F24 may be used alone.
Settings refuses a combination already used by another key of the
window or by the F2 palette, and names it. Changes apply at once in
every window and survive a restart.

## Firefox shortcuts Hune relies on

| Shortcut | Action |
| --- | --- |
| Ctrl+T / Ctrl+W | Quick search in a new tab (the window blurs; Escape cancels, `hune.launcher.enabled`) / close tab |
| Ctrl+Shift+T | Reopen the last closed tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Switch tabs in most recently used order, with previews (`browser.ctrlTab.sortByRecentlyUsed`) |
| Ctrl+L | Focus the address bar |
| Ctrl+F | Find in page |
| Ctrl+H | Hune's history page (a page that uses Ctrl+H, find and replace, keeps it; `hune-pages` takes over `key_gotoHistory`) |
| Ctrl+Shift+O | Bookmarks library |
| Ctrl+Shift+Y | Downloads |
| Ctrl+Shift+P | New private window |
| Ctrl+ + / Ctrl+ - / Ctrl+0 | Zoom in / out / reset |
| F11 | Full screen |
| Alt+Left / Alt+Right | Back / forward |

## Overridden

- Ctrl+K in Firefox focuses the web search; in Hune it opens the command
  palette, which also searches the web.
- Ctrl+B in Firefox opens the bookmarks sidebar; in Hune it is compact
  mode. Ctrl+H opens Hune's history page instead of the history sidebar.
- How: Hune takes over the commands of Firefox's own `<key>` elements
  (`hune-theme/keys.ts`), which Firefox runs only after a web page had
  the key and did not use it. A keydown listener on the window would see
  the key before the page.

## Mouse

| Gesture | Action |
| --- | --- |
| Wheel over the spaces switcher (bottom left) | Previous / next space |
| Click a dot in the switcher | Go to that space |
| Click the space name / right click the space bar | Next space, at once / rename and edit the space, save or open a snapshot of its tabs |
| Right click on the sidebar (not on a tab) | Layout menu: compact mode, sidebar left or right, address on top or in the sidebar, top bar mode |
| Alt+click a link (setting: Ctrl+Alt+click or off) | Glance: the link in a card over the page |
| Drag a tab onto the page | Split view, with a preview of where it goes (up to 4 panes) |
| Fill / × on the selected pane of a split | Fill the split (again to go back) / take the tab out of the split |

## hune:// addresses

`hune://` is a shortcut for Hune's pages, not a real protocol. It works
when typed in the address bar or in the new tab's search field, and only
there: `hune://settings` opens `about:settings`.

| Typed | Opens |
| --- | --- |
| `hune://settings`, `config`, `newtab`, `welcome`, `hub` | `about:settings`, `about:config`, `about:newtab`, `about:welcome`, `about:hub` |
| `hune://history`, `bookmarks`, `downloads` | `about:history`, `about:bookmarks`, `about:downloads` |
| `hune://passwords`, `extensions`, `memory` | `about:logins`, `about:addons`, `about:usage` |

A `hune://` link inside a web page does nothing. Hune cannot register the
scheme without changing Gecko's C++, and it never compiles Gecko. A
JavaScript protocol handler was tried and left a blank tab with the parent
process stuck (`JOURNAL.md`, 2026-12-03, "`hune://` as a real protocol").
Hune's own pages never use `hune://` as a link target: where they show a
`hune://` name, the link underneath is the `about:` address.

Use the `about:` address anywhere a link is needed (a bookmark, a link in a
note, a page you write). The table lives in
`browser-features/chrome/common/hune-pages/url.ts`.
