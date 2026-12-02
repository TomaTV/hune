//! `config.toml`: the user's settings, a few hundred bytes read at start
//! (before the window) and written whole, atomically, on the writer thread.
//! `hune://config` (M15) will edit it; until then it is edited by hand
//! while Hune is closed.

use std::fmt;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use hune_core::compact::Mode;
use hune_core::omnibox::{self, SearchEngine};
use serde::{Deserialize, Serialize};

/// Larger files are refused unread.
pub const MAX_SIZE: u64 = 256 * 1024;

const HEADER: &str = "\
# Hune settings. Hune rewrites this file when a setting changes:
# edit it while Hune is closed.
#
# theme:   \"system\", \"day\" or \"night\"
# compact: \"off\", \"sidebar\" or \"all\"
# search:  \"duckduckgo\", \"brave\", \"startpage\", \"ecosia\", \"qwant\",
#          \"google\" or \"bing\"

";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Theme {
    /// Follows Windows' light or dark mode.
    #[default]
    System,
    Day,
    Night,
}

impl Theme {
    /// `Some(true)` for night, `None` to follow the system.
    pub fn forced_dark(self) -> Option<bool> {
        match self {
            Theme::System => None,
            Theme::Day => Some(false),
            Theme::Night => Some(true),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Config {
    pub theme: Theme,
    pub compact: Mode,
    /// An id of `omnibox::SEARCH_ENGINES`.
    pub search: String,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            theme: Theme::default(),
            compact: Mode::default(),
            search: omnibox::SEARCH_ENGINE.id.to_owned(),
        }
    }
}

#[derive(Debug)]
pub enum ConfigError {
    TooLarge(u64),
    /// Not TOML, an unknown key, a wrong type or value.
    Invalid(String),
    Io(io::Error),
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::TooLarge(size) => {
                write!(f, "{size} bytes, more than the {MAX_SIZE} allowed")
            }
            ConfigError::Invalid(error) => write!(f, "{}", error.trim_end()),
            ConfigError::Io(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for ConfigError {}

impl Config {
    /// The search engine the setting names.
    pub fn search_engine(&self) -> &'static SearchEngine {
        omnibox::search_engine(&self.search).unwrap_or(&omnibox::SEARCH_ENGINE)
    }

    pub fn parse(text: &str) -> Result<Config, ConfigError> {
        let config: Config =
            toml::from_str(text).map_err(|error| ConfigError::Invalid(error.to_string()))?;
        if omnibox::search_engine(&config.search).is_none() {
            return Err(ConfigError::Invalid(format!(
                "unknown search engine {:?}",
                config.search
            )));
        }
        Ok(config)
    }

    /// Reads `path`. A missing file is the default settings.
    pub fn load(path: &Path) -> Result<Config, ConfigError> {
        let file = match File::open(path) {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Config::default()),
            Err(error) => return Err(ConfigError::Io(error)),
        };
        let mut text = String::new();
        file.take(MAX_SIZE + 1)
            .read_to_string(&mut text)
            .map_err(|error| match error.kind() {
                io::ErrorKind::InvalidData => ConfigError::Invalid("not UTF-8".to_owned()),
                _ => ConfigError::Io(error),
            })?;
        if text.len() as u64 > MAX_SIZE {
            return Err(ConfigError::TooLarge(text.len() as u64));
        }
        Config::parse(&text)
    }

    pub fn to_toml(&self) -> String {
        let body = toml::to_string(self).expect("settings always serialize");
        format!("{HEADER}{body}")
    }

    /// Writes the settings to `path` through `path.tmp`, flushed to disk,
    /// then renamed over the old file: a crash leaves the old settings or
    /// the new ones, never half a file.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        write_atomically(path, self.to_toml().as_bytes())
    }
}

