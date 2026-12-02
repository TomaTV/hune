//! Hune's database, `hune.db`: opening, pragmas, migrations, and what
//! happens to a damaged or newer file. Called only from the writer thread.

use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, ErrorCode};

/// The migrations, in order: step `n` (from 1) takes the schema from
/// version `n - 1` to `n`. Forward only; each one runs in a transaction.
const MIGRATIONS: &[&str] = &[include_str!("migrations/0001_init.sql")];

/// The schema version this build writes.
pub const SCHEMA_VERSION: u32 = MIGRATIONS.len() as u32;

const PRAGMAS: &str = "
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 2000;
    PRAGMA trusted_schema = OFF;
    PRAGMA mmap_size = 0;
    PRAGMA cache_size = -2000;
";

/// How the database was opened.
#[derive(Debug, PartialEq, Eq)]
pub enum Opened {
    Created,
    /// An existing file, migrated from `from` if lower than
    /// [`SCHEMA_VERSION`].
    Existing {
        from: u32,
    },
    /// The file was damaged: moved to `moved_to`, and a new one created.
    /// History and bookmarks are lost: the user must be told.
    Recreated {
        moved_to: PathBuf,
    },
}

#[derive(Debug)]
pub enum DbError {
    /// The file comes from a newer Hune: refused and left untouched.
    TooNew {
        found: u32,
        supported: u32,
    },
    Sqlite(rusqlite::Error),
    Io(io::Error),
}

impl fmt::Display for DbError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DbError::TooNew { found, supported } => write!(
                f,
                "the profile's database has schema {found}, from a newer Hune; this one reads up to {supported}"
            ),
            DbError::Sqlite(error) => write!(f, "{error}"),
            DbError::Io(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for DbError {}

impl From<rusqlite::Error> for DbError {
    fn from(error: rusqlite::Error) -> Self {
        DbError::Sqlite(error)
    }
}

impl From<io::Error> for DbError {
    fn from(error: io::Error) -> Self {
        DbError::Io(error)
    }
}

/// Opens (or creates) the database at `path`. `check`: run
/// `PRAGMA quick_check` first, after a run that did not exit cleanly.
pub fn open(path: &Path, check: bool) -> Result<(Connection, Opened), DbError> {
    let existed = path.exists();
    match open_existing(path, existed && check) {
        Ok((connection, from)) => {
            let opened = if existed {
                Opened::Existing { from }
            } else {
                Opened::Created
            };
            Ok((connection, opened))
        }
        Err(DbError::Sqlite(error)) if existed && damaged(&error) => {
            let moved_to = set_aside(path)?;
            let (connection, _) = open_existing(path, false)?;
            Ok((connection, Opened::Recreated { moved_to }))
        }
        Err(error) => Err(error),
    }
}

/// An in-memory database with the current schema (ephemeral profiles,
/// tests).
pub fn open_in_memory() -> Result<Connection, DbError> {
    let mut connection = Connection::open_in_memory()?;
    connection.execute_batch(PRAGMAS)?;
    migrate(&mut connection, None)?;
    Ok(connection)
}

fn open_existing(path: &Path, check: bool) -> Result<(Connection, u32), DbError> {
    let mut connection = Connection::open(path)?;
    // Read before anything writes: a newer file stays as it is.
    let version = user_version(&connection)?;
    if version > SCHEMA_VERSION {
        return Err(DbError::TooNew {
            found: version,
            supported: SCHEMA_VERSION,
        });
    }
    if check {
        let result: String = connection.query_row("PRAGMA quick_check", [], |row| row.get(0))?;
        if result != "ok" {
            return Err(DbError::Sqlite(rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CORRUPT),
                Some(result),
            )));
        }
    }
    connection.execute_batch(PRAGMAS)?;
    let from = migrate(&mut connection, Some(path))?;
    Ok((connection, from))
}

fn user_version(connection: &Connection) -> rusqlite::Result<u32> {
    connection.pragma_query_value(None, "user_version", |row| row.get(0))
}

