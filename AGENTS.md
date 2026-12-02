# Hune

> Hune (/yn/), the top of the mast.

Hune is an open-source desktop web browser written in Rust, built on the
[Servo](https://servo.org) engine. It aims to be fast, light on memory,
beautiful and private, and good enough to be someone's main browser.

Code, comments, commits and documentation are in English.

## Status

Pre-alpha, phase 1. The Cargo workspace (`crates/`, `xtask/`) runs Servo
in a frameless window with an HTML/CSS chrome: address bar, tabs, dialogs
and menus (milestones M0 to M6, results in
`docs/research/14-phase1-plan.md`). The repository also holds the design
direction (`.da/`), research notes (`docs/research/`), plans (`docs/plans/`)
and the site (`site/`). Build instructions: `docs/building.md`.

## Principles

1. **Fast and frugal.** Optimized Rust, low memory, a responsive interface.
   Every performance claim is measured before it is published.
2. **Beautiful.** A designed interface, not a default one. See `.da/`.
3. **Useful.** Features that change daily browsing, not a checklist.
4. **Private.** Tracking blocked by default; user data stays on the device.

## Product scope

- **Two engines.** Servo by default, with a per-site fallback to WebView2
  (Windows) in the same window for sites Servo cannot run yet (video calls,
  DRM, banking, heavy web apps). This is a feature, not a stopgap: automatic
  switching when a page needs DRM, Media Source Extensions or WebRTC, a
  routing list of sites, a visible engine badge on each tab, a "try with
  Servo" action, and a setting to always use WebView2. The interface looks
  and behaves the same over both engines (one DirectComposition tree). The
  list shrinks as Servo improves. Decision and evidence: research note 17.
- **Light by design.** Sessions restore only the active tab; hidden tabs are
  throttled; inactive tabs sleep and give their memory back, keeping scroll
  position and form state.
- **Native ad and tracker blocking** with Brave's `adblock-rust`, not an
  extension.
- **Switching costs nothing.** One-shot import from Firefox (bookmarks,
  history, cookies, passwords, open tabs) and from Chromium browsers
  (bookmarks, history, and passwords through a CSV export). No sync service
  is planned for now.
- **Extensions, step by step.** Mods (interface CSS, site styles, user scripts)
  first, then a subset of the WebExtensions API.

## Architecture (planned)

- **Engine.** The `servo` crate from crates.io. Its embedding API (`ServoBuilder`,
  `WebView`, delegates) changes between monthly releases: pin the exact version
  (or the LTS line) in `Cargo.toml`, upgrade on purpose, and read the docs of
  the pinned version (doc.servo.org) before using an API. Never write it from
  memory.
- **Isolation of the engine.** Only one crate depends on `servo`; the rest of
  the code talks to it through Hune's own interfaces, so the WebView2 fallback
  can sit behind the same layer.
- **Interface.** Drawn in HTML/CSS and rendered by Servo in a "chrome" webview
  composited over the content webviews by Hune's own compositor. The first
  prototype must prove a transparent chrome page renders correctly; if it
  cannot, the interface moves to Slint.
- **UI to core messages.** `fetch` calls to `hune://` URLs, intercepted in Rust
  with a check of the calling webview. Core to UI: script evaluation in the
  chrome page.
- **Security.** Servo has no content-process sandbox on Windows: Hune adds its
  own. Updates are signed.

## Roadmap

Each phase ends with something that can be shown publicly.

1. **Prototype.** One window, Servo, an address bar, tabs; the transparency test.
2. **Identity.** The interface designed end to end, the landing page, a first
   public build.
3. **Daily use.** Firefox import, ad blocking, tab sleeping, keyboard shortcuts.
4. **Two engines.** The WebView2 fallback, its routing list and engine badge.
5. **Extensions.** Mods, then a WebExtensions subset.

## Design direction

The reference is [`.da/`](.da/README.md): `tokens.css` is the source of truth
for colours, type, radii and motion; `brand.html` and `landing.html` show them
in use.

- **Feeling:** wind over a desert at dusk. Light, fast, fluid, calm.
- **Colour:** light sand by day, a truly dark desert night with stars. Colour
  is present (tinted cards in sand, dune rose and sage); actions are ink by
  day and sand by night; details tinted sunset orange by day, violet by night.
- **Type:** Red Hat Display (main), JetBrains Mono (technical details),
  Instrument Serif italic (a rare signature).
- **Shape:** soft rounding (12 / 16 / 24 / 28 px), subtle blur and gradients.
- **Logo:** two mirrored flowing strokes next to the "Hune" wordmark
  (`.da/logo*.svg`). Check it at 16 and 32 px.
- **Motif:** the gust line, used for loading, new tabs and empty states.
  No mascot.
- **Day and night are equal:** every screen is designed in both.
- **Original work only:** never reuse another product's assets, icons or
  wallpapers.

## Working rules

- Primary development platform: Windows. Keep everything building there.
- Rust: `cargo fmt`, `cargo clippy -- -D warnings` and `cargo test` pass before
  any commit.
- Never commit profile data, cookies, passwords or any file read from a real
  browser profile, not even as a test fixture. Build fixtures by hand.
- Import code handles secrets: keep them on the device, never log them, wipe
  them from memory after use (`zeroize`), and delete temporary copies.
- Dependencies: prefer well-maintained crates; record why each one is added.
- Read [`docs/research/`](docs/research/README.md) before designing a subsystem.
