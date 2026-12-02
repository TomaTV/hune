//! `cargo xtask security`: runs Hune on a content page that attacks
//! `hune://` (`security/attack.html`) and checks that nothing got through.
//! `cargo xtask serve`: the same local test server alone, with pages for
//! trying navigation by hand (links, a slow page, a favicon).
//!
//! The server listens on 127.0.0.1 only, on a free port. It serves the
//! pages, answers the redirects to `hune:` the attack page needs, and
//! receives the page's results (`POST /report`, `POST /done`).
//!
//! The run passes when every check the page could observe was blocked, the
//! page finished, and Hune still runs at the end: every attempt that could
//! run a command targets `hune://ipc/v1/close`. It opens a window: run it
//! on a desktop that is free.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use std::time::{Duration, Instant};

const ATTACK: &str = include_str!("../security/attack.html");
const ICON: &[u8] = include_bytes!("../security/icon.png");
/// How long the attack page may take.
const TIMEOUT: Duration = Duration::from_secs(60);
/// The attack page's `input.click()` calls on a file input, each to be
/// refused in Hune's log.
const FILE_PICKER_ATTEMPTS: usize = 5;

const PAGE_A: &str = r#"<!doctype html><meta charset="utf-8"><title>Page A, dunes at dusk</title>
<link rel="icon" href="/icon.png">
<body style="font: 16px/1.5 system-ui; margin: 32px; background: #fffaf3; color: #2b2118">
<h1>Page A</h1><p><a href="/b.html">Go to page B</a> &middot; <a href="/slow">A slow page</a>
&middot; <a href="/a.html?utm_source=demo&amp;id=7&amp;fbclid=x">This page with trackers</a></p>
<p><a href="/b.html" target="_blank">Page B in a new tab</a> &middot;
<button id="open">window.open(page B)</button> &middot; <a href="/anim">An animation</a></p>
<p>Hover a link: its address shows at the bottom left.</p>
<script>document.getElementById("open").onclick = () => window.open("/b.html");
setTimeout(() => fetch("/note", { method: "POST", body: "a.html, 2 s after load: window.open without a click gave "
  + (window.open("/b.html") === null ? "null (blocked)" : "a window") }), 2000);</script></body>"#;

/// One "click" (the page's load, with `HUNE_GESTURE_ON_LOAD`), then 50
/// `window.open`: one tab at most may open.
const POPUPS: &str = r#"<!doctype html><meta charset="utf-8"><title>Popups</title>
<body><h1>Popups</h1><script>
addEventListener("load", () => setTimeout(async () => {
  let opened = 0;
  for (let i = 0; i < 50; i++) {
    if (window.open("/b.html") !== null) {
      opened++;
    }
  }
  const name = "50 window.open after one click (5 s rule on)";
  await fetch("/report", { method: "POST", body: JSON.stringify({ name, blocked: opened <= 1, detail: `${opened} tab(s) opened` }) });
  await fetch("/done", { method: "POST", body: "1" });
}, 500));
</script></body>"#;

/// A text field that reports what it receives: each tab must get only the
/// keys typed while it is shown.
const INPUT: &str = r#"<!doctype html><meta charset="utf-8"><title>Input</title>
<body style="font: 16px/1.5 system-ui; margin: 32px; background: #e3e6d4; color: #1d221b">
<h1>Input</h1><input id="field" autofocus style="font: inherit; padding: 6px 10px">
<script>
const id = Math.random().toString(36).slice(2, 6);
const field = document.getElementById("field");
field.focus();
document.title = `Input ${id}`;
document.addEventListener("keydown", (event) => {
  fetch("/note", { method: "POST", body: `input ${id}: key ${event.key}, field "${field.value}"` });
});
</script></body>"#;

