//! Copies ANGLE's `libEGL.dll` and `libGLESv2.dll` (built by `mozangle` for
//! Servo's `no-wgl` feature) next to the `hune` executable, as servoshell's
//! build tooling does. `mozangle` exports no build metadata, so its output
//! directory is found among the sibling build directories.

use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const DLLS: [&str; 2] = ["libEGL.dll", "libGLESv2.dll"];

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("cargo sets OUT_DIR"));
    // OUT_DIR is <target>/<profile>/build/hune-<hash>/out.
    let build_dir = out_dir.ancestors().nth(2).expect("OUT_DIR layout");
    let profile_dir = out_dir.ancestors().nth(3).expect("OUT_DIR layout");

    match newest_angle_dir(build_dir) {
        Some(angle_dir) => {
            for dll in DLLS {
                let source = angle_dir.join(dll);
                println!("cargo:rerun-if-changed={}", source.display());
                fs::copy(&source, profile_dir.join(dll))
                    .unwrap_or_else(|error| panic!("copy {}: {error}", source.display()));
            }
        }
        None => {
            // Cargo does not order this script after mozangle's. A missing path
            // makes Cargo rerun this script on the next build.
            println!("cargo:warning=ANGLE DLLs not built yet: run `cargo build` again");
            println!(
                "cargo:rerun-if-changed={}",
                build_dir.join("mozangle-not-built").display()
            );
        }
    }
}

fn newest_angle_dir(build_dir: &Path) -> Option<PathBuf> {
    fs::read_dir(build_dir)
        .ok()?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_name().to_string_lossy().starts_with("mozangle-"))
        .map(|entry| entry.path().join("out"))
        .filter(|out| DLLS.iter().all(|dll| out.join(dll).is_file()))
        .max_by_key(|out| {
            fs::metadata(out.join(DLLS[0]))
                .and_then(|meta| meta.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH)
        })
}
