# Third-party notices

Hune is licensed under the Mozilla Public License 2.0 (see `LICENSE`).
This file lists what the Hune package for Windows (the portable zip and the
installer, which carry the same folder) contains that others wrote, and
what Hune downloads instead of shipping. Each part keeps its own licence.

The package ships this file and `LICENSE` at the top of its folder
(`gecko/hune/apply.ts`, `LICENCE_FILES`). The full licence texts of the
Gecko runtime's own components are in the browser: open **Settings, About**
and choose Licences, or type `about:license`.

This file covers the Gecko build in `gecko/`. The earlier Servo build
(`crates/`, `xtask/`) is not in the package; its notices (GStreamer, ANGLE,
Servo's Rust crates) were removed from this file with this change and stay
in the git history. They must come back before that build ships again.

## The runtime

Hune packages a prebuilt browser runtime, without compiling it. It is
pinned in `gecko/floorp-runtime.lock.json` (sha256 checked).

| Component | Where | Licence |
|---|---|---|
| Gecko and the Firefox 161 browser code, with NSS, `xul.dll`, `mozglue.dll`, `nss3.dll` and the other Mozilla libraries | the install folder | MPL-2.0, and the licences of the parts listed in `about:license` |
| The runtime's build, from the Floorp-Runtime project (<https://github.com/Floorp-Projects/Floorp-Runtime>) | the install folder | MPL-2.0 |
| ANGLE: `libEGL.dll`, `libGLESv2.dll` | the install folder | BSD-3-Clause |
| ONNX Runtime: `onnxruntime.dll`, `mozinference.dll` (on-device translation) | the install folder | ONNX Runtime and its dependencies: the licences listed in `about:license`; MPL-2.0 for Mozilla's part |
| DirectX Shader Compiler: `dxcompiler.dll` | the install folder | the licences of DirectXShaderCompiler and its dependencies, listed in `about:license` (upstream: its `LICENSE.TXT` on GitHub, microsoft/DirectXShaderCompiler) |
| `lgpllibs.dll`, `mozavcodec.dll`, `mozavutil.dll` (FFmpeg decoders built by Mozilla) | the install folder | LGPL-2.1 (FFmpeg and Libav code, listed in `about:license`); source at <https://ffmpeg.org/> and in Mozilla's tree |
| Media codecs built by Mozilla: `gkcodecs.dll` (libvpx, dav1d, libaom, Opus, Vorbis, Ogg, Theora and others) | the install folder | each project's licence (BSD-style), listed in `about:license` |
| NSS (network security services): `nss3.dll`, `freebl3.dll`, `softokn3.dll` | the install folder | MPL-2.0 |
| ClearKey (test key system): `wmfclearkey.dll`, `gmp-clearkey/` | the install folder | MPL-2.0 |
| Helpers of the runtime: `plugin-container.exe`, `private_browsing.exe` (renamed Hune's), `notification-helper.exe`, `nmhproxy.exe`, `AccessibleMarshal.dll`, `notificationserver.dll`, `msixcomserver.dll`, `InstallationDirLayout.dll`, `marshal.dll` | the install folder | MPL-2.0 |
| Windows App SDK libraries: `Microsoft.*.dll`, `CoreMessagingXP.dll` | the install folder | Microsoft. Hune keeps them because Firefox 161 uses them for the Windows 11 title bar. The licence file that goes with these exact DLLs was not checked; see below |
| pdf.js, with its CMaps and the Liberation Sans and Foxit standard fonts | `chrome/pdfjs/` | Apache-2.0 (pdf.js), BSD-3-Clause (CMaps), SIL OFL 1.1 (Liberation), Foxit's licence (`LICENSE_FOXIT` next to the fonts) |
| Twemoji Mozilla (`fonts/TwemojiMozilla.ttf`) | the install folder | The emoji art is CC BY 4.0, copyright 2018 Twitter, Inc and other contributors (`about:license`, Twemoji License) |
| Dictionaries and hyphenation tables (`dictionaries/`, `hyphenation/`) | the install folder | various open licences, each named in `about:license` (the en-US dictionary is built from Hunspell and SCOWL data) |
| Mozilla's built-in add-ons and web compatibility fixes | `browser/` | MPL-2.0 |

Firefox's JavaScript files in the package are stored without comments and
indentation (`gecko/hune/minify.ts`), so their MPL-2.0 headers are not in
those copies; the same code, with its notices, is Mozilla's published
source (<https://github.com/mozilla-firefox/firefox>, release 161.0) and
Floorp-Runtime's.

## The interface and the tree Hune builds on

Hune's interface is a fork of Floorp, an open-source browser by Ablaze
(<https://github.com/Floorp-Projects/Floorp>, MPL-2.0, tag v12.21.4 in
`gecko/hune/upstream.json`). `gecko/LICENSE` is Floorp's copy of the MPL.
Hune's own files sit in `gecko/hune/` and next to Floorp's features as
`hune-*`; `gecko/hune/TOUCHED.md` lists every Floorp file Hune changed.

Floorp's own README credits the projects its tree carries. They are listed
here because that tree is in this repository and part of it is in the
package. Which of these parts a given Hune build still loads was not
checked file by file.

| Project | Licence |
|---|---|
| Mozilla Firefox, by Mozilla and contributors (<https://www.mozilla.org/credits/>) | MPL-2.0 |
| Noraneko, by NyanRus (<https://github.com/nyanrus/noraneko-runtime>) | MPL-2.0 |
| Firefox UI Fix (Lepton), by black7375 (<https://github.com/black7375/Firefox-UI-Fix>) | MPL-2.0 |
| Pulse Browser, by Fushra (<https://github.com/pulse-browser/browser>) | MPL-2.0 |
| userChromeCSS Loader, by Griever | MIT |
| Paxmod, by numirias (<https://github.com/numirias/paxmod>) | MIT |

Floorp's settings hub (`about:hub`, `noraneko/pages-settings/`) also ships
two font families as web fonts (131 `.woff2` subsets): Inter and Noto Sans
JP, both under the SIL Open Font License 1.1. The hub also still carries
Floorp's logo and its design previews (`Floorp_Logo_*.svg`,
`Floorp_UI_*.svg`): Floorp's images, shown only on the hub's design and
about views; to be replaced or removed (`gecko/QA-REPORT.md`).

The built interface bundles JavaScript libraries, under MIT, ISC, Apache-2.0
and CC0 terms: SolidJS, React and React DOM, React Router, React Hook Form,
Radix UI components, i18next, Tiptap, dnd-kit, cmdk, Recharts, lucide
icons, Simple Icons, qr-code-styling, Tailwind CSS and clsx, among others.
Their exact versions are in `gecko/pnpm-lock.yaml`. A generated list of
every bundled package with its licence text is still to be produced.

Floorp's name and logo are Floorp's. Hune's name, icons and pictures are
its own, and the interface shows no Floorp or Firefox name outside the
credits; the only Floorp pictures left in the package are the hub's,
named above.

## Language packs

The built-in languages are Mozilla's language packs of Firefox 161.0
(`gecko/hune/langpacks.lock.json`, sha256 checked), unpacked into the
package and not downloaded at run time. Licence: MPL-2.0. Hune's own
words in each language are Hune's, under MPL-2.0; in ten of the twelve
languages they are machine drafts waiting for a native review.

## Fonts and pictures made for Hune

| Item | Licence |
|---|---|
| Red Hat Display (variable), `gecko/hune/chrome/fonts/` | SIL Open Font License 1.1 (`OFL-RedHatDisplay.txt` next to the font) |
| Instrument Serif Italic, same folder | SIL Open Font License 1.1 (`OFL-InstrumentSerif.txt`) |
| New tab dunes (`gecko/hune/chrome/pages/backgrounds/`), logo and icons | Original work for Hune, MPL-2.0. The dunes are computed by `gecko/hune/art/dunes.py`; no photograph |

JetBrains Mono is named in Hune's style sheets as a preference, but the
font is not bundled: it is used only if the computer has it installed.

The package ships both fonts and their licence texts together, in the
install folder's `hune/fonts/` (`chrome://hune-fonts/`).

## Downloaded, not shipped

| Item | When | Licence |
|---|---|---|
| uBlock Origin, by Raymond Hill (<https://github.com/gorhill/uBlock>) | installed by policy from addons.mozilla.org on first start, if the user keeps the setting on | GPL-3.0-only. It is a separate add-on that the user's browser fetches; Hune does not redistribute it |
| OpenH264, by Cisco (<https://www.openh264.org/>) | downloaded once from `ciscobinary.openh264.org` for H.264 in calls (`media.gmp-gmpopenh264.enabled`) | BSD-2-Clause, with Cisco's AVC/H.264 patent licence for Cisco's own binary. The runtime ships Cisco's notice, `OpenH264-license.txt` |
| Widevine, by Google | never, unless the user turns DRM on; the Chromium update path is off | Google's licence, accepted by the user |
| Weather on the new tab page (Open-Meteo) | only if the user turns it on | A web service, not a component |

Every network request an empty profile makes is listed in
`gecko/docs/connections.md`.

## The installer

The Windows installer is built with Inno Setup 6
(<https://jrsoftware.org/isinfo.php>) from `gecko/hune/installer/hune.iss`.
Inno Setup's licence permits distributing the setup programs it makes; the
setup program carries Inno Setup's runtime and the notice it requires.
Publisher: Flukx Studio.

## Gaps

These are known and not yet closed. Nothing here was invented to fill them.

- The Windows App SDK `Microsoft.*.dll` files: the licence text that
  travels with them has to be read from the runtime's own notices or from
  Microsoft's redistribution terms and added here.
- A generated list of every npm package bundled in the interface, with its
  copyright notice.
- Patents: the runtime decodes H.264 and AAC through the operating system
  and the codecs above. This notice grants no patent licence.
- Checked on 2026-12-04 against the file list of a Windows package
  (`gecko/hune/sizes.ts`, every top-level file and folder, the fonts and
  pictures of `noraneko/`); not a byte-for-byte audit of every file inside
  `browser/` and `chrome/`, whose notices are `about:license`'s.
