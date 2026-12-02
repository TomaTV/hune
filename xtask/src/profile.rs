//! `cargo xtask profile [cargo args]`: what survives a restart. Hune runs
//! several times on one temporary profile, against the local test server:
//!
//! 1. `/profile-set` sets a value in an HTTP cookie, a script cookie,
//!    localStorage and IndexedDB; Hune is closed cleanly (`WM_CLOSE`).
//! 2. A second Hune on the same profile must exit with code 3 while the
//!    first runs; `/profile-get` must read every value back.
//! 3. Hard kills (`TerminateProcess`) 5 s and 15 s after a new value: what
//!    is kept is printed (cookies are saved every 10 s, the rest as pages
//!    write).
//! 4. `HUNE_CLEAR_DATA=cookies,site-data`: `/profile-get` reads nothing,
//!    and still nothing after a hard kill right after (the jar is saved at
//!    once on a clear); engine folders set aside are purged.
//!
//! It opens windows: run it on a desktop that is free.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::Receiver;
use std::thread;
use std::time::{Duration, Instant};

use crate::security::{Message, start_server};

/// Sets `?v=` everywhere a page can keep it.
pub(crate) const SET: &str = r#"<!doctype html><meta charset="utf-8"><title>Profile: set</title>
<body><h1>Set</h1><script>
const value = new URLSearchParams(location.search).get("v");
document.cookie = `hune_js=${value}; max-age=86400; path=/`;
localStorage.setItem("hune", value);
const idb = new Promise((done) => {
  const open = indexedDB.open("hune-profile", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("kv");
  open.onerror = () => done("open failed");
  open.onsuccess = () => {
    const tx = open.result.transaction("kv", "readwrite");
    tx.objectStore("kv").put(value, "k");
    tx.oncomplete = () => done("ok");
    tx.onerror = () => done("put failed");
  };
});
idb.then(async (result) => {
  await fetch("/note", { method: "POST", body: `set ${value}: indexeddb ${result}` });
  await fetch("/done", { method: "POST", body: "1" });
});
</script></body>"#;

/// Reports what the page finds: `cookie=…|local=…|idb=…`.
pub(crate) const GET: &str = r#"<!doctype html><meta charset="utf-8"><title>Profile: get</title>
<body><h1>Get</h1><script>
const idb = new Promise((done) => {
  const open = indexedDB.open("hune-profile", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("kv");
  open.onerror = () => done("error");
  open.onsuccess = () => {
    const get = open.result.transaction("kv").objectStore("kv").get("k");
    get.onsuccess = () => done(String(get.result ?? ""));
    get.onerror = () => done("error");
  };
});
idb.then(async (stored) => {
  const cookies = document.cookie.split("; ").filter((c) => c.startsWith("hune_")).sort().join(",");
  const local = localStorage.getItem("hune") ?? "";
  await fetch("/note", { method: "POST", body: `cookie=${cookies}|local=${local}|idb=${stored}` });
  await fetch("/done", { method: "POST", body: "1" });
});
</script></body>"#;

/// The `v` parameter of a request target, letters and digits only.
pub(crate) fn value(target: &str) -> String {
    target
        .split_once("?v=")
        .map(|(_, v)| v)
        .unwrap_or_default()
        .chars()
        .take_while(char::is_ascii_alphanumeric)
        .take(32)
        .collect()
}

/// A new empty profile folder under the temporary folder.
pub(crate) fn temporary(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("hune-xtask-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    dir
}

struct Run<'a> {
    exe: &'a Path,
    profile: &'a Path,
    port: u16,
    messages: &'a Receiver<Message>,
}

impl Run<'_> {
    fn start(&self, path: &str, clear: bool) -> Result<Child, String> {
        let url = format!("http://127.0.0.1:{}/{path}", self.port);
        let mut command = Command::new(self.exe);
        command
            .arg("--profile")
            .arg(self.profile)
            .arg(&url)
            .env("HUNE_DEV_PREFS", "1")
            .env("HUNE_NO_DIALOGS", "1")
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if clear {
            command.env("HUNE_CLEAR_DATA", "cookies,site-data");
        }
        command
            .spawn()
            .map_err(|error| format!("could not start {}: {error}", self.exe.display()))
    }

    /// Waits for the page's `/done`; returns its notes.
    fn wait_done(&self, hune: &mut Child) -> Result<Vec<String>, String> {
        let start = Instant::now();
        let mut notes = Vec::new();
        while start.elapsed() < Duration::from_secs(30) {
            match self.messages.recv_timeout(Duration::from_millis(250)) {
                Ok(Message::Note(note)) => notes.push(note),
                Ok(Message::Done(_)) => return Ok(notes),
                Ok(Message::Check(_)) => {}
                Err(_) => {
                    if let Ok(Some(status)) = hune.try_wait() {
                        return Err(format!("hune exited early ({status})"));
                    }
                }
            }
        }
        Err("the page did not finish in 30 s".into())
    }

    /// Opens `/profile-get` and returns what it read, Hune closed cleanly.
    fn read(&self, clear: bool) -> Result<String, String> {
        let mut hune = self.start("profile-get", clear)?;
        let notes = self.wait_done(&mut hune);
        close(&mut hune)?;
        notes?
            .into_iter()
            .find(|note| note.starts_with("cookie="))
            .ok_or_else(|| "no reading".into())
    }

    fn set(&self, value: &str) -> Result<Child, String> {
        let mut hune = self.start(&format!("profile-set?v={value}"), false)?;
        let notes = self.wait_done(&mut hune);
        match notes {
            Ok(notes) => {
                for note in notes {
                    println!("  {note}");
                }
                Ok(hune)
            }
            Err(error) => {
                let _ = hune.kill();
                let _ = hune.wait();
                Err(error)
            }
        }
    }
}

/// Closes Hune as the user would (`WM_CLOSE` to its window) and waits. A
/// `WM_CLOSE` in Hune's first second or so is ignored (M8 already did so):
/// it is sent again every 2 s.
fn close(hune: &mut Child) -> Result<(), String> {
    let start = Instant::now();
    let mut sent = 0;
    while start.elapsed() < Duration::from_secs(20) {
        if start.elapsed() >= Duration::from_secs(2) * sent {
            sent += 1;
            let _ = Command::new("taskkill")
                .args(["/PID", &hune.id().to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        if let Ok(Some(_)) = hune.try_wait() {
            println!(
                "  closed cleanly in {} ms ({sent} WM_CLOSE)",
                start.elapsed().as_millis()
            );
            return Ok(());
        }
        thread::sleep(Duration::from_millis(50));
    }
    let _ = hune.kill();
    let _ = hune.wait();
    Err("hune did not close within 20 s of WM_CLOSE".into())
}

fn expect(what: &str, got: &str, want: &str) -> bool {
    let pass = got == want;
    println!(
        "  {:<4} {what}: {got}{}",
        if pass { "ok" } else { "FAIL" },
        if pass {
            String::new()
        } else {
            format!(" (expected {want})")
        }
    );
    pass
}

fn reading(value: &str) -> String {
    format!("cookie=hune_http={value},hune_js={value}|local={value}|idb={value}")
}

pub fn run(exe: &Path) -> Result<(), String> {
    let (port, messages) = start_server()?;
    let profile = temporary("profile");
    println!("profile: {}", profile.display());
    let run = Run {
        exe,
        profile: &profile,
        port,
        messages: &messages,
    };
    let mut pass = true;

    println!("1. set, clean close, read back");
    let mut hune = run.set("first")?;
    close(&mut hune)?;
    let mut reader = run.start("profile-get", false)?;
    let notes = run.wait_done(&mut reader);

    println!("2. a second Hune on the same profile");
    let mut second = run.start("profile-get", false)?;
    let start = Instant::now();
    let code = loop {
        if let Ok(Some(status)) = second.try_wait() {
            break status.code();
        }
        if start.elapsed() > Duration::from_secs(15) {
            let _ = second.kill();
            let _ = second.wait();
            break None;
        }
        thread::sleep(Duration::from_millis(20));
    };
    pass &= expect("second instance exit code", &format!("{code:?}"), "Some(3)");
    close(&mut reader)?;
    let got = notes?
        .into_iter()
        .find(|note| note.starts_with("cookie="))
        .unwrap_or_default();
    pass &= expect("after a clean restart", &got, &reading("first"));

    println!("3. hard kills");
    for (wait, value) in [(5, "killedfive"), (15, "killedfifteen")] {
        let mut hune = run.set(value)?;
        thread::sleep(Duration::from_secs(wait));
        let _ = hune.kill();
        let _ = hune.wait();
        let got = run.read(false)?;
        println!("  killed {wait} s after the write: {got}");
        if wait >= 10 {
            pass &= expect("killed after the save interval", &got, &reading(value));
        }
    }

    println!("4. clear-data cookies and site data, then a kill");
    // An engine folder set aside by an earlier data format, with cookies.
    let aside = profile.join("servo.old-0-1");
    fs::create_dir_all(&aside).map_err(|error| error.to_string())?;
    fs::write(aside.join("cookie_jar.json"), "{}").map_err(|error| error.to_string())?;
    let mut hune = run.start("profile-get", true)?;
    let notes = run.wait_done(&mut hune);
    let _ = hune.kill();
    let _ = hune.wait();
    let got = notes?
        .into_iter()
        .find(|note| note.starts_with("cookie="))
        .unwrap_or_default();
    // IndexedDB is not part of Servo 0.8.0's site data.
    pass &= expect("after clear-data", &got, "cookie=|local=|idb=killedfifteen");
    let got = run.read(false)?;
    pass &= expect(
        "killed just after clear-data, still cleared",
        &got,
        "cookie=|local=|idb=killedfifteen",
    );
    pass &= expect(
        "set-aside engine folder purged by clear-data",
        &aside.exists().to_string(),
        "false",
    );

    let _ = fs::remove_dir_all(&profile);
    if pass {
        println!("profile: pass");
        Ok(())
    } else {
        Err("profile: some checks failed".into())
    }
}
