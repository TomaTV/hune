# Releases and updates (Hune on Gecko)

Status: decided (G11), CI part written, no release made yet.

## What Hune ships

- A **portable zip** for Windows x64 (`Hune-<version>-windows-x86_64-portable.zip`),
  built by `hune/package.ts` on Floorp's prebuilt Firefox runtime. No
  Gecko compile.
- Later, an installer (needed for "default browser" registration and a
  Start menu entry). Not built yet.
- With each release, `hune-release.json`: version, date, file names,
  sizes, SHA-256, and an Ed25519 signature over all of it.

## How Hune updates: decision

**Hune does not use Firefox's updater.** Mozilla's updater
(`updater.exe`, MAR files) only installs MAR files signed with
certificates compiled into it; the runtime's copy trusts Floorp's or
Mozilla's keys, not Hune's. Using it would mean building the updater, which
is compiling Gecko code. Today all of Firefox's update machinery is off
(`DisableAppUpdate` policy, `app.update.*` prefs), so the runtime never
contacts Floorp's or Mozilla's update servers.

Instead:

1. At start (at most once a day, and only if the user leaves it on), Hune
   fetches `hune-release.json` from the latest GitHub release.
2. It checks the Ed25519 signature with the public key it ships
   (`hune/release-public-key.txt`, compiled into the chrome as a constant)
   using WebCrypto, which Firefox supports for Ed25519.
3. If the version is newer, Hune shows a quiet note ("Hune 0.2 is ready")
   with a button that downloads the zip (or installer), checks its SHA-256
   against the signed manifest, and opens it. The user stays in control;
   nothing is replaced behind their back.

Not built yet: steps 1 to 3 in the browser (the browser side is a small
feature module, after the first public release). The check is listed in
`docs/connections.md` once it exists, with its host (`api.github.com` /
`github.com`).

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

1. Update the version in `hune/package.ts` (`0.1.0-gecko.N`) and the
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
