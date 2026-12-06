<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-night.webp">
    <img src=".github/assets/banner-day.webp" alt="Hune: the wordmark behind a desert dune at dusk">
  </picture>
</p>

# Hune

Hune (/yn/, the top of the mast) is an open-source desktop browser built on
Gecko, the engine behind Firefox. It is a fork of [Floorp](https://floorp.app)
with its own interface, pages and privacy defaults. The goal is a fast,
light, private browser that is good enough to be your main one.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="gecko/docs/shots/g19-newtab-night.png">
    <img src="gecko/docs/shots/g19-newtab-day.png" alt="Hune's new tab page with vertical tabs, a search field and recent pages" width="860">
  </picture>
</p>

<p align="center"><sub>The new tab page, day and night. The tabs and tasks shown are test data.</sub></p>

## Status

Pre-alpha. There is no public release yet and no signed build, so expect
rough edges and do not rely on it for anything you cannot lose.

- Windows 10 and 11 (x86_64) is the main platform. Linux builds for
  development. macOS is not set up.
- The features below are written and were checked on a Linux package. The
  Windows checks are in progress; known gaps are listed in
  [`gecko/HANDOFF.md`](gecko/HANDOFF.md).

## Features

The full list is in [`gecko/FEATURES.md`](gecko/FEATURES.md).

- Day and night themes (or follow the system), vertical tabs, an inset page
  card and compact modes.
- Spaces, pinned tabs, split view and Glance to peek at a link. Tab folders
  are in progress.
- A launcher (Ctrl+T), a command palette (Ctrl+K) and Ctrl+Tab with previews.
  See [`gecko/docs/shortcuts.md`](gecko/docs/shortcuts.md).
- Inactive tabs sleep and give their memory back. `hune://memory` shows what
  each tab and extension costs. No performance figure is published until it
  is measured.
- Strict tracking protection, no telemetry, uBlock Origin offered on first
  start. The few connections an idle profile makes are listed in
  [`gecko/docs/connections.md`](gecko/docs/connections.md).
- Import of bookmarks, history, passwords and open tabs from Firefox-family
  and Chromium browsers.
- Firefox extensions run as they are. Mods (CSS for the interface or for
  sites) are managed in Hune's settings.
- 12 languages. Ten are machine drafts that need a native review.

## Build

Hune does not compile Gecko. It downloads a prebuilt runtime (pinned and
checksummed), builds the interface with Deno, and applies Hune's branding,
settings and theme.

```powershell
cd gecko
deno install
deno run -A hune/package.ts --target windows
```

Requirements, the installer, checks and CI are in
[`docs/building.md`](docs/building.md).

## Repository layout

- [`gecko/`](gecko): Floorp's source tree. Hune's own code is in
  [`gecko/hune/`](gecko/hune); the files changed in Floorp's tree are listed
  in [`gecko/hune/TOUCHED.md`](gecko/hune/TOUCHED.md).
- [`.da/`](.da/README.md): design tokens, logo and brand sheet.
- [`design/`](design): interface mock-ups.
- [`site/`](site): the landing page.
- [`AGENTS.md`](AGENTS.md): product scope, architecture and working rules.

## Contributing

Issues and pull requests are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md)
first, and open an issue before anything larger than a small fix. The project
follows a [code of conduct](CODE_OF_CONDUCT.md). Report security problems
privately, as described in [`SECURITY.md`](SECURITY.md).

## License

Hune is licensed under the [Mozilla Public License 2.0](LICENSE). The
components in a build are listed in
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

## Credits

Hune is built on [Floorp](https://floorp.app) and on the Mozilla Firefox
runtime, with their licenses kept. It is not affiliated with or endorsed by
Mozilla or Floorp.
