# SignPath Foundation application (free code signing for open source)

Text to copy into the application at https://signpath.org/apply.html.
Everything below the "Application text" heading is public wording and only
states what the repository shows; `[à compléter]` marks what Thomas has to
fill in. The sections "Before sending" and "Risks" are internal: do not
paste them.

## What the programme asks (checked 2026-12-03)

Source: https://signpath.org/terms (the page says it is a draft) and
https://about.signpath.io/product/open-source. The application form itself
(https://signpath.org/apply.html) is rendered by script behind a cookie
notice and its fields could not be read from here: open it and compare the
questions with the text below before sending.

Conditions listed on the terms page:

- No malware or potentially unwanted programs.
- An OSI-approved open source licence, without commercial dual licensing,
  for all components; no proprietary components (system libraries may be in
  the signed package).
- Actively maintained.
- Already released in the form that is to be signed.
- Functionality described on the download page or the store entry.
- For the Foundation's certificate: the signing team also maintains the
  source and signs only artifacts built from its own source; binaries built
  from source in a verifiable way (automated build in CI), each release
  approved manually for signing; multi-factor authentication for every team
  member (SignPath and the repository); authors, reviewers and approvers
  defined; a code signing policy on the home page and download pages with
  the attribution "Free code signing provided by SignPath.io, certificate by
  SignPath Foundation", team roles and privacy information; product name and
  version metadata set and enforced.

## Application text

**Project name:** Hune

**One line:** Hune is a free, open source desktop web browser for Windows,
built on Gecko, Mozilla's engine, with its own interface, pages and
privacy defaults.

**Description:** Hune (pronounced /yn/, "the top of the mast") aims to be a
fast, light and private browser that can be someone's main browser. It
blocks trackers by default (strict tracking protection, uBlock Origin
installed on first start), restores only the active tab at startup, puts
inactive tabs to sleep, imports bookmarks, history and passwords from other
browsers, and makes no background connection beyond a short documented list
(`gecko/docs/connections.md`). Extensions are WebExtensions. It is pre-alpha
today; a first public Windows build is the step this application is for.

**Publisher / team:** Flukx Studio (sole proprietorship of Thomas Devulder),
flukxstudio.fr. Maintainer: Thomas Devulder, GitHub `TomaTV`.
Contributors besides the maintainer: [à compléter].

**Repository:** https://github.com/hune-browser/hune ([à compléter]: the
repository must be public when the form is sent; it is not confirmed here).
The Windows browser lives in the `gecko/` directory of the `gecko` branch
([à compléter]: merged into `main` before the first release).

**Licence:** Mozilla Public License 2.0 (`LICENSE` at the root and in
`gecko/`), an OSI-approved licence. No commercial dual licensing.
Third-party notices: `THIRD-PARTY-NOTICES.md`.

**Home page and download page:** [à compléter: URL of the live site, with
the code signing policy and the attribution below].

**How the build is produced:**

- Builds run on GitHub Actions, on GitHub-hosted `windows-latest` runners,
  from the repository's own workflows:
  `.github/workflows/hune-gecko-windows.yml` (portable build and
  installer, started by a manual dispatch, a change to `gecko/ci/RUN` or a
  push that changes packaging on the `gecko` branch)
  and `.github/workflows/release.yml` (started only by pushing a tag
  `v*`).
- Steps, in the order the workflows run them: checkout of `gecko/` (no
  persisted credentials), Deno setup, restore of the pinned runtime cache,
  `deno install`, `deno run -A hune/package.ts --target windows`, then the
  installer: Inno Setup 6.7.4 (downloaded from its GitHub release, SHA-256
  checked) compiles `gecko/hune/installer/hune.iss` through
  `deno run -A hune/installer.ts`; then the smoke tests (`hune/smoke.ts`,
  `hune/session-smoke.ts`, `hune/installer/smoke.ps1`: silent install,
  upgrade and uninstall) and `hune/check.ts` (format, lint, types, unit
  tests).
- Hune never compiles Gecko. `hune/package.ts` assembles the package from
  a prebuilt Firefox 161 runtime, pinned by version and SHA-256 in
  `gecko/floorp-runtime.lock.json` (checked at download), builds Hune's own
  interface (TypeScript, built with Deno and Vite), applies Hune's branding,
  preferences and policies from `gecko/hune/`, and sets the icon and the
  Windows version strings (ProductName "Hune", product version from
  `gecko/hune/version.json`) with rcedit v2.0.0 (downloaded from its GitHub
  release).
