//! `cargo xtask build [cargo args]` builds Hune and puts ANGLE's DLLs next to
//! `hune.exe`. `cargo xtask run [cargo args] [-- hune args]` also starts it.
//!
//! `mozangle` (Servo's `no-wgl` feature) builds `libEGL.dll` and
//! `libGLESv2.dll` into its `OUT_DIR`, and Hune cannot start without them next
//! to the executable. A build script cannot copy them reliably: Cargo does not
//! order it after mozangle's. Cargo's JSON messages give both paths once the
//! build is done.

use std::env;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

const DLLS: [&str; 2] = ["libEGL.dll", "libGLESv2.dll"];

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
        copy_dlls(&angle_dir, exe_dir)?;
    }
    Ok(exe)
}

fn copy_dlls(from: &Path, to: &Path) -> Result<(), String> {
    for dll in DLLS {
        let source = from.join(dll);
        let target = to.join(dll);
        let unchanged = matches!(
            (fs::metadata(&source), fs::metadata(&target)),
            (Ok(a), Ok(b)) if a.len() == b.len() && a.modified().ok() <= b.modified().ok()
        );
        if !unchanged {
            fs::copy(&source, &target)
                .map_err(|error| format!("copy {}: {error}", source.display()))?;
        }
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
