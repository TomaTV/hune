//! Where a profile lives, and the fixed names inside it.
//!
//! ```text
//! %LOCALAPPDATA%\Hune\Profiles\default\
//!   lock          held while Hune runs; "running" inside until a clean exit
//!   config.toml   user settings
//!   hune.db       Hune's own data (SQLite, WAL)
//!   servo\        Servo's data: cookies, HSTS, localStorage, IndexedDB
//!   webview2\     later: the second engine's data, apart from Servo's
//! ```
//!
//! Each engine gets its own folder: neither reads the other's files, and
//! one can be reset (a new data format) without touching the other or
//! Hune's own data.

use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const LOCK: &str = "lock";
pub const CONFIG: &str = "config.toml";
pub const DATABASE: &str = "hune.db";
/// In an engine's folder: the data format it holds.
const DATA_FORMAT: &str = "data-format";

/// A profile: on disk, or in memory and a temporary folder (private
/// windows, later).
#[derive(Debug)]
pub struct Profile {
    root: PathBuf,
    ephemeral: bool,
}

#[derive(Debug)]
pub enum ProfileError {
    /// `%LOCALAPPDATA%` is not set.
    NoLocalAppData,
    /// The folder, or a fixed name inside it, is a link or junction:
    /// refused, so a profile never writes through one to another place.
    ReparsePoint(PathBuf),
    NotADirectory(PathBuf),
    Io(PathBuf, io::Error),
}

impl fmt::Display for ProfileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ProfileError::NoLocalAppData => write!(f, "%LOCALAPPDATA% is not set"),
            ProfileError::ReparsePoint(path) => {
                write!(f, "{} is a link or junction: refused", path.display())
            }
            ProfileError::NotADirectory(path) => write!(f, "{} is not a folder", path.display()),
            ProfileError::Io(path, error) => write!(f, "{}: {error}", path.display()),
        }
    }
}

impl std::error::Error for ProfileError {}

/// What [`Profile::engine_dir`] found.
#[derive(Debug, PartialEq, Eq)]
pub struct EngineDir {
    pub path: PathBuf,
    /// The folder held data in another format (this one): it was moved to
    /// `<name>.old-<format>-<unix seconds>` and the engine starts clean
    /// (sites need a sign-in again).
    pub reset_from: Option<String>,
}

impl Profile {
    /// `%LOCALAPPDATA%\Hune\Profiles\default`.
    pub fn default_dir() -> Result<PathBuf, ProfileError> {
        let local = std::env::var_os("LOCALAPPDATA")
            .filter(|dir| !dir.is_empty())
            .ok_or(ProfileError::NoLocalAppData)?;
        Ok(PathBuf::from(local)
            .join("Hune")
            .join("Profiles")
            .join("default"))
    }

    /// The profile in `root`, created if missing. Files inside inherit the
    /// folder's permissions: the caller restricts the folder to the user.
    pub fn open(root: impl Into<PathBuf>) -> Result<Profile, ProfileError> {
        let root = root.into();
        fs::create_dir_all(&root).map_err(|error| ProfileError::Io(root.clone(), error))?;
        let root = std::path::absolute(&root).map_err(|error| ProfileError::Io(root, error))?;
        check_dir(&root)?;
        for name in [LOCK, CONFIG, DATABASE] {
            refuse_reparse_point(&root.join(name))?;
        }
        Ok(Profile {
            root,
            ephemeral: false,
        })
    }