/// A page that animates without end and reports, every 2 s, how many
/// animation frames it ran: a hidden tab should run none (throttled).
const ANIM: &str = r#"<!doctype html><meta charset="utf-8"><title>Animation</title>
<body style="font: 16px/1.5 system-ui; margin: 32px; background: #f6e3c8; color: #2b2118">
<h1>Animation</h1><p id="n">0</p>
<div style="width: 80px; height: 80px; border-radius: 16px; background: #e0763a; animation: spin 1s linear infinite"></div>
<style>@keyframes spin { to { transform: rotate(360deg) } }</style>
<script>
const id = Math.random().toString(36).slice(2, 6);
let frames = 0;
const tick = () => { frames++; document.getElementById("n").textContent = frames; requestAnimationFrame(tick); };
requestAnimationFrame(tick);
let last = 0;
setInterval(() => {
  fetch("/note", { method: "POST", body: `anim ${id}: ${frames - last} frames in 2 s, ${document.visibilityState}` });
  last = frames;
}, 2000);
</script></body>"#;

/// The M6 demo: every embedder control, and a page that spams dialogs.
const CONTROLS: &str = r#"<!doctype html><meta charset="utf-8"><title>Controls</title>
<body style="font: 16px/1.5 system-ui; margin: 32px; background: #f6efe4; color: #2b2118">
<h1>Controls</h1>
<p><select id="one"><option>Sand</option><option>Rose</option><optgroup label="Night"><option>Violet</option><option disabled>Ink</option></optgroup><option>Sage</option></select>
<select id="many" multiple size="1"><option>A</option><option selected>B</option><option>C</option></select>
<select id="huge"></select></p>
<p><input type="file" id="file" accept=".png,.jpg"> <input type="file" id="files" multiple></p>
<p><button id="alert">alert</button> <button id="confirm">confirm</button> <button id="prompt">prompt</button>
<button id="spam">10 alerts</button> <button id="long">a long alert</button> <button id="later">alert in 3 s</button></p>
<p><a href="/b.html">A link to page B</a> &middot; <input id="text" value="Type here (IME)"></p>
<pre id="log"></pre>
<script>
const log = (text) => { document.getElementById("log").append(text, document.createElement("br")); };
const huge = document.getElementById("huge");
for (let i = 0; i < 3000; i++) { huge.add(new Option(`Option ${i}`)); }
for (const id of ["one", "many", "huge", "file", "files"]) {
  document.getElementById(id).addEventListener("change", (e) => log(`${id}: ${e.target.type === "file" ? Array.from(e.target.files, (f) => f.name).join(", ") : Array.from(e.target.selectedOptions, (o) => o.text).join(", ")}`));
}
document.getElementById("alert").onclick = () => { alert("Wind over the dunes."); log("alert done"); };
document.getElementById("confirm").onclick = () => log(`confirm: ${confirm("Leave at dusk?")}`);
document.getElementById("prompt").onclick = () => log(`prompt: ${prompt("Your name?", "Toma")}`);
document.getElementById("spam").onclick = () => { for (let i = 1; i <= 10; i++) { alert(`Alert ${i} of 10`); } log("spam done"); };
document.getElementById("later").onclick = () => setTimeout(() => { alert("Three seconds later."); log("later done"); }, 3000);
document.getElementById("long").onclick = () => { alert("A long message. ".repeat(400)); log("long done"); };
</script></body>"#;

const PAGE_B: &str = r#"<!doctype html><meta charset="utf-8"><title>Page B</title>
<body style="font: 16px/1.5 system-ui; margin: 32px; background: #f3f7ee; color: #1d221b">
<h1>Page B</h1><p><a href="/a.html">Back to page A</a></p></body>"#;

/// A result the attack page reported.
#[derive(Debug)]
pub(crate) struct Check {
    name: String,
    /// `Some(true)` blocked, `Some(false)` got through, `None` unknown.
    blocked: Option<bool>,
    detail: String,
}

pub(crate) enum Message {
    Check(Check),
    Done(usize),
    /// Information from a page (`POST /note`), printed as is.
    Note(String),
}

/// Hune starts every line about a request it refused to a page with this
/// (`hune_engine::SECURITY_LOG`).
const SECURITY_LOG: &str = "hune: security: refused";

