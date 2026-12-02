# Floorp files changed by Hune

Everything else under `gecko/` is a straight copy of upstream (see
`UPSTREAM.md`). Hune's own code lives in `gecko/hune/`. When moving to a new
Floorp release, these are the only files that can conflict.

| File | Why | Milestone |
| --- | --- | --- |
| `browser-features/modules/modules/experiments/Experiments.sys.mts` | No remote experiments manifest | G2 |
| `browser-features/modules/modules/NoranekoStartup.sys.mts` | No Floorp release notes tab | G2 |
| `browser-features/chrome/common/panel-sidebar/utils/favicon-getter.ts` | Favicons from the local cache, not Google | G2 |
| `browser-features/chrome/common/panel-sidebar/utils/default-prerf.ts` | No Google Translate / Floorp docs default panels | G2 |
| `browser-features/pages-newtab/src/components/TopSites/TopSiteTile.tsx` | Favicons from the local cache, not Google | G2 |
| All locale JSON under `i18n/*/` and `browser-features/pages-*/src/lib/i18n/locales/` | "Floorp" → "Hune" in visible strings; rewritten only by `hune/strings.ts` (rerun after an upstream update instead of merging) | G1 |
| `browser-features/pages-*/src/lib/i18n/i18n.ts`, `browser-features/pages-*/index.html` | `productName` default and page titles; also rewritten by `hune/strings.ts` | G1 |
| `browser-features/pages-aboutDialog/src/AboutDialog.tsx` | Name, Hune links, Floorp community/sponsor/terms links removed | G1 |
| `browser-features/pages-welcome/src/app/whatsnew/page.tsx` | Default title | G1 |
| `libs/ui/assets/Floorp_Logo_B_{Light,Dark}.svg`, `libs/ui/brand.tsx` | Hune mark and wordmark (file names kept so no import changes) | G1 |
| `browser-features/pages-{settings,newtab}/src/assets/favicon/favicon.svg` | Hune icon | G1 |
