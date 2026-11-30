# .da — Hune design direction

Open `brand.html` for the reference sheet and `landing.html` for the landing
page. Both read their colours, type and motion from `tokens.css`, and switch
between day and night with the system (the landing page also has a toggle).

## Files

| File | What it is |
|---|---|
| `tokens.css` | Source of truth: fonts, radii, motion, day and night colours, the desert scene, the logo animation |
| `brand.html` | Brand reference: logo, animation, sizes, palettes, desert, type, shapes, rules |
| `landing.html` | The landing page as agreed (hero, features, technical section, footer) |
| `logo.svg` | Logo in ink `#2B2118`, for light backgrounds |
| `logo-light.svg` | Logo in sand white `#F3EADF`, for dark backgrounds |
| `logo-accent.svg` | Logo in terracotta `#B4532E` |

`../hune.svg` is the original export (white).

## Confirmed (2026-11-30)

- Name: Hune. Tagline: "Hune (/yn/), the top of the mast."
- Logo: two mirrored flowing strokes, set left of the "Hune" wordmark.
- Logo animation: the two strokes arrive from opposite corners like two gusts
  meeting, then the wordmark rises. Off when reduced motion is requested.
- Type: Space Grotesk (main), JetBrains Mono (technical), Instrument Serif
  italic (rare signature).
- Colour: a desert at dusk. Light sand by day, a truly dark desert night with
  stars and an orange glow. Tinted cards (sand, dune rose, sage) and a
  terracotta accent.
- Landing hero: a very simple original dune scene, the logo and wordmark,
  tagline, one line, two buttons.
- Soft rounding (12 / 16 / 24 / 28 px), subtle blur and gradients, the gust
  line as the only motif, no mascot.

## Still open

- The browser interface itself (to be designed).
- App icon (two candidates in `brand.html`).
- Final accent shade, and whether colour should go further (Arc or Zen level).
- Domain name, licence, and any performance figure (only after measurement).
