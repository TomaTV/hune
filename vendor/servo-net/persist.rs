/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

//! Hune: the cookie jar and the HSTS list on disk.
//!
//! Servo 0.8.0 writes `cookie_jar.json` and `hsts_list.json` only when it
//! exits cleanly, with `File::create` (a crash during the write leaves a
//! truncated file, read back as an empty jar). Here each file is written to
//! a temporary file and renamed over the old one, and a thread saves the
//! public jar and list every `SAVE_INTERVAL` when they changed, so a crash
//! or a hard kill loses at most that much.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Weak};
use std::thread;
use std::time::Duration;

use log::warn;
use parking_lot::Mutex;
use serde::Serialize;

use crate::http_loader::HttpState;

/// How often the saver looks for changes.
const SAVE_INTERVAL: Duration = Duration::from_secs(10);

/// One writer at a time: the saver thread and the exit path.
static WRITING: Mutex<()> = Mutex::new(());

/// Writes `data` as JSON to `dir/name` through `dir/name.tmp` and a rename.
pub(crate) fn write_json_atomically<T: Serialize>(data: &T, dir: &Path, name: &str) {
    match serde_json::to_vec(data) {
        Ok(bytes) => write_atomically(&bytes, dir, name),
        Err(error) => warn!("could not serialize {name}: {error}"),
    }
}

fn write_atomically(bytes: &[u8], dir: &Path, name: &str) {
    let _writing = WRITING.lock();
    let path = dir.join(name);
    let temporary = dir.join(format!("{name}.tmp"));
    let result = File::create(&temporary)
        .and_then(|mut file| {
            file.write_all(bytes)?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&temporary, &path));
    if let Err(error) = result {
        warn!("could not write {}: {error}", path.display());
        let _ = fs::remove_file(&temporary);
    }
}

/// The files the saver keeps, serialized as they are now.
fn snapshot(state: &HttpState) -> [(&'static str, Option<Vec<u8>>); 2] {
    [
        (
            "cookie_jar.json",
            serde_json::to_vec(&*state.cookie_jar.read()).ok(),
        ),
        (
            "hsts_list.json",
            serde_json::to_vec(&*state.hsts_list.read()).ok(),
        ),
    ]
}

/// Saves the public cookie jar and HSTS list of `state` every
/// `SAVE_INTERVAL` when they changed, until `state` is dropped.
pub(crate) fn spawn_saver(state: &Arc<HttpState>, dir: PathBuf) {
    let mut saved = snapshot(state).map(|(_, bytes)| bytes);
    let state = Arc::downgrade(state);
    let spawned = thread::Builder::new()
        .name("CookieSaver".to_owned())
        .spawn(move || {
            loop {
                thread::sleep(SAVE_INTERVAL);
                let Some(state) = Weak::upgrade(&state) else {
                    return;
                };
                let files = snapshot(&state);
                drop(state);
                for ((name, bytes), last) in files.into_iter().zip(saved.iter_mut()) {
                    if let Some(new) = &bytes &&
                        bytes != *last
                    {
                        write_atomically(new, &dir, name);
                        *last = bytes;
                    }
                }
            }
        });
    if let Err(error) = spawned {
        warn!("could not start the cookie saver: {error}");
    }
}