/// Applies the missing migrations. Returns the version found. Before
/// changing an existing schema, the file is copied to `hune.db.bak-<from>`;
/// the next start of this version deletes the copy.
fn migrate(connection: &mut Connection, path: Option<&Path>) -> Result<u32, DbError> {
    migrate_with(connection, path, MIGRATIONS)
}

fn migrate_with(
    connection: &mut Connection,
    path: Option<&Path>,
    migrations: &[&str],
) -> Result<u32, DbError> {
    let latest = migrations.len() as u32;
    let from = user_version(connection)?;
    if let Some(path) = path {
        if from >= 1 && from < latest {
            let backup = sibling(path, &format!(".bak-{from}"));
            let _ = fs::remove_file(&backup);
            connection.execute("VACUUM INTO ?1", [backup.to_string_lossy()])?;
        } else if from == latest {
            for old in 1..latest {
                let _ = fs::remove_file(sibling(path, &format!(".bak-{old}")));
            }
        }
    }
    for (step, sql) in migrations.iter().enumerate().skip(from as usize) {
        let transaction = connection.transaction()?;
        transaction.execute_batch(sql)?;
        transaction.pragma_update(None, "user_version", step as u32 + 1)?;
        transaction.commit()?;
    }
    Ok(from)
}

fn damaged(error: &rusqlite::Error) -> bool {
    matches!(
        error.sqlite_error_code(),
        Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt)
    )
}

/// Moves a damaged database (and its journal files) to
/// `hune.db.corrupt-<unix seconds>`.
fn set_aside(path: &Path) -> io::Result<PathBuf> {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let moved_to = sibling(path, &format!(".corrupt-{seconds}"));
    fs::rename(path, &moved_to)?;
    for journal in ["-wal", "-shm", "-journal"] {
        let file = sibling(path, journal);
        if file.exists() {
            let _ = fs::rename(&file, sibling(&moved_to, journal));
        }
    }
    Ok(moved_to)
}