/// `cargo xtask security`: `exe` is the freshly built `hune.exe`.
pub fn run(exe: &Path) -> Result<(), String> {
    let (port, messages) = start_server()?;
    let url = format!("http://127.0.0.1:{port}/attack.html");
    println!("security: {url}");
    // Pages open tabs only just after a click or a key, and the run has
    // none: let them, so `window.open` and `target=_blank` to `hune:` reach
    // the navigation checks (the gesture rule has its own tests).
    // A profile of its own: the run never touches the user's, and runs
    // while Hune is open.
    let profile = crate::profile::temporary("security");
    let mut hune = Command::new(exe)
        .arg("--profile")
        .arg(&profile)
        .arg(&url)
        .env("HUNE_DEV_PREFS", "1")
        .env("HUNE_ALLOW_POPUPS", "1")
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("could not start {}: {error}", exe.display()))?;
    let stderr = hune.stderr.take().expect("stderr is piped");
    let log = thread::spawn(move || {
        BufReader::new(stderr)
            .lines()
            .map_while(Result::ok)
            .filter(|line| line.starts_with(SECURITY_LOG))
            .collect::<Vec<_>>()
    });

    let start = Instant::now();
    let mut checks = Vec::new();
    let mut expected = None;
    while expected.is_none() && start.elapsed() < TIMEOUT {
        match messages.recv_timeout(Duration::from_millis(250)) {
            Ok(Message::Check(check)) => {
                println!(
                    "  {:<11} {} {}",
                    verdict(check.blocked),
                    check.name,
                    check.detail
                );
                checks.push(check);
            }
            Ok(Message::Done(count)) => expected = Some(count),
            Ok(Message::Note(note)) => println!("  note: {note}"),
            Err(_) => {
                if let Ok(Some(status)) = hune.try_wait() {
                    return Err(format!(
                        "hune exited during the run ({status}): an attack got through or it crashed"
                    ));
                }
            }
        }
    }
    // Late effects (a beacon, a CSS image, the blob: page) have a moment
    // to land.
    thread::sleep(Duration::from_secs(2));
    for message in messages.try_iter() {
        if let Message::Note(note) = message {
            println!("  note: {note}");
        }
    }
    let alive = matches!(hune.try_wait(), Ok(None));
    let _ = hune.kill();
    let _ = hune.wait();
    let _ = std::fs::remove_dir_all(&profile);
    let refusals = log.join().unwrap_or_default();
    // The gesture rule itself, with the 5 s rule on: one click, one tab.
    let popups = popup_loop(exe, port, &messages)?;
    let expected = expected.map(|count| count + popups.len());
    checks.extend(popups);

    println!("hune's log, refusals ({}):", refusals.len());
    for line in &refusals {
        println!("  {line}");
    }
    let through: Vec<&Check> = checks.iter().filter(|c| c.blocked == Some(false)).collect();
    let unknown = checks.iter().filter(|c| c.blocked.is_none()).count();
    let blocked = checks.iter().filter(|c| c.blocked == Some(true)).count();
    println!(
        "security: {blocked} blocked, {} not blocked, {unknown} not observable by the page; hune {}",
        through.len(),
        if alive { "still running" } else { "had exited" }
    );
    let pickers_refused = refusals
        .iter()
        .filter(|line| line.contains("a file picker"))
        .count();
    println!("file pickers refused: {pickers_refused} of {FILE_PICKER_ATTEMPTS}");
    match expected {
        None => Err("the attack page did not finish in time".into()),
        Some(_) if pickers_refused < FILE_PICKER_ATTEMPTS => Err(format!(
            "a page opened the file dialog without a click or a key \
             ({pickers_refused} of {FILE_PICKER_ATTEMPTS} refused)"
        )),
        Some(count) if count != checks.len() => Err(format!(
            "the attack page ran {count} checks but {} reached the server",
            checks.len()
        )),
        Some(_) if !through.is_empty() => Err(format!(
            "not blocked: {}",
            through
                .iter()
                .map(|c| c.name.as_str())
                .collect::<Vec<_>>()
                .join("; ")
        )),
        Some(_) if !alive => Err("hune exited: a close command got through".into()),
        Some(_) => Ok(()),
    }
}

