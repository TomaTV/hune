<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".da/logo-light.svg">
    <img src=".da/logo.svg" alt="Hune logo" width="96">
  </picture>
</p>

<h1 align="center">Hune</h1>

<p align="center"><em>Hune (/yn/), the top of the mast.</em></p>

<p align="center">A browser as light as the wind. Open source, written in Rust, built on <a href="https://servo.org">Servo</a>.</p>

---

**Status: pre-alpha, nothing to run yet.** The project is in its research and
design phase. Phase 1 (a first window with Servo, an address bar and tabs)
starts next.

## What Hune wants to be

- **Calm.** An interface that steps back: spaces, vertical tabs, a quiet
  address bar.
- **Light.** Tabs you leave fall asleep and give their memory back. Ads are
  blocked natively.
- **At home.** Your bookmarks, history and sign-ins come along from Firefox,
  and any page can open in another browser in one click.

## Under the hood

| | |
|---|---|
| Engine | Servo, embedded through the `servo` crate |
| Interface | HTML/CSS, rendered by Servo (to be confirmed by the prototype) |
| Ad blocking | `adblock-rust`, native |
| Primary platform | Windows, then macOS and Linux |

## Repository

- [`AGENTS.md`](AGENTS.md): product, architecture, design direction and working
  rules. Read it first.
- [`.da/`](.da/README.md): design direction. Open `.da/brand.html` and
  `.da/landing.html` in a browser.
- [`docs/research/`](docs/research/README.md): research notes on Servo, compatibility, profile
  import, security and privacy, performance, features and extensions.
- `.leashr/`, `.claude/settings.json`: agent governance with
  [Leashr](https://github.com/Leashr/leashr-skills).

## License

To be decided before the first release.
