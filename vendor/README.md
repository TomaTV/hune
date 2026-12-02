# Vendored crates

Copies of crates.io crates with a fix Hune needs before the next Servo
release. Each one is patched in through `[patch.crates-io]` in the workspace
`Cargo.toml`, and each one goes away with the release that ships its fix.

## `servo-net` 0.8.0

- **Source:** `servo-net` 0.8.0 from crates.io, unchanged except for the
  lines below (upstream commit `4e136d8e`, `components/net`, per
  `.cargo_vcs_info.json`). Licence: MPL-2.0, like Hune; every file keeps its
  MPL-2.0 header. The crate's `Cargo.lock` and its test key
  (`tests/privatekey_for_testing.key`, used only by the `test-util` feature,
  which Hune does not enable) were left out. Its `Cargo.toml` also allows
  `dead_code` and `unused_variables`: without Servo's devtools feature, four
  items are unused, and the warnings showed in every Hune build.
- **Change:** the HTTP client accepts response headers up to 64 KiB over
  HTTP/2 (`http2_max_header_list_size` in `connector.rs`), instead of hyper's
  16 KiB default. YouTube sends about 26 KB of headers; with the default, h2
  refuses the stream and pages show "client error (SendRequest)". This is
  exactly upstream [servo/servo#49981](https://github.com/servo/servo/pull/49981),
  merged on 2026-11-17, after 0.8.0 was cut. See
  `docs/research/15-site-compatibility.md`, §1.
- **Drop it** when Hune moves to Servo 0.9.0 (or any release that contains
  #49981): delete `vendor/servo-net/`, remove the `[patch.crates-io]` entry,
  and check that YouTube still loads.
