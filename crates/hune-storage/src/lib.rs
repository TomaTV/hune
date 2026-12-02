//! The profile on disk. No dependency on Servo: engines get a folder of
//! their own ([`Profile::engine_dir`]) and manage what is inside.
//!
//! - [`Profile`]: where the profile lives and its fixed file names.
//! - [`ProfileLock`]: one Hune per profile.
//! - [`Config`]: `config.toml`, read at start, written atomically.
//! - [`Storage`]: the writer thread, sole owner of `hune.db`'s write
//!   connection. The UI thread only queues [`Write`]s; it never runs SQLite.

pub mod config;
pub mod db;
pub mod lock;
pub mod profile;
pub mod writer;

pub use config::{Config, ConfigError, Theme};
pub use lock::{LockError, ProfileLock};
pub use profile::{EngineDir, Profile, ProfileError};
pub use writer::{Options, Storage, StorageEvent, Write};
