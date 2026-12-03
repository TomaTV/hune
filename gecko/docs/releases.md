# Releases and updates (Hune on Gecko)

Status: decided (G11), CI part written, browser side built (2026-12-03),
no release made yet (no release key).

## What Hune ships

- A **portable zip** for Windows x64 (`Hune-<version>-windows-x86_64-portable.zip`),
  built by `hune/package.ts` on Floorp's prebuilt Firefox runtime. No
  Gecko compile.
- Later, an installer (needed for "default browser" registration and a
  Start menu entry). Not built yet.
- With each release, `hune-release.json`: version, date, file names,
  sizes, SHA-256, and an Ed25519 signature over all of it.

## How Hune updates

**Hune does not use Firefox's updater.** Mozilla's updater
(`updater.exe`, MAR files) only installs MAR files signed with
certificates compiled into it; the runtime's copy trusts Floorp's or
Mozilla's keys, not Hune's. Using it would mean building the updater, which
is compiling Gecko code. All of Firefox's update machinery is off
(`DisableAppUpdate` policy, `app.update.*` prefs) and `updater.exe` is not
in the package (`hune/apply.ts`, `UNUSED_FILES`).

Hune's own updater, `hune/chrome/modules/HuneUpdate.sys.mjs` (the parts
without the browser in `HuneUpdateCore.mjs`, tested by
`hune/update_test.ts`), registered in `hune/chrome/hune.manifest`:

1. **Check, at every launch.** Once the first window is up and the browser
   is idle (`browser-idle-startup`), Hune fetches the manifest at
   `hune.update.manifest` (default
   `https://github.com/TomaTV/hune/releases/latest/download/hune-release.json`),
   without cookies. Only a build that carries a release key checks: with
   `NONE-YET` the updater stays off and makes no request.
2. **Signature.** The manifest must have the shape `release.ts` writes
   (product `hune`, version, files with name, size and SHA-256) and an
   Ed25519 signature by the key the build carries. The key comes from
   `hune/release-public-key.txt`, written with the version from
   `hune/version.json` into `hune/modules/HuneBuild.mjs` at packaging
   (`hune/apply.ts`, `buildModule`). WebCrypto checks it; no pref can
   change the key.
3. **Version.** Semantic version order: `0.1.0-gecko.2` > `0.1.0-gecko.1`.
   Not newer: nothing happens, an old download is removed.
4. **Download.** The release's `…-windows-x86_64-portable.zip` (next to
   the manifest) is streamed into `<profile>/hune-update/`, never past the
   size the manifest gives, then read back to check its size and SHA-256.
   A mismatch deletes it.
5. **Alert.** Only then: a dot on the main menu button (sunset orange by
   day, violet by night) and a first entry in the main menu, "Update ready,
   restart to update" (12 languages; English and French written, the
   others machine-drafted).
6. **Install, on the user's restart.** The entry asks the open pages if
   Hune may quit; once the quit is certain (`quit-application-granted`) it
   starts `<profile>/hune-update/hune-update.cmd` hidden, and Hune quits.
   The script (`INSTALL_SCRIPT`) waits for that Hune process to exit (at
   most 2 minutes), checks the zip's SHA-256 again (`certutil`), unpacks it
   next to the install folder (`<folder>.update`, same drive), renames the
   install folder to `<folder>.old`, moves the new one in its place, starts
   `hune.exe -profile <same profile>`, then deletes the old folder and the
   zip. Any failure puts the old folder back and starts it again. Paths
   reach the script only as arguments (a path with `%` or `"` is refused);
   Windows commands are called by their full System32 path.
7. **Report.** The script writes one line per step to `install.log`
   (fixed messages, no path); the next start prints it in the browser
   console (`[hune-update] update installed: Hune …` or the failure) and
   deletes it.

A running program's folder cannot be replaced on Windows, hence the
script that waits for Hune to exit. It needs write access to the folder
that holds the install folder: true for a portable copy in the user's
folders, not for Program Files (the future installer will need its own
step).

Every failure (network, bad shape, bad signature, wrong size or SHA-256,
unpack, swap) is one `[hune-update]` line in the browser console and shows
nothing in the window. `hune.update.enabled` = `false` turns it all off.
Windows only for now; on Linux the updater only says so in the console.

The release workflow fails if the tag's version differs from
`hune/version.json`: a build that reported an older version than its
release would offer that release again at every launch.

## Signing

- **Manifests:** Ed25519 key pair made with
  `deno run -A hune/release.ts keygen`. The private key goes only into the
  repository secret `HUNE_RELEASE_KEY`; the public key into
  `hune/release-public-key.txt` (`NONE-YET` today, so a release fails
  closed). Losing the private key means shipping a new public key in a
  release signed with the old one, or asking users to reinstall.
- **Windows binaries (Authenticode):** not signed yet. Without a signature
  SmartScreen warns on first launch. Options, in order of preference:
  SignPath Foundation (free code signing for open-source projects, check their current terms; their
  certificate, signing happens in their service from the CI artifact),
  then a paid OV certificate on a hardware token. No Microsoft signing
  service (project rule). To decide with Thomas before the first public
  build.
- Firefox's own DLLs in the runtime keep their Mozilla/Floorp signatures.

## How a release is made

1. Update the version in `hune/version.json` (`0.1.0-gecko.N`) and the
   journal.
2. `git tag hune-gecko-v0.1.0-gecko.N && git push origin hune-gecko-v0.1.0-gecko.N`
3. `.github/workflows/hune-gecko-release.yml` builds, smoke tests, writes
   and signs the manifest, verifies it with the public key, and creates a
   **draft** release with the zip and the manifest.
4. A person downloads the draft, runs `TESTER.md`'s short list, and
   publishes it.

The workflow runs only on such a tag: it uses no CI time otherwise.

## Checked in the session

- `deno test -A hune/release_test.ts`: canonical form, signature ok,
  tampered manifest rejected, wrong key rejected (4 passed).
- End to end on the Linux zip with a throwaway key: `manifest` → `sign` →
  `verify` printed `signature ok`. The throwaway key was not kept.
- In the running Hune build (Firefox 161), WebCrypto verified a manifest
  signed by `release.ts` (`true`) and rejected a tampered body (`false`):
  the browser side can check signatures without new code in the engine.
- The release workflow itself has not run (no tag pushed; it would also
  fail closed without the secret and public key).
- 2026-12-03, updater in the browser (Windows test build, headless, local
  server, throwaway key made in the session's scratchpad and not kept):
  a manifest signed by another key is refused with one console line, no
  zip request, no dot; a signed manifest with a zip whose SHA-256 differs
  is refused after the download, the file deleted; a good one gives the
  dot and the menu entry (French label, first in the menu, day and night
  colours); "restart to update" on a throwaway copy replaced the folder
  (version 0.1.0-gecko.1 to 0.1.0-gecko.2), started the new Hune on the
  same profile, which then said "update installed" and "up to date";
  `hune.update.enabled` = false makes no request; a build without a key
  makes none either. The script alone: waits for a running process,
  refuses a zip with a wrong SHA-256 and starts the old Hune again.
