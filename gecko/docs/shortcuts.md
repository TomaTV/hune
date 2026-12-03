# Keyboard shortcuts (Hune on Gecko)

Hune keeps Firefox's shortcuts and adds a few, chosen to match the Servo
prototype (`crates/hune-chrome/ui/`). On macOS read Cmd for Ctrl.

## Hune's own

| Shortcut | Action | Where it is implemented |
| --- | --- | --- |
| Ctrl+K | Command palette: open tabs, history, bookmarks, commands, search | `browser-features/chrome/common/hune-theme/index.ts` (opens Floorp's palette) |
| F2 | Command palette (Floorp's default, kept) | Floorp `keyboard-shortcut` |
| Ctrl+Shift+S | Compact mode: hide the tab sidebar and the top bar, reveal them at the window edge | `hune-theme` (pref `hune.compact.enabled`) |
| Ctrl+Alt+Z | Zen mode (Floorp) | Floorp `keyboard-shortcut` |
| Ctrl+Alt+M | Magnifier: a lens over the page, the wheel or + and - zoom, Escape or a click closes (also in the main menu and the page's context menu) | `hune-magnifier` (pref `hune.magnifier.zoom`) |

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
