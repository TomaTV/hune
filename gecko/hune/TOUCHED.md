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
