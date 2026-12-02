//! What the address field opens: an address or a search.
//!
//! Rules, in order (the table in the tests is the reference):
//!
//! 1. Spaces and control characters around the text are ignored, as the
//!    URL parser ignores them; tabs and line breaks are removed inside an
//!    address (a URL pasted over several lines) and become spaces in a
//!    search. Empty text opens nothing; text over [`MAX_INPUT`] bytes is
//!    refused.
//! 2. `?` first: always a search for the rest.
//! 3. `javascript:`, `vbscript:` and `hune:` are refused, in any case:
//!    the address field never runs script nor opens Hune's own pages.
//! 4. An explicit `http:` or `https:` URL with a host opens as typed.
//!    `file:` and `data:` URLs open only when typed (or pasted) with their
//!    scheme, never guessed; pages cannot open them (`nav::page_may_open`).
//!    `about:blank` opens; other schemes are searched.
//! 5. A Windows path (`C:\…`, `C:/…`) opens as a `file:` URL. A `file:`
//!    URL with a host other than `localhost`, or a UNC path
//!    (`\\server\share`), is refused: opening it would make Windows log in
//!    to that server over SMB and send it the user's NTLM credentials.
//! 6. Without a scheme: `localhost`, IPv4 and IPv6 addresses (`[::1]`, or
//!    bare) open over `http:`; a host with a dot and a top-level domain of
//!    letters (or IDN) opens over `https:`, or `http:` with an explicit port
//!    or a `.local` / `.localhost` name. A single word (`intranet`) is a
//!    search, unless a port or a path follows it (`intranet/`,
//!    `router:8080`). `user@host` is a search (an email address), as is
//!    anything with a space or a known file extension (`index.html`).
//! 7. Everything else is a search with [`SEARCH_ENGINE`]. DuckDuckGo
//!    resolves bangs (`!w dune`) itself.

use std::net::{Ipv4Addr, Ipv6Addr};
use std::str::FromStr;

use url::{Host, Url};

/// A search engine: the text goes in the query parameter `parameter` of
/// `url`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SearchEngine {
    /// The name `config.toml` uses (`search = "duckduckgo"`).
    pub id: &'static str,
    pub name: &'static str,
    pub url: &'static str,
    pub parameter: &'static str,
}

/// The default search engine.
pub const SEARCH_ENGINE: SearchEngine = SearchEngine {
    id: "duckduckgo",
    name: "DuckDuckGo",
    url: "https://duckduckgo.com/",
    parameter: "q",
};

/// The search engines the setting offers, the default first.
pub const SEARCH_ENGINES: &[SearchEngine] = &[
    SEARCH_ENGINE,
    SearchEngine {
        id: "brave",
        name: "Brave Search",
        url: "https://search.brave.com/search",
        parameter: "q",
    },
    SearchEngine {
        id: "startpage",
        name: "Startpage",
        url: "https://www.startpage.com/do/search",
        parameter: "query",
    },
    SearchEngine {
        id: "ecosia",
        name: "Ecosia",
        url: "https://www.ecosia.org/search",
        parameter: "q",
    },
    SearchEngine {
        id: "qwant",
        name: "Qwant",
        url: "https://www.qwant.com/",
        parameter: "q",
    },
    SearchEngine {
        id: "google",
        name: "Google",
        url: "https://www.google.com/search",
        parameter: "q",
    },
    SearchEngine {
        id: "bing",
        name: "Bing",
        url: "https://www.bing.com/search",
        parameter: "q",
    },
];

/// The search engine named `id` in [`SEARCH_ENGINES`].
pub fn search_engine(id: &str) -> Option<&'static SearchEngine> {
    SEARCH_ENGINES.iter().find(|engine| engine.id == id)
}

/// What the address field resolved to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Resolved {
    /// The text was an address.
    Address(Url),
    /// The text was a search; the URL is the search engine's results page.
    Search(Url),
}

impl Resolved {
    pub fn url(&self) -> &Url {
        match self {
            Resolved::Address(url) | Resolved::Search(url) => url,
        }
    }
}

