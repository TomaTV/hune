//! `cargo xtask build [cargo args]` builds Hune and puts ANGLE's DLLs next to
//! `hune.exe`. `cargo xtask run [cargo args] [-- hune args]` also starts it.
//!
//! `mozangle` (Servo's `no-wgl` feature) builds `libEGL.dll` and
//! `libGLESv2.dll` into its `OUT_DIR`, and Hune cannot start without them next
//! to the executable. A build script cannot copy them reliably: Cargo does not
//! order it after mozangle's. Cargo's JSON messages give both paths once the
//! build is done.
//!
//! On Windows Servo loads its GStreamer plugins from the executable's
//! directory, so the build also copies them there with the GStreamer DLLs
//! they need, read from their import tables, from the installation that
//! `GSTREAMER_1_0_ROOT_MSVC_X86_64` names.

use std::collections::HashSet;
use std::env;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

use object::read::Object;
use object::read::pe::PeFile64;

const DLLS: [&str; 2] = ["libEGL.dll", "libGLESv2.dll"];

/// Servo 0.8.0's plugin list for Windows (`gstreamer_plugin_lists/` in the
/// `servo` crate). Check it again on every Servo upgrade.
const GSTREAMER_PLUGINS: [&str; 36] = [
    "gstcoreelements",
    "gstnice",
    "gstapp",
    "gstaudioconvert",
    "gstaudioresample",
    "gstgio",
    "gstogg",
    "gstopengl",
    "gstopus",
    "gstplayback",
    "gsttheora",
    "gsttypefindfunctions",
    "gstvideoconvertscale",
    "gstvolume",
    "gstvorbis",
    "gstaudiofx",
    "gstaudioparsers",
    "gstautodetect",
    "gstdeinterlace",
    "gstid3demux",
    "gstinterleave",
    "gstisomp4",
    "gstmatroska",
    "gstrtp",
    "gstrtpmanager",
    "gstvideofilter",
    "gstvpx",
    "gstwavparse",
    "gstaudiobuffersplit",
    "gstdtls",
    "gstid3tag",
    "gstproxy",
    "gstvideoparsersbad",
    "gstwebrtc",
    "gstlibav",
    "gstwasapi",
];

fn main() -> ExitCode {
    let mut args = env::args().skip(1);
    let task = args.next();
    let rest: Vec<String> = args.collect();
    let (cargo_args, app_args) = match rest.iter().position(|arg| arg == "--") {
        Some(index) => (&rest[..index], &rest[index + 1..]),
        None => (&rest[..], &[][..]),
    };
    let result = match task.as_deref() {
        Some("build") => build(cargo_args).map(|_| ()),
        Some("run") => build(cargo_args).and_then(|exe| run(&exe, app_args)),
        _ => Err("usage: cargo xtask <build|run> [cargo args] [-- hune args]".into()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("xtask: {error}");
            ExitCode::FAILURE
        }
    }
}

/// Builds the `hune` binary and copies the ANGLE DLLs next to it.
fn build(cargo_args: &[String]) -> Result<PathBuf, String> {
    let cargo = env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    let mut child = Command::new(cargo)
        .args([
            "build",
            "--package",
            "hune",
            "--message-format=json-render-diagnostics",
        ])
        .args(cargo_args)
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|error| format!("could not start cargo: {error}"))?;

    let mut angle_dir = None;
    let mut exe = None;
    let stdout = child.stdout.take().expect("stdout is piped");
    for line in BufReader::new(stdout).lines() {
        let line = line.map_err(|error| error.to_string())?;
        let Ok(message) = serde_json::from_str::<serde_json::Value>(&line) else {
            continue;
        };
        let package = message["package_id"].as_str().unwrap_or_default();
        match message["reason"].as_str() {
            Some("build-script-executed") if package.contains("#mozangle@") => {
                angle_dir = message["out_dir"].as_str().map(PathBuf::from);
            }
            Some("compiler-artifact") if message["target"]["name"] == "hune" => {
                if let Some(path) = message["executable"].as_str() {
                    exe = Some(PathBuf::from(path));
                }
            }
            Some("compiler-message") => {
                if let Some(rendered) = message["message"]["rendered"].as_str() {
                    eprint!("{rendered}");
                }
            }
            _ => {}
        }
    }
    let status = child.wait().map_err(|error| error.to_string())?;
    if !status.success() {
        return Err(format!("cargo build failed ({status})"));
    }

    let exe = exe.ok_or("cargo built no hune executable")?;
    if cfg!(windows) {
        let angle_dir = angle_dir.ok_or("cargo reported no mozangle build output")?;
        let exe_dir = exe.parent().ok_or("executable has no parent directory")?;
        for dll in DLLS {
            copy(&angle_dir.join(dll), &exe_dir.join(dll))?;
        }
        copy_gstreamer(&exe, exe_dir)?;
    }
    Ok(exe)
}

/// Copies Servo's GStreamer plugins and every GStreamer DLL that they or
/// `hune.exe` import, directly or not, next to the executable.
fn copy_gstreamer(exe: &Path, exe_dir: &Path) -> Result<(), String> {
    let root = env::var_os("GSTREAMER_1_0_ROOT_MSVC_X86_64")
        .map(PathBuf::from)
        .ok_or("GSTREAMER_1_0_ROOT_MSVC_X86_64 is not set")?;
    let bin = root.join("bin");
    let plugins = root.join("lib").join("gstreamer-1.0");

    let mut queue = vec![exe.to_path_buf()];
    for plugin in GSTREAMER_PLUGINS {
        let name = format!("{plugin}.dll");
        copy(&plugins.join(&name), &exe_dir.join(&name))?;
        queue.push(plugins.join(&name));
    }
    let mut copied = HashSet::new();
    while let Some(path) = queue.pop() {
        for library in imports(&path)? {
            let source = bin.join(&library);
            if source.is_file() && copied.insert(library.to_ascii_lowercase()) {
                copy(&source, &exe_dir.join(&library))?;
                queue.push(source);
            }
        }
    }
    Ok(())
}

/// The names of the DLLs a 64-bit PE file imports.
fn imports(path: &Path) -> Result<Vec<String>, String> {
    let data = fs::read(path).map_err(|error| format!("read {}: {error}", path.display()))?;
    let file = PeFile64::parse(&*data).map_err(|error| format!("{}: {error}", path.display()))?;
    let mut libraries = Vec::new();
    for import in file
        .imports()
        .map_err(|error| format!("{}: {error}", path.display()))?
    {
        let import = import.map_err(|error| format!("{}: {error}", path.display()))?;
        libraries.push(String::from_utf8_lossy(import.library()).into_owned());
    }
    libraries.dedup();
    Ok(libraries)
}

/// Copies `source` to `target` unless `target` is already a copy of it.
fn copy(source: &Path, target: &Path) -> Result<(), String> {
    let unchanged = matches!(
        (fs::metadata(source), fs::metadata(target)),
        (Ok(a), Ok(b)) if a.len() == b.len() && a.modified().ok() <= b.modified().ok()
    );
    if !unchanged {
        fs::copy(source, target).map_err(|error| format!("copy {}: {error}", source.display()))?;
    }
    Ok(())
}

fn run(exe: &Path, app_args: &[String]) -> Result<(), String> {
    let status = Command::new(exe)
        .args(app_args)
        .status()
        .map_err(|error| format!("could not start {}: {error}", exe.display()))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("hune exited with {status}"))
    }
}