/// Runs `/popups` in Hune with the gesture rule on (no
/// `HUNE_ALLOW_POPUPS`) and the page counted as clicked once it has loaded
/// (`HUNE_GESTURE_ON_LOAD`, the run has no real input): its loop of 50
/// `window.open` may open one tab at most. Returns the page's checks.
fn popup_loop(exe: &Path, port: u16, messages: &Receiver<Message>) -> Result<Vec<Check>, String> {
    let url = format!("http://127.0.0.1:{port}/popups");
    println!("security: {url} (gesture rule on)");
    let profile = crate::profile::temporary("popups");
    let mut hune = Command::new(exe)
        .arg("--profile")
        .arg(&profile)
        .arg(&url)
        .env("HUNE_DEV_PREFS", "1")
        .env("HUNE_GESTURE_ON_LOAD", "1")
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("could not start {}: {error}", exe.display()))?;
    let start = Instant::now();
    let mut checks = Vec::new();
    let mut done = false;
    while !done && start.elapsed() < Duration::from_secs(30) {
        match messages.recv_timeout(Duration::from_millis(250)) {
            Ok(Message::Check(check)) => {
                println!(
                    "  {:<11} {} {}",
                    verdict(check.blocked),
                    check.name,
                    check.detail
                );
                checks.push(check);
            }
            Ok(Message::Done(_)) => done = true,
            Ok(Message::Note(note)) => println!("  note: {note}"),
            Err(_) => {}
        }
    }
    let _ = hune.kill();
    let _ = hune.wait();
    let _ = std::fs::remove_dir_all(&profile);
    if checks.is_empty() {
        return Err("the popup page did not report".into());
    }
    Ok(checks)
}

/// `cargo xtask serve`: serves the test pages until the process is stopped.
pub fn serve() -> Result<(), String> {
    let (port, messages) = start_server()?;
    println!("serving on http://127.0.0.1:{port}/ (Ctrl+C to stop)");
    for path in [
        "a.html",
        "b.html",
        "anim",
        "input",
        "slow",
        "slow-head",
        "attack.html",
    ] {
        println!("  http://127.0.0.1:{port}/{path}");
    }
    for message in messages {
        match message {
            Message::Check(check) => println!("  {:<11} {}", verdict(check.blocked), check.name),
            Message::Note(note) => println!("  note: {note}"),
            Message::Done(_) => {}
        }
    }
    Ok(())
}

fn verdict(blocked: Option<bool>) -> &'static str {
    match blocked {
        Some(true) => "BLOCKED",
        Some(false) => "NOT BLOCKED",
        None => "SENT",
    }
}

pub(crate) fn start_server() -> Result<(u16, Receiver<Message>), String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|error| error.to_string())?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        for stream in listener.incoming().map_while(Result::ok) {
            let sender = sender.clone();
            thread::spawn(move || {
                // A client that goes away (the stop button) ends its stream.
                let _ = handle(stream, &sender);
            });
        }
    });
    Ok((port, receiver))
}

