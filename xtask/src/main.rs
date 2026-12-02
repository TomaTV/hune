//! `cargo xtask build [cargo args]` builds Hune and puts ANGLE's DLLs next to
//! `hune.exe`. `cargo xtask run [cargo args] [-- hune args]` also starts it.
//! `cargo xtask security [cargo args]` builds it and runs the attack page
//! against `hune://`; `cargo xtask serve` serves the local test pages
//! (`security.rs`). `cargo xtask profile [cargo args]` checks what survives
//! a restart (`profile.rs`).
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
//!
//! Next to them go `THIRD-PARTY-NOTICES.md` and, in `licenses/`, the licence
//! files of every library copied. Files are copied only when their content
//! changed; their list, `xtask-copied.txt`, lets the next build delete those
//! it no longer ships.

use std::collections::{BTreeSet, HashSet};
use std::env;
use std::fs;
use std::io::{BufRead, BufReader, ErrorKind};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

mod profile;
mod security;

use object::LittleEndian as LE;
use object::read::Object;
use object::read::pe::PeFile64;

const DLLS: [&str; 2] = ["libEGL.dll", "libGLESv2.dll"];
const MANIFEST: &str = "xtask-copied.txt";
const NOTICES: &str = "THIRD-PARTY-NOTICES.md";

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

/// GStreamer DLL name prefixes (lower case) and the folders of
/// `share/licenses/` in the GStreamer installation that hold their licences.
/// A DLL missing from this table fails the build: add it here and to
/// `THIRD-PARTY-NOTICES.md`.
const LICENSES: &[(&str, &[&str])] = &[
    // gstvpx links libvpx statically; gstsctp-1.0 holds usrsctp, whose
    // licence is in gst-plugins-bad-1.0.
    (
        "gst",
        &[
            "gstreamer-1.0",
            "gst-plugins-base-1.0",
            "gst-plugins-bad-1.0",
            "libvpx",
        ],
    ),
    ("glib-", &["glib"]),
    ("gio-", &["glib"]),
    ("gmodule-", &["glib"]),
    ("gobject-", &["glib"]),
    ("av", &["ffmpeg"]),
    ("sw", &["ffmpeg"]),
    ("bz2", &["bzip2"]),
    ("ffi-", &["libffi"]),
    ("graphene-", &["graphene"]),
    ("intl-", &["proxy-libintl"]),
    ("jpeg", &["libjpeg-turbo"]),
    ("libcrypto-", &["openssl"]),
    ("libssl-", &["openssl"]),
    ("nice-", &["libnice"]),
    ("ogg-", &["libogg"]),
    ("opus-", &["opus"]),
    ("orc-", &["orc"]),
    ("pcre2-", &["pcre2"]),
    ("png", &["libpng"]),
    ("theora", &["libtheora"]),
    ("vorbis", &["libvorbis"]),
    ("z-", &["zlib"]),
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
        Some("security") => build(cargo_args).and_then(|exe| security::run(&exe)),
        Some("profile") => build(cargo_args).and_then(|exe| profile::run(&exe)),
        Some("serve") => security::serve(),
        _ => Err(
            "usage: cargo xtask <build|run|security|profile|serve> [cargo args] [-- hune args]"
                .into(),
        ),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("xtask: {error}");
            ExitCode::FAILURE
        }
    }
}

/// Builds the `hune` binary and copies the files it needs next to it.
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
    let mut angle_source = None;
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
            Some("compiler-artifact") if package.contains("#mozangle@") => {
                angle_source = message["manifest_path"]
                    .as_str()
                    .and_then(|path| Path::new(path).parent())
                    .map(Path::to_path_buf);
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
        let angle_source = angle_source.ok_or("cargo reported no mozangle package")?;
        let exe_dir = exe.parent().ok_or("executable has no parent directory")?;
        let mut bundle = Bundle::new(exe_dir);
        for dll in DLLS {
            bundle.copy(&angle_dir.join(dll), dll)?;
        }
        bundle.copy(
            &angle_source.join("gfx/angle/checkout/LICENSE"),
            "licenses/angle/LICENSE",
        )?;
        let workspace = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .ok_or("xtask has no parent directory")?;
        bundle.copy(
            &workspace.join("crates/hune-chrome/ui/fonts/OFL.txt"),
            "licenses/red-hat-display/OFL.txt",
        )?;
        copy_gstreamer(&exe, &mut bundle)?;
        bundle.copy(&workspace.join(NOTICES), NOTICES)?;
        bundle.finish()?;
    }
    Ok(exe)
}

