<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-night.webp">
    <img src=".github/assets/banner-day.webp" alt="Hune: the wordmark behind a desert dune at dusk">
  </picture>
</p>

<p align="center"><em>Hune (/yn/), the top of the mast.</em></p>

<p align="center">
  A browser as light as the wind.<br>
  Open source, written in Rust, built on <a href="https://servo.org">Servo</a>.
</p>

<p align="center">
  <img alt="Status: pre-alpha" src="https://img.shields.io/badge/status-pre--alpha-6E5BA8?style=flat-square">
  <img alt="Built with Rust and Servo" src="https://img.shields.io/badge/built%20with-rust%20%2B%20servo-2B2118?style=flat-square">
  <img alt="Platform: Windows first" src="https://img.shields.io/badge/platform-windows%20first-E0763A?style=flat-square">
</p>

---

> [!NOTE]
> **Nothing to run yet.** Hune is in its research and design phase. Phase 1, a
> first window with Servo, an address bar and tabs, starts next.

## What Hune wants to be

- **Calm.** An interface that steps back: spaces, vertical tabs, a quiet
  address bar.
- **Light.** Only the active tab restores; tabs you leave fall asleep and give
  their memory back. Ads and trackers are blocked natively.
- **Two engines, one window.** Servo by default, with a per-site fallback to
  WebView2 for the sites Servo cannot run yet, shown by a badge on the tab.
- **At home.** Bookmarks, history and sign-ins come along from Firefox and
  Chromium browsers in one go.
- **Private.** Your data stays on your device.

## Under the hood

| | |
|---|---|
| Engine | Servo, embedded through the `servo` crate |
| Fallback | WebView2 (Windows), per site |
| Interface | HTML/CSS, rendered by Servo (to be confirmed by the prototype) |
| Ad blocking | `adblock-rust`, native |
| Primary platform | Windows, then macOS and Linux |

## Roadmap

1. **Prototype.** One window, Servo, an address bar, tabs.
2. **Identity.** The interface designed end to end, the landing page, a first public build.
3. **Daily use.** Firefox import, ad blocking, tab sleeping, keyboard shortcuts.
4. **Two engines.** The WebView2 fallback, its routing list and engine badge.
5. **Extensions.** Mods, then a subset of the WebExtensions API.

## Repository

- [`AGENTS.md`](AGENTS.md): product, architecture, design direction and working
  rules. Read it first.
- [`site/`](site): the landing page (Next.js). `npm install`, then `npm run dev`
  and open <http://localhost:4317>.
- [`.da/`](.da/README.md): design direction: tokens, logo, brand sheet.
- [`docs/research/`](docs/research/README.md): research notes on Servo, compatibility, profile
  import, security and privacy, performance, features and extensions.
- `.leashr/`, `.claude/settings.json`: agent governance with
  [Leashr](https://github.com/Leashr/leashr-skills).

## License

To be decided before the first release.
