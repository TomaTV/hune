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
| `hero-day.jpg`, `hero-night.jpg` | Landing hero images (set as `--hero-image` in `tokens.css`); `hero-night-glow.jpg` is an alternative night with an orange horizon. Current files are 1672 px wide: replace with 4K before launch |
| `logo.svg` | Logo in ink `#2B2118`, for light backgrounds |
| `logo-light.svg` | Logo in sand white `#F3EADF`, for dark backgrounds |
| `logo-accent.svg` | Logo in terracotta `#B4532E` |

`hune-export.svg` is the original export (white).

## Confirmed (2026-11-30)

- Name: Hune. Tagline: "Hune (/yn/), the top of the mast."
- Logo: two mirrored flowing strokes, set left of the "Hune" wordmark.
- Logo animation: the two strokes arrive from opposite corners like two gusts
  meeting, then the wordmark rises. Off when reduced motion is requested.
- Type: Red Hat Display (main), JetBrains Mono (technical), Instrument Serif
  italic (rare signature).
- Colour: a desert at dusk. Light sand by day, a truly dark desert night with
  stars and an orange glow. Tinted cards (sand, dune rose, sage). Ink accent
  by day, sand by night; details tinted sunset orange by day and violet by night (2026-12-01).
- Landing hero: one S-curved dune photo (generated, original) by day and by
  night, the logo and wordmark,
  tagline, one line, two buttons.
- Soft rounding (12 / 16 / 24 / 28 px), subtle blur and gradients, the gust
  line as the only motif, no mascot.

## Still open

- The browser interface itself (the owner will design it).
- App icon (two candidates in `brand.html`).
- Whether colour should go further (Arc or Zen level).
- Domain name, licence, and any performance figure (only after measurement).
