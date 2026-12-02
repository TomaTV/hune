//! One Hune per profile: `profile/lock`, held with an exclusive OS lock
//! (`LockFileEx` on Windows) for the life of the process. The OS drops it
//! when the process ends, crash or not, so a stale lock never blocks.
//!
//! The file also says how the last run ended: Hune writes `running` into
//! it at start and empties it on a clean exit.

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;

use crate::profile::{LOCK, Profile};

const RUNNING: &[u8] = b"running\n";

#[derive(Debug)]
pub enum LockError {
    /// Another Hune runs on this profile.
    InUse,
    Io(io::Error),
}

impl std::fmt::Display for LockError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LockError::InUse => write!(f, "another Hune is using this profile"),
            LockError::Io(error) => write!(f, "could not lock the profile: {error}"),
        }
    }
}

impl std::error::Error for LockError {}

/// The held lock. Dropping it marks a clean exit and releases it.
#[derive(Debug)]
pub struct ProfileLock {
    file: File,
    unclean: bool,
}

impl ProfileLock {
    pub fn acquire(profile: &Profile) -> Result<ProfileLock, LockError> {
        Self::acquire_path(&profile.path(LOCK))
    }

    fn acquire_path(path: &Path) -> Result<ProfileLock, LockError> {
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)
            .map_err(LockError::Io)?;
        match file.try_lock() {
            Ok(()) => {}
            Err(std::fs::TryLockError::WouldBlock) => return Err(LockError::InUse),
            Err(std::fs::TryLockError::Error(error)) => return Err(LockError::Io(error)),
        }
        let mut before = Vec::new();
        Read::by_ref(&mut file)
            .take(64)
            .read_to_end(&mut before)
            .map_err(LockError::Io)?;
        let unclean = !before.is_empty();
        if !unclean {
            file.seek(SeekFrom::Start(0)).map_err(LockError::Io)?;
            file.write_all(RUNNING).map_err(LockError::Io)?;
        }
        Ok(ProfileLock { file, unclean })
    }

    /// The last run on this profile did not exit cleanly (a crash, a kill,
    /// a power cut): worth an integrity check of the databases.
    pub fn previous_run_unclean(&self) -> bool {
        self.unclean
    }
}

impl Drop for ProfileLock {
    fn drop(&mut self) {
        let _ = self.file.set_len(0);
        let _ = self.file.unlock();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_second_lock_on_one_profile_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        let first = ProfileLock::acquire(&profile).unwrap();
        assert!(matches!(
            ProfileLock::acquire(&profile),
            Err(LockError::InUse)
        ));
        drop(first);
        ProfileLock::acquire(&profile).unwrap();
    }

    #[test]
    fn two_profiles_lock_apart() {
        let dir = tempfile::tempdir().unwrap();
        let a = Profile::open(dir.path().join("a")).unwrap();
        let b = Profile::open(dir.path().join("b")).unwrap();
        let _a = ProfileLock::acquire(&a).unwrap();
        let _b = ProfileLock::acquire(&b).unwrap();
    }

    #[test]
    fn an_exit_without_unlocking_is_seen_next_time() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        let lock = ProfileLock::acquire(&profile).unwrap();
        assert!(!lock.previous_run_unclean());
        drop(lock);
        let lock = ProfileLock::acquire(&profile).unwrap();
        assert!(!lock.previous_run_unclean());
        // A crash: the OS releases the lock, the file keeps "running".
        lock.file.unlock().unwrap();
        std::mem::forget(lock);
        let lock = ProfileLock::acquire(&profile).unwrap();
        assert!(lock.previous_run_unclean());
        drop(lock);
        assert!(
            !ProfileLock::acquire(&profile)
                .unwrap()
                .previous_run_unclean()
        );
    }
}
