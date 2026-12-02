//! The writer thread: the only owner of the database's write connection
//! and the only writer of `config.toml`. The UI thread sends it commands
//! through a bounded queue and never waits on SQLite or the disk.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, SyncSender, TrySendError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use rusqlite::Connection;

use crate::config::{self, Config};
use crate::db::{self, DbError, Opened};
use crate::profile::{CONFIG, DATABASE, Profile};

/// Commands waiting at most: past this, new ones are dropped and counted
/// rather than blocking the UI.
pub const QUEUE: usize = 256;
/// A batch commits after this many commands, or `BATCH_DELAY` after its
/// first one.
pub const BATCH_SIZE: usize = 64;
pub const BATCH_DELAY: Duration = Duration::from_millis(250);

/// What the writer does.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Write {
    /// Saves the settings (the last one of a batch wins).
    Config(Config),
    /// Sets a row of the `meta` table.
    Meta { key: String, value: String },
}

/// What the writer reports, from its own thread.
#[derive(Debug)]
pub enum StorageEvent {
    Opened {
        opened: Opened,
        took: Duration,
    },
    /// The database could not be opened: writes to it are dropped.
    Failed(DbError),
    /// `config.toml` did not load at start and was moved here before the
    /// first save.
    ConfigSetAside(PathBuf),
    ConfigNotSaved(String),
    /// A batch failed and was rolled back.
    WriteFailed(String),
}

/// Where the writer works.
pub struct Options {
    /// `None`: an in-memory database and no `config.toml` (an ephemeral
    /// profile).
    pub database: Option<PathBuf>,
    pub config: Option<PathBuf>,
    /// Run an integrity check before opening (the last run did not exit
    /// cleanly).
    pub check: bool,
    /// `config.toml` did not load: set it aside before the first save.
    pub config_invalid: bool,
}

impl Options {
    pub fn for_profile(profile: &Profile, check: bool, config_invalid: bool) -> Options {
        let on_disk = !profile.is_ephemeral();
        Options {
            database: on_disk.then(|| profile.path(DATABASE)),
            config: on_disk.then(|| profile.path(CONFIG)),
            check,
            config_invalid,
        }
    }
}

/// The UI side's handle. Dropping it writes what is queued and waits for
/// the thread.
pub struct Storage {
    sender: Option<SyncSender<Write>>,
    thread: Option<JoinHandle<()>>,
    dropped: Arc<AtomicU64>,
}

impl Storage {
    /// Starts the writer thread; it opens the database itself.
    pub fn start(
        options: Options,
        mut events: impl FnMut(StorageEvent) + Send + 'static,
    ) -> std::io::Result<Storage> {
        let (sender, receiver) = mpsc::sync_channel(QUEUE);
        let thread = thread::Builder::new()
            .name("hune-storage".to_owned())
            .spawn(move || {
                let mut writer = Writer::open(options, &mut events);
                while let Some(batch) = next_batch(&receiver) {
                    writer.apply(batch, &mut events);
                }
            })?;
        Ok(Storage {
            sender: Some(sender),
            thread: Some(thread),
            dropped: Arc::default(),
        })
    }

    /// Queues `write`. Never blocks: on a full queue the write is dropped
    /// and counted, and `false` returned.
    pub fn send(&self, write: Write) -> bool {
        let Some(sender) = &self.sender else {
            return false;
        };
        match sender.try_send(write) {
            Ok(()) => true,
            Err(TrySendError::Full(_) | TrySendError::Disconnected(_)) => {
                self.dropped.fetch_add(1, Ordering::Relaxed);
                false
            }
        }
    }

    /// Writes dropped on a full queue (or after the thread ended).
    pub fn dropped(&self) -> u64 {
        self.dropped.load(Ordering::Relaxed)
    }
}