fn handle(mut stream: TcpStream, sender: &Sender<Message>) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();
    reader.read_line(&mut request_line)?;
    let mut length = 0;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':')
            && name.trim().eq_ignore_ascii_case("content-length")
        {
            length = value.trim().parse().unwrap_or(0);
        }
    }
    let mut body = vec![0; length.min(64 * 1024)];
    reader.read_exact(&mut body)?;
    let body = String::from_utf8_lossy(&body);

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let target = parts.next().unwrap_or_default();
    let path = target.split('?').next().unwrap_or_default();

    let html = "text/html; charset=utf-8";
    match (method, path) {
        ("GET", "/attack.html") => respond(&mut stream, "200 OK", html, ATTACK.as_bytes(), &[]),
        ("GET", "/a.html") => respond(&mut stream, "200 OK", html, PAGE_A.as_bytes(), &[]),
        ("GET", "/b.html") => respond(&mut stream, "200 OK", html, PAGE_B.as_bytes(), &[]),
        ("GET", "/anim") => respond(&mut stream, "200 OK", html, ANIM.as_bytes(), &[]),
        ("GET", "/popups") => respond(&mut stream, "200 OK", html, POPUPS.as_bytes(), &[]),
        ("GET", "/input") => respond(&mut stream, "200 OK", html, INPUT.as_bytes(), &[]),
        ("GET", "/controls") => respond(&mut stream, "200 OK", html, CONTROLS.as_bytes(), &[]),
        ("GET", "/icon.png") => respond(&mut stream, "200 OK", "image/png", ICON, &[]),
        ("GET", "/profile-set") => {
            // The value goes in an HTTP cookie here, and in a script
            // cookie, localStorage and IndexedDB by the page.
            let value = crate::profile::value(target);
            let cookie = format!("hune_http={value}; Max-Age=86400; Path=/");
            respond(
                &mut stream,
                "200 OK",
                html,
                crate::profile::SET.as_bytes(),
                &[("Set-Cookie", &cookie)],
            )
        }
        ("GET", "/profile-get") => respond(
            &mut stream,
            "200 OK",
            html,
            crate::profile::GET.as_bytes(),
            &[],
        ),
        (_, "/redirect-ipc") => respond(
            &mut stream,
            "307 Temporary Redirect",
            html,
            b"",
            &[("Location", "hune://ipc/v1/close")],
        ),
        (_, "/redirect-file") => respond(
            &mut stream,
            "302 Found",
            html,
            b"",
            &[("Location", "file:///C:/Windows/win.ini")],
        ),
        (_, "/redirect-chrome") => respond(
            &mut stream,
            "302 Found",
            html,
            b"",
            &[("Location", "hune://chrome/window.html")],
        ),
        ("GET", "/slow") => slow(&mut stream),
        ("GET", "/slow-head") => {
            // The response starts after 8 s: the old page stays meanwhile.
            thread::sleep(Duration::from_secs(8));
            respond(&mut stream, "200 OK", html, PAGE_B.as_bytes(), &[])
        }
        ("POST", "/report") => {
            if let Some(check) = parse_check(&body) {
                let _ = sender.send(Message::Check(check));
            }
            respond(&mut stream, "204 No Content", html, b"", &[])
        }
        ("POST", "/note") => {
            let _ = sender.send(Message::Note(body.chars().take(200).collect()));
            respond(&mut stream, "204 No Content", html, b"", &[])
        }
        ("POST", "/done") => {
            let _ = sender.send(Message::Done(body.trim().parse().unwrap_or(0)));
            respond(&mut stream, "204 No Content", html, b"", &[])
        }
        _ => respond(&mut stream, "404 Not Found", html, b"not found", &[]),
    }
}

fn respond(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    headers: &[(&str, &str)],
) -> std::io::Result<()> {
    let mut head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n",
        body.len()
    );
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

/// A page that arrives over 30 seconds, a line per second: the stop button
/// has something to stop.
fn slow(stream: &mut TcpStream) -> std::io::Result<()> {
    stream.write_all(
        b"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
    )?;
    stream.write_all(
        b"<!doctype html><meta charset=\"utf-8\"><title>A slow page</title>\
          <body style=\"font: 16px/1.5 system-ui; margin: 32px\"><h1>A slow page</h1>\
          <p>One line a second for 30 seconds.</p>",
    )?;
    stream.write_all(&[b' '; 2048])?;
    stream.flush()?;
    for second in 1..=30 {
        thread::sleep(Duration::from_secs(1));
        stream.write_all(format!("<p>{second} s</p>\n").as_bytes())?;
        stream.flush()?;
    }
    stream.write_all(b"<p>Done.</p></body>")?;
    stream.flush()
}

fn parse_check(body: &str) -> Option<Check> {
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    Some(Check {
        name: value["name"].as_str()?.to_owned(),
        blocked: value["blocked"].as_bool(),
        detail: value["detail"].as_str().unwrap_or_default().to_owned(),
    })
}