/// Why the address field opens nothing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Refused {
    Empty,
    /// A scheme the address field never opens (`javascript`, `hune`).
    Scheme(String),
    /// More than [`MAX_INPUT`] bytes.
    TooLong,
    /// A `file:` URL on another machine (a UNC path).
    RemoteFile,
    /// Pasted text that is no address and too long to be a search
    /// ([`resolve_pasted`]).
    NotAnAddress,
}

/// Most bytes of text the address field resolves: the most a URL may
/// carry to the chrome (`nav::MAX_URL`).
pub const MAX_INPUT: usize = crate::nav::MAX_URL;
/// Pasted text with more lines or bytes than these is not searched: it is
/// a paragraph, not a query, and would go to the search engine whole.
pub const MAX_PASTED_LINES: usize = 3;
pub const MAX_PASTED_SEARCH: usize = 500;

/// Schemes never opened from the address field.
const REFUSED_SCHEMES: &[&str] = &["javascript", "vbscript", "hune"];

/// Endings that look like a top-level domain but are file names
/// (`index.html`): a search unless a scheme, port or path says otherwise.
/// Only names that are not top-level domains.
const FILE_EXTENSIONS: &[&str] = &[
    "css", "csv", "dll", "exe", "gif", "htm", "html", "ini", "jpeg", "jpg", "js", "json", "log",
    "mjs", "pdf", "png", "svg", "toml", "txt", "xml", "yaml", "yml",
];

/// Resolves the text of the address field with the default search engine.
pub fn resolve(input: &str) -> Result<Resolved, Refused> {
    resolve_with(input, &SEARCH_ENGINE)
}

/// Resolves text pasted with "paste and go": as typed text, except that a
/// paragraph (more than [`MAX_PASTED_LINES`] lines or [`MAX_PASTED_SEARCH`]
/// bytes) opens only if it is an address, never as a search.
pub fn resolve_pasted(input: &str) -> Result<Resolved, Refused> {
    resolve_pasted_with(input, &SEARCH_ENGINE)
}

pub fn resolve_pasted_with(input: &str, engine: &SearchEngine) -> Result<Resolved, Refused> {
    let resolved = resolve_with(input, engine)?;
    let lines = input.trim().lines().count();
    let long = lines > MAX_PASTED_LINES || input.trim().len() > MAX_PASTED_SEARCH;
    match resolved {
        Resolved::Search(_) if long => Err(Refused::NotAnAddress),
        resolved => Ok(resolved),
    }
}

pub fn resolve_with(input: &str, engine: &SearchEngine) -> Result<Resolved, Refused> {
    if input.len() > MAX_INPUT {
        return Err(Refused::TooLong);
    }
    let text = input.trim_matches(|c: char| c.is_whitespace() || c.is_control());
    if let Some(query) = text.strip_prefix('?') {
        return search(query, engine);
    }
    if text.is_empty() {
        return Err(Refused::Empty);
    }
    // Tabs and line breaks are dropped, as the URL parser does, with the
    // indentation of a URL pasted over several lines.
    let compact: String = text
        .split(['\n', '\r'])
        .map(str::trim)
        .collect::<String>()
        .replace('\t', "");
    let compact = compact.trim();
    if let Some(scheme) = scheme(compact) {
        let lower = scheme.to_ascii_lowercase();
        if REFUSED_SCHEMES.contains(&lower.as_str()) {
            return Err(Refused::Scheme(lower));
        }
    }
    match address(compact) {
        Some(url) if remote_file(&url) => Err(Refused::RemoteFile),
        Some(url) => Ok(Resolved::Address(url)),
        None => search(text, engine),
    }
}

/// A `file:` URL on another machine. The URL parser already turns
/// `file://localhost/` into `file:///`.
fn remote_file(url: &Url) -> bool {
    url.scheme() == "file" && url.host_str().is_some_and(|host| !host.is_empty())
}

fn search(query: &str, engine: &SearchEngine) -> Result<Resolved, Refused> {
    let query = query.split_whitespace().collect::<Vec<_>>().join(" ");
    if query.is_empty() {
        return Err(Refused::Empty);
    }
    let mut url = Url::parse(engine.url).map_err(|_| Refused::Empty)?;
    url.query_pairs_mut().append_pair(engine.parameter, &query);
    Ok(Resolved::Search(url))
}

