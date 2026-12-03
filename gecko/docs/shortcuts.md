# Keyboard shortcuts (Hune on Gecko)

Hune keeps Firefox's shortcuts and adds a few, chosen to match the Servo
prototype (`crates/hune-chrome/ui/`). On macOS read Cmd for Ctrl.

## Hune's own

| Shortcut | Action | Where it is implemented |
| --- | --- | --- |
| Ctrl+K | Command palette: open tabs, history, bookmarks, commands, search | `browser-features/chrome/common/hune-theme/index.ts` (opens Floorp's palette) |
| F2 | Command palette (Floorp's default, kept) | Floorp `keyboard-shortcut` |
| Ctrl+B | Compact mode: hide the tab sidebar and/or the top bar (setting "Compact mode hides"), reveal them at the window edge. A page that uses Ctrl+B itself (bold in an editor) keeps it | `hune-theme` (prefs `hune.compact.enabled`, `hune.compact.mode`) |
| Ctrl+Alt+wheel (or pinch) | Zoom on a spot of the page; the wheel then moves around, Escape or Ctrl+0 goes back to 100 % (also "Zoom here" in the page's context menu) | `hune-zoom` (actor `HuneZoom`) |

## Firefox shortcuts Hune relies on

| Shortcut | Action |
| --- | --- |
| Ctrl+T / Ctrl+W | Quick search in a new tab (the window blurs; Escape cancels, `hune.launcher.enabled`) / close tab |
| Ctrl+Shift+T | Reopen the last closed tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Switch tabs in most recently used order, with previews (`browser.ctrlTab.sortByRecentlyUsed`) |
| Ctrl+L | Focus the address bar |
| Ctrl+F | Find in page |
| Ctrl+H | History in the sidebar |
| Ctrl+Shift+O | Bookmarks library |
| Ctrl+Shift+Y | Downloads |
| Ctrl+Shift+P | New private window |
| Ctrl+ + / Ctrl+ - / Ctrl+0 | Zoom in / out / reset |
| F11 | Full screen |
| Alt+Left / Alt+Right | Back / forward |

## Overridden

- Ctrl+K in Firefox focuses the web search; in Hune it opens the command
  palette, which also searches the web.

## Mouse

| Gesture | Action |
| --- | --- |
| Wheel over the spaces switcher (bottom left) | Previous / next space |
| Click a dot in the switcher | Go to that space |
| Click the space name / right click it | Next space / edit the space, save or open a snapshot of its tabs |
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
