# Fonts bundled with Hune

All under the SIL Open Font License 1.1 (licence texts next to them).

| File | Use | Why bundled |
| --- | --- | --- |
| `RedHatDisplay.ttf` (variable, 300–900) | The interface and the new tab page | The main typeface of `.da/tokens.css`; not installed on Windows. |
| `InstrumentSerif-Italic.ttf` | The new tab greeting only | The rare signature of `.da/tokens.css`. |
| `JetBrainsMono-Regular.woff2`, `JetBrainsMono-Medium.woff2` (400, 500) | Technical details: Hune page addresses, shortcuts, numbers (`--font-mono` in `theme/tokens.css`) | The mono face of `.da/tokens.css`; not installed on Windows. JetBrains Mono 2.304, the release's web fonts, unchanged (2 x 92 KB). |

Loaded from `chrome://hune-fonts/content/`; no font is fetched from the network.
