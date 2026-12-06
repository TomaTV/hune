# Building Hune

Hune runs on Gecko: Floorp's tree in `gecko/` plus Hune's layer, packaged
on Floorp's prebuilt Firefox runtime. Nothing is compiled: a build
downloads the locked runtime, builds the interface with Deno and Vite, and
applies Hune's branding, prefs, policies and theme.
The current state is in `gecko/HANDOFF.md`.

## Gecko

Windows 10 or 11, x86_64, is the main platform. Linux x86_64 builds too
(the cloud sessions use it); macOS is not set up.

### Requirements

| Tool | Why | How |
|---|---|---|
| Deno 2.9 | Runs Floorp's build (Vite) and Hune's scripts | `winget install DenoLand.Deno` or <https://github.com/denoland/deno/releases> |
| Git | Checkout; `hune/upstream.ts` uses it | <https://git-scm.com> |
| rcedit 2.0 (optional, Windows) | Sets the icon and version strings of `hune.exe` | <https://github.com/electron/rcedit/releases> |
| Inno Setup 6.7 (optional, Windows) | Builds the installer (`hune/installer.ts`) | <https://jrsoftware.org/isdl.php>; "Install for me only" needs no admin |

About 2 GB of disk: the runtime (a 142 MB download for Windows, cached
in `gecko/_dist/hune-cache`), Mozilla's 11 language packs (6 MB, cached
there too, pinned in `gecko/hune/langpacks.lock.json`), `node_modules`
(≈ 800 MB) and the package.

### Build and run

```powershell
cd gecko
deno install
deno run -A hune/package.ts --target windows --rcedit C:\tools\rcedit-x64.exe
```

The first build takes 2 to 5 minutes. It writes
`gecko\_dist\hune-package\Hune-<version>-windows-x86_64-portable.zip` and
the unpacked `gecko\_dist\hune-package\windows\Hune\hune.exe`. Run that
`hune.exe`. Its profile is in `%APPDATA%\Hune` (`~/.hune` on Linux), never
in Floorp's folder.

- `--skip-ui-build` reuses the last interface build: only when no
  TypeScript under `gecko/browser-features` changed.
- `deno run -A hune/apply.ts <unpacked folder>` re-applies only Hune's
  layer (theme, pages, prefs, branding) to an unpacked package;
  `deno run -A hune/langpacks.ts <unpacked folder>` unpacks the built-in
  languages again (run apply.ts after it).
- On Linux: `--target linux`, binary `hune-bin`.

### Installer

```powershell
deno run -A hune/installer.ts                 # after package.ts, Windows only
deno run -A hune/installer.ts --iscc C:\tools\inno\ISCC.exe --source <unpacked Hune folder>
```

It compiles `hune/installer/hune.iss` with Inno Setup's `ISCC.exe`
(`--iscc`, else `HUNE_ISCC`, else Inno Setup 6's usual folders) from
`gecko\_dist\hune-package\windows\Hune` and writes
`gecko\_dist\hune-package\Hune-<version>-windows-x86_64-setup.exe` next to
the zip (about a minute, 126 MB). The version comes from
`hune/version.json`. The installer is per user by default
(`%LOCALAPPDATA%\Programs\Hune`, no admin), registers Hune in Settings >
Default apps without making it the default, and keeps the profile
(`%APPDATA%\Hune`) on upgrade and uninstall. Details:
`gecko/docs/releases.md` ("Installer").

Silent test (no window), in a throwaway folder:

```powershell
pwsh -File hune/installer/smoke.ps1 -Setup _dist\hune-package\Hune-<version>-windows-x86_64-setup.exe -Dir C:\temp\hune-test\Hune
```

It installs, checks the files, the registry and the Start menu
shortcut, installs again over it, uninstalls and checks that nothing is
left. Inno Setup cannot read paths longer than 260 characters: keep the
source and test folders short (the package has paths of about 150
characters).

### Checks before a commit

```powershell
deno run -A hune/check.ts               # format, lint, types, unit tests of Hune's code
deno task test:host                     # Floorp's tool tests
deno run -A hune/strings.ts --check     # no "Floorp" left in visible strings
deno run -A hune/session-smoke.ts       # start, page, settings, console, clean quit
deno run -A hune/smoke.ts --url about:blank   # profile in Hune's folder
```

`hune/prefcheck.ts` (every Hune default applied) and `hune/netlog.ts`
(connections at idle) need a running build; `gecko/HANDOFF.md` lists the
commands.

### CI

`.github/workflows/hune-gecko-windows.yml` builds the Windows zip and the
installer, runs the checks, both smoke tests and the installer's silent
test (`hune/installer/smoke.ps1`). It runs on a manual dispatch, when
`gecko/ci/RUN` changes, and on pushes that touch packaging. The zip and
the installer are kept as artifacts for 14 days. Tags `v*` start the
release workflow, `.github/workflows/release.yml`
(`gecko/docs/releases.md`, "How a release is made").

### Upstream

`deno run -A hune/upstream.ts status` tells when Floorp or Firefox ship a
newer release (Firefox security releases included);
`gecko/docs/upstream.md` gives the update procedure.