    /// A profile that leaves nothing behind: Hune's database in memory and
    /// a temporary folder for the engines, deleted when dropped.
    pub fn ephemeral() -> Result<Profile, ProfileError> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        let root = std::env::temp_dir().join(format!("hune-ephemeral-{}-{nanos}", process::id()));
        fs::create_dir(&root).map_err(|error| ProfileError::Io(root.clone(), error))?;
        Ok(Profile {
            root,
            ephemeral: true,
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn is_ephemeral(&self) -> bool {
        self.ephemeral
    }

    pub fn path(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }

    /// The data folder of engine `name` (`servo`, later `webview2`) for
    /// data in `format`, a number Hune bumps by hand when an engine
    /// upgrade can no longer read its folder (not the engine's version: an
    /// upgrade that reads its data must not sign the user out). A folder in
    /// another format is set aside as `<name>.old-<format>-<unix seconds>`,
    /// never over an earlier one; [`purge_set_aside`] deletes them.
    pub fn engine_dir(&self, name: &str, format: u32) -> Result<EngineDir, ProfileError> {
        let path = self.root.join(name);
        let io = |error| ProfileError::Io(path.clone(), error);
        refuse_reparse_point(&path)?;
        let stamp = path.join(DATA_FORMAT);
        let mut reset_from = None;
        if path.exists() {
            check_dir(&path)?;
            match fs::read_to_string(&stamp) {
                Ok(found) if found.trim() == format.to_string() => {
                    return Ok(EngineDir { path, reset_from });
                }
                Ok(found) => {
                    let found: String = found
                        .trim()
                        .chars()
                        .filter(char::is_ascii_alphanumeric)
                        .take(16)
                        .collect();
                    let seconds = unix_seconds();
                    let old = (0..)
                        .map(|n| match n {
                            0 => self.root.join(format!("{name}.old-{found}-{seconds}")),
                            n => self.root.join(format!("{name}.old-{found}-{seconds}-{n}")),
                        })
                        .find(|old| !old.exists())
                        .expect("a free name");
                    fs::rename(&path, &old).map_err(io)?;
                    reset_from = Some(found);
                }
                // No stamp: a folder from before the stamp, kept as is.
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(io(error)),
            }
        }
        fs::create_dir_all(&path).map_err(io)?;
        crate::config::write_atomically(&stamp, format.to_string().as_bytes()).map_err(io)?;
        Ok(EngineDir { path, reset_from })
    }
}

/// Deletes the folders [`Profile::engine_dir`] set aside for engine `name`
/// in the profile at `root`: those set aside more than `older_than` ago, or
/// all of them with `None` ("clear browsing data"). Returns how many went.
/// A free function, so a thread can run it with the root alone.
pub fn purge_set_aside(root: &Path, name: &str, older_than: Option<Duration>) -> usize {
    let Ok(entries) = fs::read_dir(root) else {
        return 0;
    };
    let prefix = format!("{name}.old-");
    let now = unix_seconds();
    let mut purged = 0;
    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(rest) = file_name.to_str().and_then(|n| n.strip_prefix(&prefix)) else {
            continue;
        };
        // `<format>-<seconds>[-<n>]`.
        let seconds = rest.split('-').nth(1).and_then(|s| s.parse::<u64>().ok());
        let old_enough = match (older_than, seconds) {
            (None, _) => true,
            (Some(age), Some(seconds)) => now.saturating_sub(seconds) > age.as_secs(),
            (Some(_), None) => false,
        };
        let path = entry.path();
        if old_enough && refuse_reparse_point(&path).is_ok() && fs::remove_dir_all(&path).is_ok() {
            purged += 1;
        }
    }
    purged
}

fn unix_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

impl Drop for Profile {
    fn drop(&mut self) {
        if self.ephemeral {
            let _ = fs::remove_dir_all(&self.root);
        }
    }
}

fn check_dir(path: &Path) -> Result<(), ProfileError> {
    refuse_reparse_point(path)?;
    let metadata = fs::metadata(path).map_err(|error| ProfileError::Io(path.into(), error))?;
    if !metadata.is_dir() {
        return Err(ProfileError::NotADirectory(path.into()));
    }
    Ok(())
}

/// Refuses `path` if it is a symbolic link, a junction or another reparse
/// point. A missing path is fine.
fn refuse_reparse_point(path: &Path) -> Result<(), ProfileError> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if is_reparse_point(&metadata) => Err(ProfileError::ReparsePoint(path.into())),
        Ok(_) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(ProfileError::Io(path.into(), error)),
    }
}

