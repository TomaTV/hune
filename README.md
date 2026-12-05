<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-night.webp">
    <img src=".github/assets/banner-day.webp" alt="Hune: the wordmark behind a desert dune at dusk">
  </picture>
</p>

<p align="center"><em>Hune (/yn/), the top of the mast.</em></p>

<p align="center">
  An open-source desktop browser on Gecko, the engine behind Firefox.<br>
  Calm, private, and meant to be someone's main browser.
</p>

<p align="center">
  <img alt="Status: pre-alpha" src="https://img.shields.io/badge/status-pre--alpha-6E5BA8?style=flat-square">
  <img alt="Licence: MPL-2.0" src="https://img.shields.io/badge/licence-MPL--2.0-2B2118?style=flat-square">
  <img alt="Platform: Windows first" src="https://img.shields.io/badge/platform-windows%20first-E0763A?style=flat-square">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="gecko/docs/shots/g19-newtab-night.png">
    <img src="gecko/docs/shots/g19-newtab-day.png" alt="Hune's new tab page: vertical tabs on the left, a clock, a search field, tasks and recent pages" width="860">
  </picture>
</p>

<p align="center"><sub>The new tab page, day and night (it follows your system). Real captures; the tabs and tasks are test data.</sub></p>

---

> [!NOTE]
> **Pre-alpha.** There is no public release yet, and no signed build. You
> can build Hune yourself (below). Expect rough edges, and do not rely on it
> for anything you cannot lose.

## What Hune is

Hune is a browser with its own interface on top of a real engine, so pages
are rendered by Gecko, as in Firefox. It is built around four ideas: fast
and frugal, beautiful, useful, private. Tabs live in a sidebar, grouped in
spaces and folders. The page sits as an inset card. Nothing you do is sent
to an account, and Hune has no sync service.

Hune is made by Flukx Studio and is free software.

## What is built

All of this exists in the code and was checked on a Linux package. The
Windows checks are still being done (see Status). The complete list is in
[`gecko/FEATURES.md`](gecko/FEATURES.md).

- **A calm window.** Day (sand) and night (desert at dusk) themes, or follow
  the system. Vertical tabs, a quiet top bar, compact modes that slide back
  at the window's edge.
- **Spaces.** Group tabs by what they are for, each with a name, an icon and
  a colour; a space can keep its own cookies and sign-ins. Folders, pinned
  Essentials, split view of up to four tabs, and Glance to peek at a link in
  a card.
- **Quick to move around.** A launcher on Ctrl+T, a command palette on
  Ctrl+K, Ctrl+Tab with previews, real zoom at the pointer. See
  [`gecko/docs/shortcuts.md`](gecko/docs/shortcuts.md).
- **Light by design.** Inactive tabs sleep and give their memory back, and
  only the active tab loads when Hune starts. `hune://memory` shows what each
  tab and extension costs. No performance figure is published until it is
  measured.
- **Private by default.** Strict tracking protection, no telemetry, no
  Google or Microsoft services. uBlock Origin is installed on first start.
  An empty profile contacted 6 hosts at idle (measured on Linux), every one explained in
  [`gecko/docs/connections.md`](gecko/docs/connections.md).
- **Switching costs little.** Import bookmarks, history, passwords and open
  tabs from Firefox-family and Chromium browsers.
- **Extensions and mods.** Firefox extensions run as they are. Mods (CSS
  for the interface or for sites) are managed in Hune's settings.
- **12 languages**, built in. Ten of them are machine drafts that need a
  native review.

## Status

| | |
|---|---|
| Stage | Pre-alpha. The browser runs and its features are written; the checks on Windows are in progress |
| Platforms | Windows 10 and 11 (x86_64) first. Linux builds for development. macOS is not set up |
| Releases | None yet. Builds are not code-signed, so Windows SmartScreen will warn |
| Updates | Signed manifests, checked at each launch, once a release key exists ([`gecko/docs/releases.md`](gecko/docs/releases.md)) |
| Known gaps | Import on real profiles, Windows checks of the installer and menus, a native review of the translations. The list is in [`gecko/HANDOFF.md`](gecko/HANDOFF.md) |

`hune://` addresses work when typed in the address bar, not as links inside
a web page ([why](gecko/docs/shortcuts.md)).

Hune began as a prototype on the Servo engine. That code was removed
once the Gecko build replaced it; it stays in the git history.

## Build it

Hune never compiles Gecko. It downloads a prebuilt runtime (pinned and
checksummed), builds the interface with Deno, and applies Hune's branding,
settings and theme. About 2 GB of disk, 2 to 5 minutes the first time.

```powershell
cd gecko
deno install
deno run -A hune/package.ts --target windows
```

This writes a portable zip and an unpacked `hune.exe` under
`gecko/_dist/hune-package/`. Requirements, the installer, checks and CI are
in [`docs/building.md`](docs/building.md).

Test builds of the `gecko` branch are attached to the runs of the
[Windows workflow](https://github.com/TomaTV/hune/actions/workflows/hune-gecko-windows.yml)
(GitHub asks you to sign in to download artifacts).

## Contribute

Issues and pull requests are welcome. Read
[`CONTRIBUTING.md`](CONTRIBUTING.md) first: open an issue before anything
larger than a small fix. The project follows a
[code of conduct](CODE_OF_CONDUCT.md). Everything in the repository is in
English; translations of Hune's pages are the exception and are always
welcome.

To report a security problem, do not open a public issue: use the process
in [`SECURITY.md`](SECURITY.md).

## The repository

- [`gecko/`](gecko): the browser. Hune's own code is in [`gecko/hune/`](gecko/hune);
  [`gecko/HANDOFF.md`](gecko/HANDOFF.md) is the current state,
  [`gecko/TESTER.md`](gecko/TESTER.md) the checklist for testing on Windows.
- [`AGENTS.md`](AGENTS.md): product scope, architecture and working rules.
- [`.da/`](.da/README.md): the design direction, tokens, logo and brand sheet.
- [`site/`](site): the landing page.
- [`docs/building.md`](docs/building.md): build instructions.

## Licence

Hune is licensed under the [Mozilla Public License 2.0](LICENSE). It is
published by Flukx Studio. Hune is built on Floorp and the Mozilla Firefox
runtime, with their licences kept. The components in the package, and what
Hune downloads instead of shipping, are listed in
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md); both files are included
in every build. Hune is not affiliated with or endorsed by Mozilla or Floorp.