/// The scheme of `text` if it starts with one (`name:`), as the URL parser
/// reads it.
fn scheme(text: &str) -> Option<&str> {
    let (scheme, _) = text.split_once(':')?;
    let mut chars = scheme.chars();
    let first = chars.next()?;
    (first.is_ascii_alphabetic()
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')))
    .then_some(scheme)
}

fn address(text: &str) -> Option<Url> {
    if let Some(url) = windows_path(text) {
        return Some(url);
    }
    if let Ok(ip) = Ipv6Addr::from_str(text) {
        return Url::parse(&format!("http://[{ip}]/")).ok();
    }
    if let Some(scheme) = scheme(text) {
        let rest = &text[scheme.len() + 1..];
        // `localhost:3000`, `example.com:8080/x`: a host and a port.
        if !rest.starts_with(|c: char| c.is_ascii_digit()) {
            return with_scheme(&scheme.to_ascii_lowercase(), text);
        }
    }
    if text.contains(char::is_whitespace) {
        return None;
    }
    without_scheme(text)
}

fn with_scheme(scheme: &str, text: &str) -> Option<Url> {
    match scheme {
        "http" | "https" => {
            let url = Url::parse(text).ok()?;
            url.host_str()
                .is_some_and(|host| !host.is_empty())
                .then_some(url)
        }
        "file" | "data" => Url::parse(text).ok(),
        "about" => text
            .eq_ignore_ascii_case("about:blank")
            .then(|| Url::parse("about:blank").ok())
            .flatten(),
        _ => None,
    }
}

/// `C:\dir\page.html`, `C:/dir/page.html`, `\\server\share\page.html`.
fn windows_path(text: &str) -> Option<Url> {
    let bytes = text.as_bytes();
    let drive = bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && matches!(bytes[2], b'\\' | b'/');
    let path = text.replace('\\', "/");
    if drive {
        Url::parse(&format!("file:///{path}")).ok()
    } else if text.starts_with("\\\\") {
        Url::parse(&format!("file:{path}"))
            .ok()
            .filter(|url| url.host_str().is_some())
    } else {
        None
    }
}

fn without_scheme(text: &str) -> Option<Url> {
    let end = text.find(['/', '?', '#']).unwrap_or(text.len());
    let (authority, rest) = text.split_at(end);
    if authority.is_empty() || authority.contains('@') {
        return None;
    }
    let (host, port) = split_port(authority)?;
    let has_port = port.is_some();
    let has_path = !rest.is_empty();

    if host.starts_with('[') {
        let ip = host.strip_prefix('[')?.strip_suffix(']')?;
        Ipv6Addr::from_str(ip).ok()?;
        return Url::parse(&format!("http://{text}")).ok();
    }
    if Ipv4Addr::from_str(host).is_ok() {
        return Url::parse(&format!("http://{text}")).ok();
    }
    let url = Url::parse(&format!("http://{text}")).ok()?;
    let Some(Host::Domain(domain)) = url.host() else {
        return None;
    };
    let domain = domain.trim_end_matches('.');
    let local =
        domain == "localhost" || domain.ends_with(".localhost") || domain.ends_with(".local");
    if local {
        return Some(url);
    }
    let Some((_, tld)) = domain.rsplit_once('.') else {
        // One word: a search, unless a port or a path makes it an address.
        return (has_port || has_path).then_some(url);
    };
    if domain.split('.').any(str::is_empty) {
        return None;
    }
    let tld_ok =
        tld.starts_with("xn--") || (tld.len() >= 2 && tld.bytes().all(|b| b.is_ascii_alphabetic()));
    if !tld_ok {
        return None;
    }
    if FILE_EXTENSIONS.contains(&tld) && !has_port && !has_path {
        return None;
    }
    if has_port {
        return Some(url);
    }
    Url::parse(&format!("https://{text}")).ok()
}

/// Splits `host:port`; the port must be digits. `None` if malformed.
fn split_port(authority: &str) -> Option<(&str, Option<&str>)> {
    let (host, port) = if authority.starts_with('[') {
        let close = authority.find(']')?;
        let (host, rest) = authority.split_at(close + 1);
        match rest.strip_prefix(':') {
            Some(port) => (host, Some(port)),
            None if rest.is_empty() => (host, None),
            None => return None,
        }
    } else {
        match authority.split_once(':') {
            Some((host, port)) => (host, Some(port)),
            None => (authority, None),
        }
    };
    if host.is_empty() {
        return None;
    }
    match port {
        Some(port) if port.is_empty() || !port.bytes().all(|b| b.is_ascii_digit()) => None,
        _ => Some((host, port)),
    }
}

/// Query parameters that only track the click, removed by "copy clean URL".
const TRACKING_PARAMETERS: &[&str] = &[
    "fbclid",
    "gclid",
    "gclsrc",
    "dclid",
    "gbraid",
    "wbraid",
    "msclkid",
    "yclid",
    "twclid",
    "ttclid",
    "igshid",
    "mc_cid",
    "mc_eid",
    "_hsenc",
    "_hsmi",
    "mkt_tok",
    "oly_anon_id",
    "oly_enc_id",
    "vero_id",
    "_openstat",
];

/// Hosts whose `si` parameter is a share tracker.
const SI_HOSTS: &[&str] = &["youtube.com", "youtu.be", "open.spotify.com"];

/// `url` without its tracking parameters (`utm_*`, `fbclid`, …). Other
/// parameters keep their order and encoding; the fragment stays.
pub fn clean_url(url: &Url) -> Url {
    let Some(query) = url.query() else {
        return url.clone();
    };
    let host = url.host_str().unwrap_or_default();
    let host = host.strip_prefix("www.").unwrap_or(host);
    let si_tracks = SI_HOSTS
        .iter()
        .any(|known| host == *known || host.ends_with(&format!(".{known}")));
    let kept: Vec<&str> = query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .filter(|pair| {
            let name = pair
                .split('=')
                .next()
                .unwrap_or_default()
                .to_ascii_lowercase();
            !(name.starts_with("utm_")
                || TRACKING_PARAMETERS.contains(&name.as_str())
                || (si_tracks && name == "si"))
        })
        .collect();
    let mut clean = url.clone();
    if kept.is_empty() {
        clean.set_query(None);
    } else {
        clean.set_query(Some(&kept.join("&")));
    }
    clean
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Debug)]
    enum Want {
        Address(&'static str),
        Search(&'static str),
        Blocked,
        Nothing,
        Remote,
    }
    use Want::*;

    fn ddg(query: &str) -> String {
        let mut url = Url::parse(SEARCH_ENGINE.url).unwrap();
        url.query_pairs_mut().append_pair("q", query);
        url.to_string()
    }

    /// The reference table of the address field.
    const TABLE: &[(&str, Want)] = &[
        // Scheme-less hosts.
        ("servo.org", Address("https://servo.org/")),
        ("  servo.org  ", Address("https://servo.org/")),
        (
            "www.example.com/a/b?c=d#e",
            Address("https://www.example.com/a/b?c=d#e"),
        ),
        ("sub.example.co.uk", Address("https://sub.example.co.uk/")),
        ("Example.COM", Address("https://example.com/")),
        ("example.com.", Address("https://example.com./")),
        ("example.com:8080", Address("http://example.com:8080/")),
        ("bücher.de", Address("https://xn--bcher-kva.de/")),
        ("例え.テスト", Address("https://xn--r8jz45g.xn--zckzah/")),
        // localhost and local names.
        ("localhost", Address("http://localhost/")),
        ("localhost:3000", Address("http://localhost:3000/")),
        (
            "localhost:3000/app?x=1",
            Address("http://localhost:3000/app?x=1"),
        ),
        ("app.localhost", Address("http://app.localhost/")),
        ("printer.local", Address("http://printer.local/")),
        // IP addresses.
        ("127.0.0.1", Address("http://127.0.0.1/")),
        (
            "192.168.1.1:8080/admin",
            Address("http://192.168.1.1:8080/admin"),
        ),
        ("[::1]", Address("http://[::1]/")),
        ("[::1]:8080/x", Address("http://[::1]:8080/x")),
        ("::1", Address("http://[::1]/")),
        ("fe80::1", Address("http://[fe80::1]/")),
        // Explicit schemes.
        ("https://servo.org", Address("https://servo.org/")),
        ("HTTP://Servo.org/Path", Address("http://servo.org/Path")),
        (
            "https://example.com/a b",
            Address("https://example.com/a%20b"),
        ),
        ("http://localhost:8000", Address("http://localhost:8000/")),
        (
            "file:///C:/Users/page.html",
            Address("file:///C:/Users/page.html"),
        ),
        ("data:text/html,<p>hi", Address("data:text/html,<p>hi")),
        ("about:blank", Address("about:blank")),
        // Windows paths.
        (
            r"C:\Users\me\page.html",
            Address("file:///C:/Users/me/page.html"),
        ),
        (
            "c:/My Files/a.html",
            Address("file:///c:/My%20Files/a.html"),
        ),
        ("file://localhost/C:/a.html", Address("file:///C:/a.html")),
        (r"\\server\share\a.html", Remote),
        ("file://server/share/a.html", Remote),
        ("FILE://203.0.113.9/x", Remote),
        // A URL pasted over two lines.
        (
            "https://example.com/very/\n  long/path",
            Address("https://example.com/very/long/path"),
        ),
        // Intranet single words: a search unless a port or a path says otherwise.
        ("intranet", Search("intranet")),
        ("router/", Address("http://router/")),
        ("router:8080", Address("http://router:8080/")),
        // Searches.
        ("rust servo embedding", Search("rust servo embedding")),
        ("what is 2.5", Search("what is 2.5")),
        ("3.14", Search("3.14")),
        ("index.html", Search("index.html")),
        ("node.js", Search("node.js")),
        ("me@example.com", Search("me@example.com")),
        ("user:pass@example.com", Search("user:pass@example.com")),
        ("?servo.org", Search("servo.org")),
        ("?  two  words ", Search("two words")),
        ("!w dune", Search("!w dune")),
        ("c++: a tour", Search("c++: a tour")),
        ("mailto:me@example.com", Search("mailto:me@example.com")),
        ("ftp://example.com", Search("ftp://example.com")),
        ("chrome://settings", Search("chrome://settings")),
        ("about:config", Search("about:config")),
        ("https://", Search("https://")),
        ("example..com", Search("example..com")),
        ("localhost:99999", Search("localhost:99999")),
        ("first line\nsecond line", Search("first line second line")),
        // Refused.
        ("javascript:alert(1)", Blocked),
        ("JavaScript:alert(1)", Blocked),
        ("  javascript:void(0)", Blocked),
        ("java\nscript:alert(1)", Blocked),
        ("java\tscript:alert(1)", Blocked),
        ("vbscript:msgbox", Blocked),
        ("hune://chrome/window.html", Blocked),
        ("HUNE://ipc/v1/close", Blocked),
        // Nothing.
        ("", Nothing),
        ("   ", Nothing),
        ("?", Nothing),
        ("?   ", Nothing),
        // Obfuscations: refused, or a harmless search.
        ("\u{1}javascript:alert(1)", Blocked),
        ("\u{a0}javascript:x", Blocked),
        ("\u{0}\u{1f} JavaScript:x", Blocked),
        ("%6aavascript:x", Search("%6aavascript:x")),
        ("\u{ff4a}avascript:x", Search("\u{ff4a}avascript:x")),
        ("?javascript:x", Search("javascript:x")),
        ("java script:x", Search("java script:x")),
    ];

    #[test]
    fn resolution_table() {
        assert!(TABLE.len() >= 30);
        for (input, want) in TABLE {
            let got = resolve(input);
            let ok = match (want, &got) {
                (Address(url), Ok(Resolved::Address(got))) => got.as_str() == *url,
                (Search(query), Ok(Resolved::Search(got))) => got.as_str() == ddg(query),
                (Blocked, Err(Refused::Scheme(_))) => true,
                (Nothing, Err(Refused::Empty)) => true,
                (Remote, Err(Refused::RemoteFile)) => true,
                _ => false,
            };
            assert!(ok, "{input:?}: want {want:?}, got {got:?}");
        }
    }

    #[test]
    fn huge_input_is_refused() {
        assert_eq!(resolve(&"a".repeat(MAX_INPUT + 1)), Err(Refused::TooLong));
        assert!(matches!(
            resolve(&"a".repeat(MAX_INPUT)),
            Ok(Resolved::Search(_))
        ));
        let url = format!("https://example.com/{}", "a".repeat(MAX_INPUT));
        assert_eq!(resolve(&url), Err(Refused::TooLong));
    }

    #[test]
    fn pasted_paragraphs_are_not_searched() {
        assert!(matches!(
            resolve_pasted("rust servo"),
            Ok(Resolved::Search(_))
        ));
        assert_eq!(
            resolve_pasted("one\ntwo\nthree\nfour"),
            Err(Refused::NotAnAddress)
        );
        assert_eq!(
            resolve_pasted(&"word ".repeat(120)),
            Err(Refused::NotAnAddress)
        );
        // A long URL over several lines still opens.
        let url = format!("https://example.com/{}", "a/\n".repeat(200));
        assert!(matches!(resolve_pasted(&url), Ok(Resolved::Address(_))));
        assert_eq!(
            resolve_pasted(&"a".repeat(MAX_INPUT + 1)),
            Err(Refused::TooLong)
        );
        assert_eq!(
            resolve_pasted("javascript:alert(1)"),
            Err(Refused::Scheme("javascript".into()))
        );
        assert_eq!(resolve_pasted(r"\\server\share"), Err(Refused::RemoteFile));
    }

    #[test]
    fn searches_use_the_engine_and_encode_the_text() {
        let Ok(Resolved::Search(url)) = resolve("a&b=c #d") else {
            panic!()
        };
        assert_eq!(url.as_str(), "https://duckduckgo.com/?q=a%26b%3Dc+%23d");
        let other = SearchEngine {
            id: "example",
            name: "Example",
            url: "https://search.example/find",
            parameter: "s",
        };
        assert_eq!(
            resolve_with("dunes", &other).unwrap().url().as_str(),
            "https://search.example/find?s=dunes"
        );
    }

    #[test]
    fn every_search_engine_searches_over_https() {
        for (n, engine) in SEARCH_ENGINES.iter().enumerate() {
            assert_eq!(search_engine(engine.id), Some(engine));
            assert!(SEARCH_ENGINES[..n].iter().all(|e| e.id != engine.id));
            let Ok(Resolved::Search(url)) = resolve_with("dune sea", engine) else {
                panic!("{} does not search", engine.id)
            };
            assert_eq!(url.scheme(), "https");
            assert!(
                url.as_str()
                    .ends_with(&format!("{}=dune+sea", engine.parameter))
            );
        }
        assert_eq!(search_engine("altavista"), None);
        assert_eq!(SEARCH_ENGINES[0], SEARCH_ENGINE);
    }

    #[test]
    fn refused_schemes_are_named() {
        assert_eq!(
            resolve("JAVASCRIPT:x"),
            Err(Refused::Scheme("javascript".into()))
        );
        assert_eq!(resolve("hune:x"), Err(Refused::Scheme("hune".into())));
    }

    #[test]
    fn clean_urls_lose_trackers_only() {
        let clean = |url: &str| clean_url(&Url::parse(url).unwrap()).to_string();
        assert_eq!(
            clean("https://example.com/a?utm_source=x&id=7&UTM_Medium=y&fbclid=z#top"),
            "https://example.com/a?id=7#top"
        );
        assert_eq!(
            clean("https://example.com/?gclid=1&utm_campaign=2"),
            "https://example.com/"
        );
        assert_eq!(
            clean("https://example.com/?q=a%26b&page=2"),
            "https://example.com/?q=a%26b&page=2"
        );
        assert_eq!(
            clean("https://www.youtube.com/watch?v=abc&si=track"),
            "https://www.youtube.com/watch?v=abc"
        );
        assert_eq!(
            clean("https://example.com/?si=keep"),
            "https://example.com/?si=keep"
        );
        assert_eq!(clean("https://example.com/p"), "https://example.com/p");
    }
}
