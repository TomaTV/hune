# Where Hune's logos come from

No third-party logo or icon file is stored in the repository.

| Where | Icon | Source |
| --- | --- | --- |
| Settings and welcome tour, search engines | each engine's logo | `engine.getIconURL(32)`: the icon in the engine's own definition (the runtime's search config, or the add-on that adds the engine). Shown next to its name; none found, the name alone |
| Import cards, browsers | each browser's logo | read at run time from the browser's installed program, `moz-icon://file:///...exe`, so Windows draws the file's own icon. Looked up in the browser's default install folders (`EXE` in `hune/chrome/pages/import.js`). Not installed there, or not on Windows: a neutral globe drawn by Hune |
| Installer, wizard pictures | Hune's mark on the colours of `.da/tokens.css` | `hune/art/installer-images.py` (original work, from `hune/branding/mark-ink.svg`); output in `hune/installer/art/` |
