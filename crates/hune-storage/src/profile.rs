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
//! one can be reset (a new engine version) without touching the other or
//! Hune's own data.

use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process;
use std::time::{SystemTime, UNIX_EPOCH};

pub const LOCK: &str = "lock";
pub const CONFIG: &str = "config.toml";
pub const DATABASE: &str = "hune.db";
/// In an engine's folder: the engine version that wrote it.
const ENGINE_VERSION: &str = "engine-version";

/// A profile: on disk, or in memory and a temporary folder (private
/// windows, later).
#[derive(Debug)]
pub struct Profile {
    root: PathBuf,
    ephemeral: bool,
    created: bool,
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
    /// The folder held another engine version's data: it was moved to
    /// `<name>.old-<version>` and the engine starts clean (sites need a
    /// sign-in again).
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
    /// folder's permissions: the caller restricts a folder it just created
    /// ([`Profile::created`]) to the user.
    pub fn open(root: impl Into<PathBuf>) -> Result<Profile, ProfileError> {
        let root = root.into();
        let created = !root.exists();
        fs::create_dir_all(&root).map_err(|error| ProfileError::Io(root.clone(), error))?;
        let root = std::path::absolute(&root).map_err(|error| ProfileError::Io(root, error))?;
        check_dir(&root)?;
        for name in [LOCK, CONFIG, DATABASE] {
            refuse_reparse_point(&root.join(name))?;
        }
        Ok(Profile {
            root,
            ephemeral: false,
            created,
        })
    }

    /// [`Profile::open`] created the folder.
    pub fn created(&self) -> bool {
        self.created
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
            created: true,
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

    /// The data folder of engine `name` (`servo`, later `webview2`), for
    /// data written by `version`. A folder written by another version is
    /// set aside: engines do not promise to read their old formats.
    pub fn engine_dir(&self, name: &str, version: &str) -> Result<EngineDir, ProfileError> {
        let path = self.root.join(name);
        let io = |error| ProfileError::Io(path.clone(), error);
        refuse_reparse_point(&path)?;
        let stamp = path.join(ENGINE_VERSION);
        let mut reset_from = None;
        if path.exists() {
            check_dir(&path)?;
            match fs::read_to_string(&stamp) {
                Ok(found) if found.trim() == version => {
                    return Ok(EngineDir { path, reset_from });
                }
                Ok(found) => {
                    let found = found.trim().to_owned();
                    let safe: String = found
                        .chars()
                        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
                        .take(32)
                        .collect();
                    let old = self.root.join(format!("{name}.old-{safe}"));
                    if old.exists() {
                        fs::remove_dir_all(&old).map_err(io)?;
                    }
                    fs::rename(&path, &old).map_err(io)?;
                    reset_from = Some(found);
                }
                // No stamp: a folder from before the stamp, kept as is.
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(io(error)),
            }
        }
        fs::create_dir_all(&path).map_err(io)?;
        fs::write(&stamp, version).map_err(io)?;
        Ok(EngineDir { path, reset_from })
    }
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
        assert!(profile.root().is_dir() && profile.created());
        assert!(!Profile::open(dir.path().join("p")).unwrap().created());
        let servo = profile.engine_dir("servo", "0.8.0").unwrap();
        assert_eq!(servo.path, profile.path("servo"));
        assert_eq!(servo.reset_from, None);
        assert_eq!(
            fs::read_to_string(servo.path.join(ENGINE_VERSION)).unwrap(),
            "0.8.0"
        );
        // The same version again: kept.
        fs::write(servo.path.join("cookie_jar.json"), "{}").unwrap();
        let again = profile.engine_dir("servo", "0.8.0").unwrap();
        assert_eq!(again.reset_from, None);
        assert!(again.path.join("cookie_jar.json").exists());
    }

    #[test]
    fn another_engine_version_starts_clean_and_keeps_the_old_folder() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        let servo = profile.engine_dir("servo", "0.8.0").unwrap();
        fs::write(servo.path.join("cookie_jar.json"), "{}").unwrap();
        fs::write(profile.path(DATABASE), "hune's own").unwrap();
        let newer = profile.engine_dir("servo", "0.9.0").unwrap();
        assert_eq!(newer.reset_from.as_deref(), Some("0.8.0"));
        assert!(!newer.path.join("cookie_jar.json").exists());
        assert!(profile.path("servo.old-0.8.0/cookie_jar.json").exists());
        assert!(profile.path(DATABASE).exists());
        // Engines do not share a folder.
        let other = profile.engine_dir("webview2", "1").unwrap();
        assert_ne!(other.path, newer.path);
    }

    #[test]
    fn an_ephemeral_profile_is_deleted_when_dropped() {
        let profile = Profile::ephemeral().unwrap();
        let root = profile.root().to_owned();
        profile.engine_dir("servo", "0.8.0").unwrap();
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