- The release workflow also writes `hune-release.json` (version, sizes,
  SHA-256) signed with an Ed25519 key kept in the repository secret
  `HUNE_RELEASE_KEY`, verified in the job, and attaches it with the
  installer and the zip to a draft GitHub release that a person reviews and
  publishes. Nothing is published without that manual step.
- The signing step with SignPath is not in the workflows yet; it will be
  added after approval, on the release workflow only, after the build job
  uploads its artifact.

**What will be signed:**

- First, the Windows installer `Hune-<version>-windows-x86_64-setup.exe`,
  built by the workflows above from Hune's own script
  (`gecko/hune/installer/hune.iss`, Inno Setup); its uninstaller
  (`unins000.exe`, written by the installer at install time) too if the
  signing can run during the compile.
- `hune.exe`, the browser launcher.
- `private_browsing.exe`, the launcher for private windows.
- Not signed by Hune: the DLLs and other binaries of the Gecko runtime,
  which keep their original signatures.

**Release policy:**

- Releases are made by pushing a tag `v<version>`; the CI builds and
  attaches the files to a draft release; the maintainer reviews the
  draft, then approves the publishing job (a protected GitHub
  environment). Each signing request is approved manually by
  the maintainer.
- Versions follow `0.1.0-gecko.N` while pre-alpha; the version is recorded
  in `gecko/hune/version.json` and in the file properties of the signed
  executables.
- Only artifacts built from this repository by the workflows above are
  submitted for signing.
- Updates are announced through the signed manifest `hune-release.json`;
  the browser offers the download and checks its SHA-256 before use.

**Code signing policy (to publish on the site and in the README):**

> Free code signing provided by [SignPath.io](https://signpath.io),
> certificate by [SignPath Foundation](https://signpath.org).
>
> Roles. Author and reviewer: Thomas Devulder. Approver: Thomas Devulder.
> [à compléter: add people if the team grows.]
>
> Privacy. Hune does not send data about the user anywhere by default. The
> connections it makes on its own are listed in
> `gecko/docs/connections.md` ([à compléter: public URL]). The signing
> process receives only the build artifacts, never user data.

**Security of the team:** multi-factor authentication on the GitHub account
and on SignPath: [à compléter: confirm it is enabled].

## Before sending (internal)

1. Make the GitHub repository public and merge the `gecko` branch into
   `main` (or say in the form that releases come from `gecko`).
2. Put the site online with a download page that describes the browser, and
   add the code signing policy block above to the home page, the download
   page and the README, with the exact attribution sentence.
3. Publish a first release in the form to be signed (a zip or the
   installer): the programme wants a project "already released".
4. Turn on multi-factor authentication on the GitHub account and on the
   SignPath account.
5. Fill every `[à compléter]` above. Add the `hune-release.json` public key
   (`gecko/hune/release-public-key.txt` is `NONE-YET` until `keygen` is
   run) before the first tag.
6. Open https://signpath.org/apply.html and check the form's fields against
   this text.
7. Check the PE metadata of the executables: `hune/apply.ts` and then
   rcedit (`hune/package.ts`) both set company "Flukx Studio" and product
   "Hune" on the `.exe` files (rcedit said "Hune" as company before
   2026-12-03); the installer's own properties come from `hune.iss`
   (company Flukx Studio, product Hune, description "Hune Setup"). Check
   what the signed files really say. With the Foundation's certificate the
   publisher shown by Windows is SignPath Foundation, not Flukx Studio.
8. Ask whether SignPath can sign during the Inno Setup compile (so the
   uninstaller `unins000.exe` is signed too) or only the finished
   `setup.exe` (`gecko/docs/releases.md`, "Signing").

## Risks (internal)

- **"Signs only artifacts built from its own source."** `hune.exe` and
  `private_browsing.exe` are the runtime's prebuilt launcher binaries
  (re-iconed and re-versioned with rcedit; `private_browsing.exe` has the
  name of the program it starts patched in by `hune/apply.ts`), not
  compiled from Hune's source.
  The programme may refuse to sign them, or ask for a different
  arrangement (for example signing only a Hune-built installer and
  launcher). Ask them in the application, plainly, before relying on it.
- **"No proprietary components."** The Gecko runtime is open source (MPL),
  but check that nothing closed ships in the package (Widevine is not
  downloaded by default; the OpenH264 binary is fetched at run time, not
  shipped).
- **Do not paste** the name of the upstream browser project this tree
  comes from into the public text (rule of the project); the application
  says "built on Gecko, Mozilla's engine". If SignPath asks for upstream
  sources, answer the question directly rather than leave it out.
- The terms page is marked as a draft and may change: re-read it the day
  of the application.
