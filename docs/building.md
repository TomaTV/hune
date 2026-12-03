# Building Hune

Hune runs on Gecko: Floorp's tree in `gecko/` plus Hune's layer, packaged
on Floorp's prebuilt Firefox runtime. Nothing is compiled: a build
downloads the locked runtime, builds the interface with Deno and Vite, and
applies Hune's branding, prefs, policies and theme. The plan is
`docs/plans/gecko.md`; the state is in `gecko/HANDOFF.md`.

The Servo build below is the previous engine, kept until it is removed.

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
the installer are kept as artifacts for 14 days. Tags `hune-gecko-v*`
start the signed release workflow (`gecko/docs/releases.md`).

### Upstream

`deno run -A hune/upstream.ts status` tells when Floorp or Firefox ship a
newer release (Firefox security releases included);
`gecko/docs/upstream.md` gives the update procedure.

## Previous engine: Servo (kept until removed)

The Rust workspace (`crates/`, `xtask/`) runs Hune on Servo. It still
builds as below. It will be removed once the Gecko build replaces it for
daily use.

Windows 10 or 11, x86_64. Other platforms are not set up yet.

### Requirements

| Tool | Why | How |
|---|---|---|
| Rust (rustup) | `rust-toolchain.toml` pins Rust 1.99.1, Servo 0.8.0's own toolchain; rustup fetches it on the first build | <https://rustup.rs> |
| Visual Studio Build Tools 2022, "Desktop development with C++" with **C++ ATL for v143** | C and C++ parts of Servo (mozjs, ANGLE) | Visual Studio Installer, components `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` and `Microsoft.VisualStudio.Component.VC.ATL`; keep the MSVC tools up to date |
| LLVM/Clang 19 or later | `bindgen` needs `libclang` | `winget install --id LLVM.LLVM -e`, then `LIBCLANG_PATH=C:\Program Files\LLVM\bin` |
| GStreamer 1.28, MSVC x86_64, **runtime and development** installers | Audio and video (Servo's `media-gstreamer` feature) | <https://gstreamer.freedesktop.org/download/> |
| Git with long paths | Servo's paths are long | `git config --global core.longpaths true` |

Having more than one Visual Studio version installed is a known source of
trouble; build from a shell set up by Build Tools 2022's `vcvars64.bat`.

### Environment

In a `cmd` shell (adapt the GStreamer path to your installation):

```bat
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
set "LIBCLANG_PATH=C:\Program Files\LLVM\bin"
set "CARGO_TARGET_DIR=C:\t\hune"
set "GSTREAMER_1_0_ROOT_MSVC_X86_64=C:\gstreamer\1.0\msvc_x86_64\"
set "PKG_CONFIG=%GSTREAMER_1_0_ROOT_MSVC_X86_64%bin\pkg-config.exe"
set "PKG_CONFIG_PATH=%GSTREAMER_1_0_ROOT_MSVC_X86_64%lib\pkgconfig"
set "PATH=%LIBCLANG_PATH%;%GSTREAMER_1_0_ROOT_MSVC_X86_64%bin;%PATH%"
```

- **Short target directory.** With `target\` inside a deep checkout,
  mozangle's build script fails with Windows error 206 (command line too
  long). Point `CARGO_TARGET_DIR` at a short path such as `C:\t\hune`.
- **`GSTREAMER_1_0_ROOT_MSVC_X86_64`** is the installation root, with a
  trailing `\`. `cargo xtask build` reads it to copy the GStreamer plugins
  and DLLs next to `hune.exe`.
- **Parallel jobs.** A Servo build needs 4 to 6 GB of RAM at its peak, more
  with many jobs. On a machine you are using, limit the jobs, for example
  `set CARGO_BUILD_JOBS=8` (or `-j 8` on the command line), and run the
  build at low priority (`start /low /b /wait cargo ...`).

### Build and run

Use `cargo xtask`, not plain `cargo build`: it also copies next to
`hune.exe` the files Hune needs at run time (ANGLE's `libEGL.dll` and
`libGLESv2.dll`, GStreamer's plugins and DLLs, `THIRD-PARTY-NOTICES.md`
and `licenses\`).

```bat
cargo xtask build              :: debug, %CARGO_TARGET_DIR%\debug\hune.exe
cargo xtask build --release    :: release
cargo xtask run --release -- https://servo.org
```

Without a URL, Hune opens an empty tab with the address field focused.

Hune keeps its profile in `%LOCALAPPDATA%\Hune\Profiles\default\`
(settings in `config.toml`, Servo's cookies and site data in `servo\`);
`hune --profile <folder> [url]` uses another one, created if missing. The
folder must be private to you (not shared, not synced): Hune sets its
access list to you and SYSTEM at every start, and the default profile
does not start if that fails. One Hune runs per profile: a second one on
the same profile says so and exits with code 3. Edit `config.toml` while
Hune is closed (`theme`, `compact`, `search`, as its header lists); a file
that does not load is kept as `config.toml.invalid-<unix seconds>`.

`servo\` holds a `data-format` number that Hune owns (`ENGINE_DATA_FORMAT`
in `hune-engine`), not Servo's version: bump it only when a Servo upgrade
cannot read the folder. Hune then moves it to
`servo.old-<format>-<unix seconds>` (never over an earlier one) and
deletes those after 30 days, or at once on "clear browsing data".

"Clear browsing data" (`clear-data`) clears cookies, localStorage and
sessionStorage only: not IndexedDB, the Cache API or the HSTS list,
which Servo 0.8.0 cannot clear from the embedder.

A first build takes 15 to 25 minutes and about 15 GB of disk.

Before a commit:

```bat
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo deny check
```

`cargo deny` comes from `cargo install --locked cargo-deny`.

### Development switches

Read in debug builds; in release builds only where noted.

- `HUNE_PREFS=name=value;name=value` overrides Servo preferences (field names
  of `Preferences` in `servo-config`). Values of the wrong type are skipped
  with a warning. Release builds read it only with `HUNE_DEV_PREFS=1`.
  It applies after Hune's own defaults (`hune-engine/src/compat.rs`: the
  web platform features Hune turns on, the user agent), so it can turn any
  of them back off, for example `dom_indexeddb_enabled=false`.
- `HUNE_LOG=<filter>` installs a logger for Servo's `log` records on
  stderr, with an `env_logger` filter such as `net=warn`; `HUNE_LOG=net`
  is short for `error,net=warn`, which shows the cause of network errors
  (the release build has no console: redirect stderr, `2> net.log`). Same
  rule for release builds. Without it, Servo's logger reads `RUST_LOG`.
  Network records can contain URLs: don't share such a log as is.
- `HUNE_SVG_COLOR=0` turns off the script that copies the text colour onto
  inline `<svg>` icons in content tabs (`hune-engine/src/svg-color.js`).
  The copied colour is fixed: it does not follow a later theme or class
  change, nor `:hover`. Same rule for release builds.
- `HUNE_STARTUP_LOG=1` writes the startup timeline to stderr and
  `%LOCALAPPDATA%\Hune\startup.log` in release builds too (always on in
  debug). The log names pages by scheme and host only.
  It also names the GPU (`GL_RENDERER`, which adapter ANGLE picked), the
  chrome page's load and first frame, and when the window was created
  (hidden) and shown (on the chrome's first frame, or 1.5 s later at most:
  "window shown by timeout" on stderr).
- `HUNE_BENCH=1` runs the measurement phases of the transparency spike
  (chrome animating, content scrolling, both, resizes), prints frame costs
  and paint counts, appends them to `%LOCALAPPDATA%\Hune\bench.log` and
  quits. `HUNE_CAPTURE=<dir>` saves the composited window and both
  surfaces as PNG once the pages have loaded (and frames after each bench
  resize). `HUNE_SIZE=WxH` sets the initial window size in physical
  pixels; `HUNE_NO_CHROME=1` opens the content webview alone. Read in
  release builds only with `HUNE_DEV_PREFS=1`.
- `HUNE_IPC_BENCH=1`: once both pages have loaded, the chrome page sends
  500 `ping` commands one after the other and measures each round trip
  (`fetch` to its reply); Hune appends p50 / p95 / max to
  `%LOCALAPPDATA%\Hune\bench.log` and quits. Same rule for release builds.
- `HUNE_THEME=day|night` ignores the system's dark mode (chrome and page).
  `HUNE_CHROME=spike` draws the M1 transparency page instead of the window
  frame (the bench always does). Same rule for release builds.
- `HUNE_TEST_CHROME_DELAY=<ms>`: the chrome's frames do not show the
  window before this many milliseconds, to test the timeout that shows it
  anyway. Same rule for release builds.
- `HUNE_TABS=N` (1 to 50) opens N tabs of the start page, the last one shown
  (`HUNE_TABS_BLANK=1`: the first one and N − 1 empty tabs), to measure
  memory per tab and the throttling of hidden tabs. `HUNE_SURFACE_PER_TAB=1`
  gives each tab its own surface (a WebRender instance each), for
  comparison. `HUNE_ALLOW_POPUPS=1` lets pages open tabs without a click
  (the security run sets it); `HUNE_GESTURE_ON_LOAD=1` counts a page as
  clicked once it has loaded (the security run's popup loop, under the
  5 s rule). Each tab switch logs
  `hune: tab switch: <ms> ms to the first frame`. Same rule for release
  builds.

- `HUNE_PROFILE=<folder>` is `--profile <folder>` (the command line wins).
  `HUNE_NO_DIALOGS=1`: a profile in use exits without its message box.
  `HUNE_CLEAR_DATA=cookies,site-data` clears that data as the engine
  starts, as the `clear-data` command does. For scripted runs.

With the development switches (debug builds, or `HUNE_DEV_PREFS=1`), on
stderr only (nothing is written to disk): each switcher thumbnail
logs `hune: thumbnail: <ms> ms, <bytes> bytes, <n> held, <bytes> bytes in
all`, and each opening of the Ctrl+Tab cards
`hune: switcher: <ms> ms to the first frame`.

### Security run

`cargo xtask security [--release]` builds Hune, serves
`xtask/security/attack.html` from a local server (127.0.0.1, a free port)
and opens it in Hune. The page tries to reach `hune://ipc` and
`hune://chrome` every way it can (fetch, XHR, a worker, `sendBeacon`,
images, scripts, preloads, CSS, frames, `window.open`, redirects from
http, navigations) and to open `data:` and `file:` URLs (links, forms,
meta refresh, redirects), and reports each result to the server. It
ends by opening a `blob:` page, which Hune allows. The run sets
`HUNE_ALLOW_POPUPS=1`, so the tabs `window.open` and named link targets
open reach the navigation checks and must stay on `about:blank`. A second
phase opens `/popups` with the gesture rule on: one simulated click, 50
`window.open`, one tab at most. Hune's
refusals are
the stderr lines starting with `hune: security: refused`. Every attempt that could run a command sends
`close`. The run fails if the page saw one succeed, did not finish, or
Hune exited. It opens a window for about 20 seconds: run it when the
desktop is free.

Both phases run on a temporary profile of their own, deleted afterwards.

### Profile run

`cargo xtask profile [--release]` builds Hune and runs it several times on
one temporary profile against the same local server: a page sets a value
in an HTTP cookie, a script cookie, localStorage and IndexedDB; Hune is
closed as the user would (`WM_CLOSE`) and started again to read them back;
a second Hune on the profile must exit with code 3; Hune is killed 5 s and
15 s after a new value (what survives is printed; cookies are saved every
10 s); `HUNE_CLEAR_DATA` must empty the cookies and localStorage, keep
them empty after a hard kill right after, and delete a set-aside
`servo.old-*` folder. It opens
windows for about a minute: run it when the desktop is free.

`cargo xtask serve` starts the same server alone and prints its pages:
two linked pages with a favicon (page A also opens page B in a new tab
by a link and by `window.open`, and tries a popup without a click), an
animation that prints its frames every 2 seconds (`/anim`, for hidden
tabs), a text field that prints the keys it receives (`/input`, for
keyboard routing between tabs), a page that arrives over 30 seconds (`/slow`, for the stop
button), one whose response waits 8 seconds (`/slow-head`), and the
attack page. Stop it with Ctrl+C.

### GPU test

`cargo test -p hune-engine --test transparency -- --ignored --nocapture`
renders the chrome spike page on the GPU in a hidden window and checks the
alpha of known pixels. It needs a desktop session, so `cargo test` skips it.
