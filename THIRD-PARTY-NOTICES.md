# Third-party notices

Hune is licensed under the Mozilla Public License 2.0. It ships with the
third-party libraries below. Each keeps its own licence; the full licence
texts and copyright notices are in the `licenses/` folder next to
`hune.exe`, copied from the exact builds that ship (`cargo xtask build`).

## Libraries shipped as DLLs next to `hune.exe`

Media libraries come from the official GStreamer 1.28 MSVC x86_64 binaries
(<https://gstreamer.freedesktop.org/download/>), built by GStreamer's
`cerbero` tool. They are loaded dynamically and are not modified by Hune.

| Component | Files | Licence | `licenses/` folder |
|---|---|---|---|
| ANGLE (via `mozangle`) | `libEGL.dll`, `libGLESv2.dll` | BSD-3-Clause | `angle` |
| GStreamer core, gst-plugins-base, -good, -bad, gst-libav | `gstreamer-1.0-0.dll`, `gst*-1.0-0.dll`, the `gst*.dll` plugins | LGPL-2.0-or-later / LGPL-2.1-or-later | `gstreamer-1.0`, `gst-plugins-base-1.0`, `gst-plugins-bad-1.0` |
| usrsctp (inside `gstsctp-1.0-0.dll`) | | BSD-3-Clause | `gst-plugins-bad-1.0` |
| libvpx (inside `gstvpx.dll`) | | BSD-3-Clause, with Google's patent grant | `libvpx` |
| GLib, GIO, GObject, GModule | `glib-2.0-0.dll`, `gio-2.0-0.dll`, `gobject-2.0-0.dll`, `gmodule-2.0-0.dll` | LGPL-2.1-or-later | `glib` |
| proxy-libintl | `intl-8.dll` | LGPL-2.0-or-later | `proxy-libintl` |
| libnice | `nice-10.dll` | LGPL-2.1-or-later or MPL-1.1 | `libnice` |
| FFmpeg 7.1 (LGPL build, see below) | `avcodec-61.dll`, `avformat-61.dll`, `avfilter-10.dll`, `avutil-59.dll`, `swresample-5.dll`, `swscale-8.dll` | LGPL-2.1-or-later | `ffmpeg` |
| OpenSSL 3 | `libcrypto-3-x64.dll`, `libssl-3-x64.dll` | Apache-2.0 | `openssl` |
| Opus | `opus-0.dll` | BSD-3-Clause | `opus` |
| Ogg, Vorbis, Theora | `ogg-0.dll`, `vorbis-0.dll`, `vorbisenc-2.dll`, `theoradec-1.dll`, `theoraenc-1.dll` | BSD-3-Clause | `libogg`, `libvorbis`, `libtheora` |
| ORC | `orc-0.4-0.dll` | BSD-2-Clause | `orc` |
| PCRE2 | `pcre2-8-0.dll` | BSD-3-Clause with the PCRE2 exception | `pcre2` |
| libffi | `ffi-7.dll` | MIT | `libffi` |
| Graphene | `graphene-1.0-0.dll` | MIT | `graphene` |
| libjpeg-turbo | `jpeg8.dll` | IJG, BSD-3-Clause, Zlib | `libjpeg-turbo` |
| libpng | `png16.dll` | libpng licence | `libpng` |
| zlib | `z-1.dll` | Zlib | `zlib` |
| bzip2 | `bz2.dll` | bzip2 licence (BSD-like) | `bzip2` |

`cargo xtask build` fails if it copies a DLL that this table and its own
licence table do not cover.

### FFmpeg

The FFmpeg libraries are an LGPL build: their configuration string, read
from `avcodec-61.dll`, has `-Dnonfree=disabled` and `-Dversion3=disabled`,
does not enable GPL code, and `avcodec_license()` reports "LGPL version 2.1
or later". No GPL plugin (x264, x265, gst-plugins-ugly) is shipped.

### LGPL libraries

The LGPL libraries above are separate DLLs, loaded at run time, and are not
modified. You may replace any of them with your own build of a compatible
version: put it next to `hune.exe` in place of the shipped file.

Source code:

- GStreamer and its plugins: <https://gstreamer.freedesktop.org/src/>
- The build recipes and exact source versions (cerbero, branch 1.28):
  <https://gitlab.freedesktop.org/gstreamer/cerbero>
- GLib: <https://download.gnome.org/sources/glib/>
- libnice: <https://libnice.freedesktop.org/>
- FFmpeg 7.1: <https://ffmpeg.org/releases/>
- proxy-libintl: <https://github.com/frida/proxy-libintl>

For at least three years after each release of Hune, the Hune project will
also provide the complete corresponding source code of these LGPL libraries,
as used in that release, on request: open an issue at
<https://github.com/TomaTV/hune/issues>.

### Patents

The FFmpeg build decodes formats covered by patents in some countries,
H.264 and AAC among them. This notice grants no patent licence.

## Fonts embedded in `hune.exe`

| Font | Licence | `licenses/` folder |
|---|---|---|
| Red Hat Display (variable, from <https://github.com/google/fonts/tree/main/ofl/redhatdisplay>) | SIL Open Font License 1.1 | `red-hat-display` |

## Rust crates linked into `hune.exe`

`hune.exe` statically links Servo (MPL-2.0) and its Rust dependencies, under
MPL-2.0 and permissive licences (MIT, Apache-2.0, BSD, ISC, Zlib,
Unicode-3.0, and others). `cargo deny check licenses` (`deny.toml`) keeps
that list to licences compatible with distributing Hune under MPL-2.0. The
full list of these crates with their copyright notices is still to be
generated (for example with `cargo about`) before the first public build.

One of them is modified: Servo's `servo-net` 0.8.0 (MPL-2.0) is built from
the copy in `vendor/servo-net/`, which adds one upstream fix (a larger
HTTP/2 header limit, servo/servo#49981) and Hune's own change to how the
cookie jar is saved. Its source, with the changes, is in Hune's repository;
`vendor/README.md` describes them.

SQLite (public domain), bundled by `libsqlite3-sys` 0.36 through
`rusqlite` 0.38 (MIT), is compiled into `hune.exe`: Servo uses it for web
storage, and Hune's own `hune-storage` for the profile database, at the
same version (Cargo allows one copy).