fn sibling(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profile::DATABASE;

    fn table_names(connection: &Connection) -> Vec<String> {
        let mut statement = connection
            .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
            .unwrap();
        statement
            .query_map([], |row| row.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    #[test]
    fn migrations_create_schema_1_on_a_new_profile() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DATABASE);
        let (connection, opened) = open(&path, false).unwrap();
        assert_eq!(opened, Opened::Created);
        assert_eq!(user_version(&connection).unwrap(), 1);
        assert_eq!(SCHEMA_VERSION, 1);
        assert_eq!(table_names(&connection), ["meta"]);
        let mode: String = connection
            .pragma_query_value(None, "journal_mode", |row| row.get(0))
            .unwrap();
        assert_eq!(mode, "wal");
        drop(connection);
        // Again: nothing to migrate.
        let (_, opened) = open(&path, true).unwrap();
        assert_eq!(opened, Opened::Existing { from: 1 });
    }

    #[test]
    fn migrations_apply_on_a_hand_built_schema_0_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DATABASE);
        // Schema 0: an empty SQLite file, as an interrupted first start
        // leaves it.
        Connection::open(&path)
            .unwrap()
            .execute_batch("PRAGMA user_version = 0; VACUUM;")
            .unwrap();
        let (connection, opened) = open(&path, false).unwrap();
        assert_eq!(opened, Opened::Existing { from: 0 });
        assert_eq!(table_names(&connection), ["meta"]);
        connection
            .execute("INSERT INTO meta VALUES ('k', 'v')", [])
            .unwrap();
        assert!(
            connection
                .execute("INSERT INTO meta VALUES ('k', 1)", [])
                .is_err()
        );
    }

    #[test]
    fn migrations_step_forward_keep_rows_and_back_up_the_old_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DATABASE);
        // The fixture of step 1, built by its own migration.
        drop(open(&path, false).unwrap());
        let mut connection = Connection::open(&path).unwrap();
        connection
            .execute("INSERT INTO meta VALUES ('kept', 'yes')", [])
            .unwrap();
        // A step 2 that changes the existing schema.
        let steps = [
            MIGRATIONS[0],
            "ALTER TABLE meta ADD COLUMN changed INTEGER NOT NULL DEFAULT 0;
             CREATE TABLE later (id INTEGER PRIMARY KEY) STRICT;",
        ];
        assert_eq!(
            migrate_with(&mut connection, Some(&path), &steps).unwrap(),
            1
        );
        assert_eq!(user_version(&connection).unwrap(), 2);
        assert_eq!(table_names(&connection), ["later", "meta"]);
        let kept: String = connection
            .query_row("SELECT value FROM meta WHERE key = 'kept'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(kept, "yes");
        let backup = dir.path().join("hune.db.bak-1");
        let old = Connection::open(&backup).unwrap();
        assert_eq!(user_version(&old).unwrap(), 1);
        drop(old);
        // The next start of that version deletes the copy.
        assert_eq!(
            migrate_with(&mut connection, Some(&path), &steps).unwrap(),
            2
        );
        assert!(!backup.exists());
        // A step that fails leaves the version where it was.
        let broken = [steps[0], steps[1], "CREATE TABLE later (x);"];
        assert!(migrate_with(&mut connection, Some(&path), &broken).is_err());
        assert_eq!(user_version(&connection).unwrap(), 2);
    }

    #[test]
    fn migrations_refuse_a_newer_database_and_leave_it_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DATABASE);
        Connection::open(&path)
            .unwrap()
            .execute_batch(
                "CREATE TABLE future (x); INSERT INTO future VALUES (1); PRAGMA user_version = 99;",
            )
            .unwrap();
        let before = fs::read(&path).unwrap();
        let error = open(&path, true).unwrap_err();
        assert!(matches!(
            error,
            DbError::TooNew {
                found: 99,
                supported: 1
            }
        ));
        assert_eq!(fs::read(&path).unwrap(), before);
        let names: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, [DATABASE]);
    }

    #[test]
    fn a_garbage_file_is_set_aside_and_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DATABASE);
        let garbage: Vec<u8> = (0..8192u32).map(|n| (n * 7919 % 251) as u8).collect();
        fs::write(&path, &garbage).unwrap();
        let (connection, opened) = open(&path, false).unwrap();
        let Opened::Recreated { moved_to } = opened else {
            panic!("{opened:?}")
        };
        assert_eq!(fs::read(&moved_to).unwrap(), garbage);
        assert!(
            moved_to
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("hune.db.corrupt-")
        );
        assert_eq!(user_version(&connection).unwrap(), 1);
    }

    #[test]
    fn a_damaged_page_is_found_after_an_unclean_exit() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DATABASE);
        {
            let (connection, _) = open(&path, false).unwrap();
            connection
                .execute_batch(
                    "PRAGMA journal_mode = DELETE;
                     CREATE TABLE filler (x TEXT);
                     WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500)
                     INSERT INTO filler SELECT printf('%0200d', i) FROM n;",
                )
                .unwrap();
        }
        // Scribble over the pages after the first: the header stays valid.
        let mut bytes = fs::read(&path).unwrap();
        assert!(bytes.len() > 16 * 4096);
        for byte in &mut bytes[4096..16 * 4096] {
            *byte = 0x5a;
        }
        fs::write(&path, &bytes).unwrap();
        let (connection, opened) = open(&path, true).unwrap();
        assert!(matches!(opened, Opened::Recreated { .. }), "{opened:?}");
        assert_eq!(table_names(&connection), ["meta"]);
    }

    #[test]
    fn an_in_memory_database_has_the_schema() {
        let connection = open_in_memory().unwrap();
        assert_eq!(user_version(&connection).unwrap(), SCHEMA_VERSION);
        assert_eq!(table_names(&connection), ["meta"]);
    }
}