/// Copies Servo's GStreamer plugins and every GStreamer DLL that they or
/// `hune.exe` import, directly or not, next to the executable, with their
/// licences.
fn copy_gstreamer(exe: &Path, bundle: &mut Bundle) -> Result<(), String> {
    let root = env::var_os("GSTREAMER_1_0_ROOT_MSVC_X86_64")
        .map(PathBuf::from)
        .ok_or("GSTREAMER_1_0_ROOT_MSVC_X86_64 is not set")?;
    let bin = root.join("bin");
    let plugins = root.join("lib").join("gstreamer-1.0");
    let licenses = root.join("share").join("licenses");

    let mut queue = vec![exe.to_path_buf()];
    let mut shipped = Vec::new();
    for plugin in GSTREAMER_PLUGINS {
        let name = format!("{plugin}.dll");
        bundle.copy(&plugins.join(&name), &name)?;
        queue.push(plugins.join(&name));
        shipped.push(name);
    }
    let mut copied = HashSet::new();
    while let Some(path) = queue.pop() {
        for library in imports(&path)? {
            let source = bin.join(&library);
            if source.is_file() && copied.insert(library.to_ascii_lowercase()) {
                bundle.copy(&source, &library)?;
                queue.push(source);
                shipped.push(library);
            }
        }
    }

    let mut folders = BTreeSet::new();
    for dll in &shipped {
        let name = dll.to_ascii_lowercase();
        let (_, entries) = LICENSES
            .iter()
            .find(|(prefix, _)| name.starts_with(prefix))
            .ok_or_else(|| {
                format!("no licence known for {dll}: add it to LICENSES in xtask and to {NOTICES}")
            })?;
        folders.extend(entries.iter().copied());
    }
    for folder in folders {
        let dir = licenses.join(folder);
        let entries =
            fs::read_dir(&dir).map_err(|error| format!("read {}: {error}", dir.display()))?;
        for entry in entries {
            let entry = entry.map_err(|error| error.to_string())?;
            let name = entry.file_name().to_string_lossy().into_owned();
            bundle.copy(&entry.path(), &format!("licenses/{folder}/{name}"))?;
        }
    }
    Ok(())
}

/// The names of the DLLs a 64-bit PE file imports, delay-loaded ones included.
fn imports(path: &Path) -> Result<Vec<String>, String> {
    let error = |error: object::Error| format!("{}: {error}", path.display());
    let data = fs::read(path).map_err(|error| format!("read {}: {error}", path.display()))?;
    let file = PeFile64::parse(&*data).map_err(error)?;
    let mut libraries = Vec::new();
    for import in file.imports().map_err(error)? {
        libraries.push(String::from_utf8_lossy(import.map_err(error)?.library()).into_owned());
    }
    if let Some(table) = file.delay_load_import_table().map_err(error)? {
        for descriptor in table.descriptors().map_err(error)? {
            let name = table
                .name(descriptor.map_err(error)?.dll_name_rva.get(LE))
                .map_err(error)?;
            libraries.push(String::from_utf8_lossy(name).into_owned());
        }
    }
    libraries.sort();
    libraries.dedup();
    Ok(libraries)
}

/// The files this build copies next to `hune.exe`.
struct Bundle<'a> {
    dir: &'a Path,
    files: BTreeSet<String>,
}

impl<'a> Bundle<'a> {
    fn new(dir: &'a Path) -> Self {
        Self {
            dir,
            files: BTreeSet::new(),
        }
    }

    /// Copies `source` to `name`, relative to the output directory, unless
    /// the target already has the same content.
    fn copy(&mut self, source: &Path, name: &str) -> Result<(), String> {
        let read = |path: &Path| {
            fs::read(path).map_err(|error| format!("read {}: {error}", path.display()))
        };
        let target = self.dir.join(name);
        let content = read(source)?;
        let unchanged = fs::metadata(&target)
            .is_ok_and(|metadata| metadata.len() == content.len() as u64)
            && read(&target)? == content;
        if !unchanged {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)
                    .map_err(|error| format!("create {}: {error}", parent.display()))?;
            }
            fs::write(&target, &content)
                .map_err(|error| format!("copy {}: {error}", source.display()))?;
        }
        self.files.insert(name.to_owned());
        Ok(())
    }

    /// Deletes the files the previous build copied and this one did not,
    /// then records this build's list.
    fn finish(self) -> Result<(), String> {
        let manifest = self.dir.join(MANIFEST);
        let previous = fs::read_to_string(&manifest).unwrap_or_default();
        for name in previous.lines().filter(|name| !self.files.contains(*name)) {
            // Only names this tool wrote: relative, without `..`.
            if name
                .split(['/', '\\'])
                .any(|part| part.is_empty() || part == "..")
            {
                continue;
            }
            match fs::remove_file(self.dir.join(name)) {
                Ok(()) => eprintln!("xtask: removed {name}, no longer shipped"),
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(format!("remove {name}: {error}")),
            }
        }
        let list: String = self.files.iter().map(|name| format!("{name}\n")).collect();
        fs::write(&manifest, list).map_err(|error| format!("write {}: {error}", manifest.display()))
    }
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