impl Drop for Storage {
    fn drop(&mut self) {
        drop(self.sender.take());
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// Waits for a command, then gathers more until `BATCH_SIZE` or
/// `BATCH_DELAY`. `None` once the handle is gone and the queue empty.
fn next_batch(receiver: &mpsc::Receiver<Write>) -> Option<Vec<Write>> {
    let first = receiver.recv().ok()?;
    let deadline = Instant::now() + BATCH_DELAY;
    let mut batch = vec![first];
    while batch.len() < BATCH_SIZE {
        let left = deadline.saturating_duration_since(Instant::now());
        match receiver.recv_timeout(left) {
            Ok(write) => batch.push(write),
            Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => break,
        }
    }
    Some(batch)
}

struct Writer {
    connection: Option<Connection>,
    config: Option<PathBuf>,
    config_invalid: bool,
}

impl Writer {
    fn open(options: Options, events: &mut impl FnMut(StorageEvent)) -> Writer {
        let start = Instant::now();
        let opened = match &options.database {
            Some(path) => db::open(path, options.check),
            None => db::open_in_memory().map(|connection| (connection, Opened::Created)),
        };
        let connection = match opened {
            Ok((connection, opened)) => {
                events(StorageEvent::Opened {
                    opened,
                    took: start.elapsed(),
                });
                Some(connection)
            }
            Err(error) => {
                events(StorageEvent::Failed(error));
                None
            }
        };
        Writer {
            connection,
            config: options.config,
            config_invalid: options.config_invalid,
        }
    }

    fn apply(&mut self, batch: Vec<Write>, events: &mut impl FnMut(StorageEvent)) {
        let mut settings = None;
        let mut rows = Vec::new();
        for write in batch {
            match write {
                Write::Config(config) => settings = Some(config),
                write => rows.push(write),
            }
        }
        if let Some(settings) = settings {
            self.save_config(&settings, events);
        }
        if rows.is_empty() {
            return;
        }
        let Some(connection) = &mut self.connection else {
            return;
        };
        let result = (|| {
            let transaction = connection.transaction()?;
            for write in &rows {
                if let Write::Meta { key, value } = write {
                    transaction.execute(
                        "INSERT INTO meta (key, value) VALUES (?1, ?2)
                         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                        [key, value],
                    )?;
                }
            }
            transaction.commit()
        })();
        if let Err(error) = result {
            events(StorageEvent::WriteFailed(error.to_string()));
        }
    }

    fn save_config(&mut self, settings: &Config, events: &mut impl FnMut(StorageEvent)) {
        let Some(path) = &self.config else {
            return;
        };
        if std::mem::take(&mut self.config_invalid) && path.exists() {
            match config::set_aside(path) {
                Ok(aside) => events(StorageEvent::ConfigSetAside(aside)),
                Err(error) => {
                    // Keep the user's file rather than overwrite it.
                    self.config_invalid = true;
                    events(StorageEvent::ConfigNotSaved(error.to_string()));
                    return;
                }
            }
        }
        if let Err(error) = settings.save(path) {
            events(StorageEvent::ConfigNotSaved(error.to_string()));
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::Receiver;

    use super::*;
    use crate::config::Theme;
    use hune_core::compact::Mode;

    fn start(options: Options) -> (Storage, Receiver<StorageEvent>) {
        let (sender, receiver) = mpsc::channel();
        let storage = Storage::start(options, move |event| {
            let _ = sender.send(event);
        })
        .unwrap();
        (storage, receiver)
    }

    fn meta(path: &std::path::Path) -> Vec<(String, String)> {
        let connection = Connection::open(path).unwrap();
        let mut statement = connection
            .prepare("SELECT key, value FROM meta ORDER BY key")
            .unwrap();
        statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    fn set(key: &str, value: &str) -> Write {
        Write::Meta {
            key: key.to_owned(),
            value: value.to_owned(),
        }
    }

    #[test]
    fn writer_keeps_the_order_and_flushes_on_drop() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        let (storage, events) = start(Options::for_profile(&profile, false, false));
        for n in 0..200 {
            assert!(storage.send(set("counter", &n.to_string())));
        }
        assert!(storage.send(set("other", "x")));
        drop(storage);
        assert!(matches!(
            events.recv().unwrap(),
            StorageEvent::Opened {
                opened: Opened::Created,
                ..
            }
        ));
        assert_eq!(
            meta(&profile.path(DATABASE)),
            [
                ("counter".to_owned(), "199".to_owned()),
                ("other".to_owned(), "x".to_owned())
            ]
        );
        assert!(events.try_recv().is_err(), "no failure reported");
    }

    #[test]
    fn writer_batches_commands_into_few_transactions() {
        let (sender, receiver) = mpsc::sync_channel(QUEUE);
        for n in 0..150 {
            sender.send(set("k", &n.to_string())).unwrap();
        }
        drop(sender);
        let sizes: Vec<_> = std::iter::from_fn(|| next_batch(&receiver))
            .map(|batch| batch.len())
            .collect();
        assert_eq!(sizes, [64, 64, 22]);

        // A lone command waits for company no longer than `BATCH_DELAY`.
        let (sender, receiver) = mpsc::sync_channel(QUEUE);
        sender.send(set("k", "v")).unwrap();
        let start = Instant::now();
        assert_eq!(next_batch(&receiver).unwrap().len(), 1);
        let waited = start.elapsed();
        assert!(
            waited >= BATCH_DELAY && waited < BATCH_DELAY * 4,
            "{waited:?}"
        );
    }

    #[test]
    fn writer_queue_drops_with_a_counter_rather_than_blocking() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        // The database is locked by another connection inside a write
        // transaction, so the writer stalls on its first batch for
        // `busy_timeout`, and the queue fills behind it.
        let path = profile.path(DATABASE);
        drop(db::open(&path, false).unwrap());
        let blocker = Connection::open(&path).unwrap();
        blocker.execute_batch("BEGIN IMMEDIATE").unwrap();
        let (storage, _events) = start(Options::for_profile(&profile, false, false));
        let start = Instant::now();
        let mut accepted = 0;
        for n in 0..(QUEUE + BATCH_SIZE) * 4 {
            if storage.send(set("k", &n.to_string())) {
                accepted += 1;
            }
        }
        assert!(start.elapsed() < Duration::from_millis(200));
        assert!(storage.dropped() > 0);
        assert_eq!(
            storage.dropped() as usize + accepted,
            (QUEUE + BATCH_SIZE) * 4
        );
        blocker.execute_batch("ROLLBACK").unwrap();
        drop(blocker);
        drop(storage);
    }

    #[test]
    fn settings_are_written_by_the_writer_the_last_one_wins() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        let (storage, _events) = start(Options::for_profile(&profile, false, false));
        for mode in [Mode::All, Mode::Sidebar, Mode::Off, Mode::All] {
            storage.send(Write::Config(Config {
                compact: mode,
                ..Config::default()
            }));
        }
        drop(storage);
        let saved = Config::load(&profile.path(CONFIG)).unwrap();
        assert_eq!(saved.compact, Mode::All);
    }

    #[test]
    fn an_invalid_config_is_set_aside_before_the_first_save() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        std::fs::write(profile.path(CONFIG), "theme = \"dusk\"").unwrap();
        let (storage, events) = start(Options::for_profile(&profile, false, true));
        storage.send(Write::Config(Config {
            theme: Theme::Night,
            ..Config::default()
        }));
        drop(storage);
        let events: Vec<_> = events.try_iter().collect();
        let aside = events
            .iter()
            .find_map(|event| match event {
                StorageEvent::ConfigSetAside(path) => Some(path),
                _ => None,
            })
            .unwrap();
        assert_eq!(std::fs::read_to_string(aside).unwrap(), "theme = \"dusk\"");
        assert_eq!(
            Config::load(&profile.path(CONFIG)).unwrap().theme,
            Theme::Night
        );
    }

    #[test]
    fn a_newer_database_is_refused_and_the_settings_still_save() {
        let dir = tempfile::tempdir().unwrap();
        let profile = Profile::open(dir.path()).unwrap();
        Connection::open(profile.path(DATABASE))
            .unwrap()
            .execute_batch("PRAGMA user_version = 99")
            .unwrap();
        let (storage, events) = start(Options::for_profile(&profile, false, false));
        storage.send(set("k", "v"));
        storage.send(Write::Config(Config::default()));
        drop(storage);
        assert!(matches!(
            events.recv().unwrap(),
            StorageEvent::Failed(DbError::TooNew { found: 99, .. })
        ));
        assert!(profile.path(CONFIG).exists());
    }

    #[test]
    fn an_ephemeral_profile_writes_no_file() {
        let profile = Profile::ephemeral().unwrap();
        let (storage, events) = start(Options::for_profile(&profile, false, false));
        storage.send(set("k", "v"));
        storage.send(Write::Config(Config::default()));
        drop(storage);
        assert!(matches!(
            events.recv().unwrap(),
            StorageEvent::Opened { .. }
        ));
        assert_eq!(std::fs::read_dir(profile.root()).unwrap().count(), 0);
    }
}
