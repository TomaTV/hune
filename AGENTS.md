# Hune

> Hune (/yn/), the top of the mast.

Hune is an open-source desktop web browser built on Gecko, Firefox's
engine: a fork of [Floorp](https://floorp.app) with Hune's own interface,
pages and privacy defaults. It aims to be fast, light on memory, beautiful
and private, and good enough to be someone's main browser. It began on
[Servo](https://servo.org) in Rust; that code stays until it is removed.

Code, comments, commits and documentation are in English.

## Status

Pre-alpha. On the `gecko` branch, `gecko/` holds Floorp v12.21.4 plus
Hune's layer, packaged on Floorp's prebuilt Firefox 161 runtime with no
Gecko compile (milestones G0 to G15 of `docs/plans/gecko.md`, results in
`gecko/PROGRESS.md`, history in `gecko/JOURNAL.md`, state in
`gecko/HANDOFF.md`, Windows checks in `gecko/TESTER.md`). Build
instructions: `docs/building.md`.

Previous engine, kept until removed: the Cargo workspace (`crates/`,
`xtask/`) runs Servo in a frameless window with an HTML/CSS chrome
(milestones M0 to M6, results in `docs/research/14-phase1-plan.md`).

The repository also holds the design direction (`.da/`), research notes
(`docs/research/`), plans (`docs/plans/`) and the site (`site/`).

## Principles

1. **Fast and frugal.** Low memory, a responsive interface, nothing loaded
   that is not needed. Every performance claim is measured before it is
   published.
2. **Beautiful.** A designed interface, not a default one. See `.da/`.
3. **Useful.** Features that change daily browsing, not a checklist.
4. **Private.** Tracking blocked by default; user data stays on the device.

## Product scope

- **Engine: Gecko, through Floorp.** Servo cannot yet play adaptive
  video (MSE), hold calls (WebRTC) or play DRM, so Hune moved to a Floorp
  fork with Hune's interface (research notes 18 and 19, plan
  `docs/plans/gecko.md`). Nothing from Microsoft or Google: no WebView2,
  no CEF. DRM (Widevine) is off by default and downloaded only if the user
  turns it on.
- **Light by design.** Sessions restore only the active tab; hidden tabs are
  throttled; inactive tabs sleep and give their memory back, keeping scroll
  position and form state.
- **Ad and tracker blocking** by default: Firefox's strict tracking
  protection plus uBlock Origin, offered in the welcome tour (ticked by
  default) and installed from addons.mozilla.org. (The Servo build
  planned Brave's `adblock-rust`.)
- **Switching costs nothing.** One-shot import from Firefox (bookmarks,
  history, cookies, passwords, open tabs) and from Chromium browsers
  (bookmarks, history, and passwords through a CSV export). No sync service
  is planned for now.
- **Extensions.** Gecko runs WebExtensions as they are. Mods (CSS files
  for the interface or for sites) are managed in Hune's settings; user
  scripts come later.

## Architecture

- **Runtime.** Floorp's prebuilt Firefox runtime, pinned in
  `gecko/floorp-runtime.lock.json` (sha256 checked). Hune never compiles
  Gecko: a step that would need it is stopped and written down.
- **Floorp's tree.** `gecko/` is Floorp's source at the release pinned in
  `gecko/hune/upstream.json` (Deno, Vite, SolidJS features in
  `browser-features/chrome/common/`, React pages). Hune edits as few of
  Floorp's files as possible and lists each one in `gecko/hune/TOUCHED.md`.
- **Hune's layer.** `gecko/hune/`: branding, prefs (`prefs/hune.js`, each
  with its reason), enterprise policies, the theme and Hune's own pages
  (`chrome/`: new tab, welcome, settings, served as `chrome://hune-*`),
  and the scripts that package, check and test (`package.ts`, `apply.ts`,
  `check.ts`, `smoke.ts`, `session-smoke.ts`, `prefcheck.ts`,
  `strings.ts`, `netlog.ts`). Hune's features live next to Floorp's as
  `browser-features/chrome/common/hune-*`.
- **Updates and upstream.** Releases are signed manifests (Ed25519,
  `gecko/docs/releases.md`), not Firefox's MAR updater.
  `gecko/hune/upstream.ts` tracks Floorp and Firefox security releases
  (`gecko/docs/upstream.md`).

Previous engine, kept until removed (Servo, `crates/` and `xtask/`):

- The `servo` crate, pinned in `Cargo.toml`; its embedding API changes
  between releases, so read the docs of the pinned version (doc.servo.org)
  and never write it from memory. Only one crate depends on `servo`.
- The interface is HTML/CSS in a "chrome" webview composited over the
  content webviews; UI to core through `fetch` to `hune://` URLs checked in
  Rust, core to UI through script evaluation.
- Servo has no content-process sandbox on Windows; Hune planned its own.

## Roadmap

Each phase ends with something that can be shown publicly.

1. **Prototype** (Servo, done): one window, an address bar, tabs, the
   transparency test.
2. **Gecko switch** (G0 to G15, done on `gecko`, to be tested on Windows):
   Floorp fork, Hune's theme day and night, layout, spaces, onboarding,
   settings, mods, signed releases, upstream tracking.
3. **First public build.** Windows tests passed, `gecko` merged, a signed
   release, the landing page updated.
4. **Daily use.** Import checked on real profiles, memory measured
   (`gecko/docs/light.md`), French menus (language pack), user scripts.
5. **Remove Servo.** Delete `crates/` and `xtask/` once nothing needs them.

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
- Gecko: `deno run -A hune/check.ts` and `deno task test:host` pass before
  any commit (in `gecko/`). Never compile Gecko.
- Rust (previous engine): `cargo fmt`, `cargo clippy -- -D warnings` and
  `cargo test` pass before any commit that touches `crates/` or `xtask/`.
- Never commit profile data, cookies, passwords or any file read from a real
  browser profile, not even as a test fixture. Build fixtures by hand.
- Import code handles secrets: keep them on the device, never log them, wipe
  them from memory after use (`zeroize` in Rust), and delete temporary
  copies.
- Dependencies: prefer well-maintained crates and packages; record why each
  one is added.
- No "Floorp" or "Firefox" visible in the interface, except in the credits
  (`hune/strings.ts --check`).
- Read [`docs/research/`](docs/research/README.md) before designing a subsystem.