pub(crate) fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let temporary = with_suffix(path, ".tmp");
    let result = File::create(&temporary)
        .and_then(|mut file| {
            file.write_all(bytes)?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// `config.toml` that did not load is moved to
/// `config.toml.invalid-<unix seconds>` before the first write, so the
/// user's edit is not lost, nor an earlier one set aside.
pub fn set_aside(path: &Path) -> io::Result<PathBuf> {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let aside = (0..)
        .map(|n| match n {
            0 => with_suffix(path, &format!(".invalid-{seconds}")),
            n => with_suffix(path, &format!(".invalid-{seconds}-{n}")),
        })
        .find(|aside| !aside.exists())
        .expect("a free name");
    fs::rename(path, &aside)?;
    Ok(aside)
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_parse_and_default() {
        assert_eq!(Config::parse("").unwrap(), Config::default());
        let config =
            Config::parse("theme = \"night\"\ncompact = \"sidebar\"\nsearch = \"brave\"\n")
                .unwrap();
        assert_eq!(config.theme, Theme::Night);
        assert_eq!(config.theme.forced_dark(), Some(true));
        assert_eq!(config.compact, Mode::Sidebar);
        assert_eq!(config.search_engine().name, "Brave Search");
        // Missing keys keep their default.
        let config = Config::parse("compact = \"all\"").unwrap();
        assert_eq!(config.theme, Theme::System);
        assert_eq!(config.search, "duckduckgo");
    }

    #[test]
    fn unknown_keys_wrong_types_and_values_are_refused() {
        for text in [
            "colour = \"red\"",
            "theme = 1",
            "theme = \"dusk\"",
            "compact = true",
            "search = \"altavista\"",
            "[theme]\nday = true",
            "theme = \"night\"\ntheme = \"day\"",
            "not toml at all",
        ] {
            assert!(
                matches!(Config::parse(text), Err(ConfigError::Invalid(_))),
                "{text:?} was accepted"
            );
        }
    }

    #[test]
    fn written_settings_read_back() {
        let config = Config {
            theme: Theme::Day,
            compact: Mode::All,
            search: "startpage".to_owned(),
        };
        let text = config.to_toml();
        assert!(text.starts_with("# Hune settings."));
        assert_eq!(Config::parse(&text).unwrap(), config);
    }

    #[test]
    fn a_missing_file_is_the_defaults_and_an_oversized_one_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(crate::profile::CONFIG);
        assert_eq!(Config::load(&path).unwrap(), Config::default());
        let mut big = "# padding\n".repeat(30_000);
        big.push_str("theme = \"day\"\n");
        fs::write(&path, big).unwrap();
        assert!(matches!(Config::load(&path), Err(ConfigError::TooLarge(_))));
        fs::write(&path, [0xff, 0xfe, 0x00]).unwrap();
        assert!(matches!(Config::load(&path), Err(ConfigError::Invalid(_))));
    }

    #[test]
    fn saving_replaces_the_file_whole_and_leaves_no_temporary() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(crate::profile::CONFIG);
        fs::write(&path, "theme = \"night\"\n").unwrap();
        let config = Config {
            compact: Mode::Sidebar,
            ..Config::default()
        };
        config.save(&path).unwrap();
        assert_eq!(Config::load(&path).unwrap(), config);
        let names: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, [crate::profile::CONFIG]);
    }

    #[test]
    fn a_failed_write_keeps_the_old_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(crate::profile::CONFIG);
        Config::default().save(&path).unwrap();
        // The temporary name is taken by a folder: the write fails.
        fs::create_dir(dir.path().join("config.toml.tmp")).unwrap();
        let night = Config {
            theme: Theme::Night,
            ..Config::default()
        };
        assert!(night.save(&path).is_err());
        assert_eq!(Config::load(&path).unwrap(), Config::default());
    }

    #[test]
    fn an_invalid_file_is_set_aside() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(crate::profile::CONFIG);
        fs::write(&path, "theme = \"dusk\"").unwrap();
        let aside = set_aside(&path).unwrap();
        assert!(
            aside
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("config.toml.invalid-")
        );
        assert_eq!(fs::read_to_string(&aside).unwrap(), "theme = \"dusk\"");
        assert!(!path.exists());
        // A second one keeps the first.
        fs::write(&path, "theme = 1").unwrap();
        let second = set_aside(&path).unwrap();
        assert_ne!(second, aside);
        assert_eq!(fs::read_to_string(&aside).unwrap(), "theme = \"dusk\"");
    }
}
