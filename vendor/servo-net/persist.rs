/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

//! Hune: the cookie jar and the HSTS list on disk.
//!
//! Servo 0.8.0 writes `cookie_jar.json` and `hsts_list.json` only when it
//! exits cleanly, with `File::create` (a crash during the write leaves a
//! truncated file, read back as an empty jar). Here each file is written to
//! a temporary file and renamed over the old one: at exit, right after the
//! embedder or a site clears cookies, and every `SAVE_INTERVAL` by a thread
//! when they changed. A crash or a hard kill loses at most that much, and
//! never brings back cleared cookies.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Weak};
use std::thread;
use std::time::Duration;

use log::warn;
use parking_lot::Mutex;

use crate::http_loader::HttpState;

/// How often the saver looks for changes.
const SAVE_INTERVAL: Duration = Duration::from_secs(10);

const FILES: [&str; 2] = ["cookie_jar.json", "hsts_list.json"];

/// The public state being saved, what is on disk, and whether Servo has
/// exited (nothing is written after the exit's own write). The lock also
/// makes every write exclusive.
struct Saved {
    state: Weak<HttpState>,
    dir: PathBuf,
    on_disk: [Option<Vec<u8>>; 2],
    exited: bool,
}

static SAVED: Mutex<Option<Saved>> = Mutex::new(None);

/// The files, serialized as they are now.
fn snapshot(state: &HttpState) -> [Option<Vec<u8>>; 2] {
    [
        serde_json::to_vec(&*state.cookie_jar.read()).ok(),
        serde_json::to_vec(&*state.hsts_list.read()).ok(),
    ]
}

/// Writes `bytes` to `dir/name` through `dir/name.tmp` and a rename.
fn write_atomically(bytes: &[u8], dir: &Path, name: &str) -> bool {
    let path = dir.join(name);
    let temporary = dir.join(format!("{name}.tmp"));
    let result = File::create(&temporary)
        .and_then(|mut file| {
            file.write_all(bytes)?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&temporary, &path));
    match result {
        Ok(()) => true,
        Err(error) => {
            warn!("could not write {}: {error}", path.display());
            let _ = fs::remove_file(&temporary);
            false
        },
    }
}

/// Writes the files of `state` that differ from what is on disk (all of
/// them with `force`). What is on disk changes only on a successful write.
fn save(saved: &mut Saved, state: &HttpState, force: bool) {
    for ((name, now), on_disk) in FILES.iter().zip(snapshot(state)).zip(saved.on_disk.iter_mut()) {
        if let Some(bytes) = &now &&
            (force || now != *on_disk) &&
            write_atomically(bytes, &saved.dir, name)
        {
            *on_disk = now;
        }
    }
}

/// Starts saving the public `state` into `dir`: every `SAVE_INTERVAL` when
/// it changed, until it is dropped or Servo exits.
pub(crate) fn spawn_saver(state: &Arc<HttpState>, dir: PathBuf) {
    *SAVED.lock() = Some(Saved {
        state: Arc::downgrade(state),
        dir,
        on_disk: snapshot(state),
        exited: false,
    });
    let spawned = thread::Builder::new()
        .name("CookieSaver".to_owned())
        .spawn(|| {
            loop {
                thread::sleep(SAVE_INTERVAL);
                let mut guard = SAVED.lock();
                let Some(saved) = guard.as_mut() else { return };
                if saved.exited {
                    return;
                }
                let Some(state) = saved.state.upgrade() else {
                    return;
                };
                save(saved, &state, false);
            }
        });
    if let Err(error) = spawned {
        warn!("could not start the cookie saver: {error}");
    }
}

/// Saves now if `state` is the public state being saved: after cookies
/// are cleared, so a crash cannot bring them back.
pub(crate) fn save_if_public(state: &Arc<HttpState>) {
    let mut guard = SAVED.lock();
    if let Some(saved) = guard.as_mut() &&
        !saved.exited &&
        std::ptr::eq(saved.state.as_ptr(), Arc::as_ptr(state))
    {
        save(saved, state, false);
    }
}

/// Servo exits: the last write, of `state` into `dir`.
pub(crate) fn save_at_exit(state: &Arc<HttpState>, dir: &Path) {
    let mut guard = SAVED.lock();
    let saved = guard.get_or_insert_with(|| Saved {
        state: Arc::downgrade(state),
        dir: dir.to_owned(),
        on_disk: [None, None],
        exited: false,
    });
    if !saved.exited {
        save(saved, state, true);
        saved.exited = true;
    }
}