#[cfg(windows)]
fn is_reparse_point(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_reparse_point(metadata: &fs::Metadata) -> bool {
    metadata.file_type().is_symlink()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_profile_is_created_with_its_engine_folder() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path().join("p")).unwrap();
        assert!(profile.root().is_dir());
        let servo = profile.engine_dir("servo", 1).unwrap();
        assert_eq!(servo.path, profile.path("servo"));
        assert_eq!(servo.reset_from, None);
        assert_eq!(
            fs::read_to_string(servo.path.join(DATA_FORMAT)).unwrap(),
            "1"
        );
        // The same format again: kept.
        fs::write(servo.path.join("cookie_jar.json"), "{}").unwrap();
        let again = profile.engine_dir("servo", 1).unwrap();
        assert_eq!(again.reset_from, None);
        assert!(again.path.join("cookie_jar.json").exists());
    }

    fn set_aside(profile: &Profile) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(profile.root())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| name.starts_with("servo.old-"))
            .collect();
        names.sort();
        names
    }

    #[test]
    fn another_data_format_starts_clean_and_never_overwrites_a_set_aside_folder() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        let servo = profile.engine_dir("servo", 1).unwrap();
        fs::write(servo.path.join("cookie_jar.json"), "one").unwrap();
        fs::write(profile.path(DATABASE), "hune's own").unwrap();
        let two = profile.engine_dir("servo", 2).unwrap();
        assert_eq!(two.reset_from.as_deref(), Some("1"));
        assert!(!two.path.join("cookie_jar.json").exists());
        assert!(profile.path(DATABASE).exists());
        // A round trip 2 → 1 → 2 within the same second keeps both.
        fs::write(two.path.join("cookie_jar.json"), "two").unwrap();
        profile.engine_dir("servo", 1).unwrap();
        profile.engine_dir("servo", 2).unwrap();
        let aside = set_aside(&profile);
        assert_eq!(aside.len(), 3, "{aside:?}");
        let jars: Vec<String> = aside
            .iter()
            .filter_map(|name| fs::read_to_string(profile.path(name).join("cookie_jar.json")).ok())
            .collect();
        assert!(jars.contains(&"one".to_owned()) && jars.contains(&"two".to_owned()));
        // Engines do not share a folder.
        let other = profile.engine_dir("webview2", 1).unwrap();
        assert_ne!(other.path, two.path);
    }

    #[test]
    fn set_aside_folders_go_after_30_days_or_on_a_clear() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        let month = Duration::from_secs(30 * 24 * 3600);
        let now = unix_seconds();
        for name in [
            format!("servo.old-1-{}", now - 31 * 24 * 3600),
            format!("servo.old-1-{}", now - 3600),
            "servo.old-0.8.0".to_owned(),
        ] {
            fs::create_dir(profile.path(&name)).unwrap();
        }
        fs::create_dir(profile.path("servo")).unwrap();
        assert_eq!(purge_set_aside(profile.root(), "servo", Some(month)), 1);
        assert_eq!(set_aside(&profile).len(), 2);
        assert_eq!(purge_set_aside(profile.root(), "servo", None), 2);
        assert!(set_aside(&profile).is_empty());
        assert!(profile.path("servo").is_dir());
    }

    #[test]
    fn an_ephemeral_profile_is_deleted_when_dropped() {
        let profile = Profile::ephemeral().unwrap();
        let root = profile.root().to_owned();
        profile.engine_dir("servo", 1).unwrap();
        assert!(profile.is_ephemeral() && root.is_dir());
        drop(profile);
        assert!(!root.exists());
    }

    #[test]
    fn a_file_is_not_a_profile() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("file");
        fs::write(&file, "").unwrap();
        assert!(Profile::open(&file).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn a_junction_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("target");
        let link = dir.path().join("link");
        fs::create_dir(&target).unwrap();
        // `mklink /J` needs no privilege, unlike a symbolic link.
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&target)
            .output()
            .unwrap();
        assert!(made.status.success());
        assert!(matches!(
            Profile::open(&link),
            Err(ProfileError::ReparsePoint(_))
        ));
    }
}
