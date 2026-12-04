# Accessibility checklist (issue #31)

Hune's own pages, checked on the Linux test build on 2026-12-04, day and
night, with scripts run through Marionette (not committed, described
below). Screen reader (NVDA) and the window's own controls are checked on
Windows: `TESTER.md`.

| Page | Keyboard: order, visible focus | Names (labels) | Contrast day / night | Reduced motion | Right to left (Arabic) |
| --- | --- | --- | --- | --- | --- |
| New tab (`about:newtab`) | pass | pass | pass / pass (text on the photo sits on glass) | pass | pass; the clock's "ص" (AM) is as large as the time |
| Welcome (`about:welcome`) | pass | pass | pass / pass | pass | pass (fixed: step slide direction, sketch mirrored) |
| Settings (`about:settings`) | pass | pass | fixed / pass | pass | pass (fixed: switch knob, key combinations) |
| History (`about:history`) | fixed | pass | pass / pass | pass | pass (fixed: row padding) |
| Bookmarks (`about:bookmarks`) | fixed | pass | pass / pass | pass | pass (fixed: folder counts) |
| Memory (`about:usage`) | fixed | pass | fixed / pass | pass | pass |

## What was checked, and how

- **Keyboard.** Tab pressed up to 60 times on each page (WebDriver key
  actions); for each stop, the focused element, whether it is visible,
  and whether it draws an outline or a shadow. A ring drawn on a parent
  (`:focus-within`, the search field) or a child (wallpaper tiles) was
  checked by eye on screenshots.
- **Names.** Every visible button, link, field, select, image and
  element with a role or a tab stop has a name: text, `aria-label`,
  `aria-labelledby`, a `<label>` or `title`. No duplicate `id`. Each page
  has `lang`.
- **Contrast.** Every visible text node: its colour against the colours
  under it (opacity included), WCAG 2.1 ratio, 4.5:1 (3:1 for large
  text). Disabled controls are exempt (WCAG 1.4.3).
- **Reduced motion.** Every `animation` in the pages and in `hune.css`
  has a `prefers-reduced-motion: reduce` rule; no script waits for an
  animation to end; the day and night cross-fade is skipped in
  `hune-theme`.
- **Right to left.** Arabic forced in the test build
  (`Services.locale.availableLocales`); each page has `dir="rtl"`, no
  horizontal overflow, screenshots read by eye; physical CSS (`left`,
  `margin-right`...) listed and changed where it mattered.

## Fixes (this pass)

- Rows of history, bookmarks and memory showed focus with a 4 % tint
  only; now a 2 px ring.
- History's "Show more" stayed shown (and in the Tab order) with nothing
  more to load: `.more { display: block }` beat `[hidden]`.
- Focus rings by day were sunset orange `#E0763A`, 2.86:1 on sand, under
  the 3:1 WCAG 1.4.11 asks; a `--focus` colour `#B8561F` (3.61:1 on the
  darkest tinted tile, 4.45:1 on sand) by day, the night violet `#A99BE6`
  at night (6.58:1 or more).
- Grey text on tinted cards (mods, memory meters) was 3.93 to 4.15:1 by
  day; now the second text colour.
- Reduced motion: the copy toast, zoom pill and space card slid in
  regardless.
- Right to left: the switch knob, the folder counts, the welcome steps,
  the welcome sketch, padding of history rows and of the city field, and
  key combinations ("Ctrl+K", not "K+Ctrl").

## Not done here

- NVDA on the sidebar, top bar, settings and palette: Windows only
  (`TESTER.md`).
- The window's own controls (sidebar, top bar, palette) were not audited
  by script: Firefox's accessibility tree there is Firefox's.
- Text on the user's own wallpaper: contrast depends on the picture.
