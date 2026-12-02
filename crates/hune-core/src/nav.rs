//! The state of the page the chrome shows: URL, title, load, history,
//! favicon, link hover text and a simple security state. The engine reports
//! [`Change`]s; [`Navigation`] keeps the state and tells the chrome what
//! changed, as [`Event`]s, once per frame.

use serde::Serialize;
use url::Url;

use crate::ipc::Event;

/// Most characters of a title or a hover text sent to the chrome.
pub const MAX_TEXT: usize = 1024;
/// Most bytes of a URL sent to the chrome (a `data:` URL can be megabytes).
pub const MAX_URL: usize = 16 * 1024;

/// How far the page has loaded, from Servo's load status.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Load {
    /// Nothing loaded yet.
    #[default]
    Idle,
    /// A load started (or the user asked for one): no document yet.
    Started,
    /// The new document's `<head>` is parsed.
    HeadParsed,
    /// The document and its subresources have loaded.
    Complete,
    /// The load was stopped, by the user or by the page.
    Stopped,
}

impl Load {
    pub fn loading(self) -> bool {
        matches!(self, Load::Started | Load::HeadParsed)
    }
}

/// What the address field says about the connection, from the scheme only.
/// Certificate errors are Servo's error page; mixed content is not tracked.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Security {
    /// `https:`.
    Secure,
    /// `http:`.
    Insecure,
    /// `file:`.
    Local,
    /// `about:`, `data:`, nothing loaded.
    #[default]
    Other,
}

impl Security {
    pub fn of(url: &Url) -> Self {
        match url.scheme() {
            "https" | "wss" => Security::Secure,
            "http" | "ws" => Security::Insecure,
            "file" => Security::Local,
            _ => Security::Other,
        }
    }
}

/// A change the engine reports for the content webview.
#[derive(Clone, Debug, PartialEq)]
pub enum Change {
    Url(Url),
    Title(Option<String>),
    Load(Load),
    /// The session history: its entries and the current one.
    History {
        entries: Vec<Url>,
        current: usize,
    },
    /// The favicon as a `data:image/png` URL, already size-limited.
    Favicon(Option<String>),
    /// The text to show for the link under the pointer.
    Status(Option<String>),
}

/// The page as the chrome shows it, sent whole on each change (event
/// `page`).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageState {
    /// The full URL (cut at [`MAX_URL`]), for the focused address field.
    pub url: String,
    /// The URL as shown in the address field at rest.
    pub address: String,
    /// The title, or the host when the page has none.
    pub title: String,
    pub load: Load,
    pub can_go_back: bool,
    pub can_go_forward: bool,
    pub security: Security,
    /// No page committed yet, or `about:blank`: the chrome shows the new
    /// tab's empty state. A load the user started does not count until its
    /// page commits.
    pub blank: bool,
}

impl Default for PageState {
    fn default() -> Self {
        Self {
            url: String::new(),
            address: String::new(),
            title: String::new(),
            load: Load::default(),
            can_go_back: false,
            can_go_forward: false,
            security: Security::default(),
            blank: true,
        }
    }
}

/// Whether `url`, the committed URL of a tab, is an empty tab.
pub fn is_blank(url: Option<&Url>) -> bool {
    url.is_none_or(|url| url.as_str() == "about:blank")
}

#[derive(Debug, Default)]
pub struct Navigation {
    url: Option<Url>,
    /// Where the user asked to go, shown until the page's URL changes.
    pending: Option<Url>,
    /// The user started a load and the engine has said nothing since: no
    /// response yet, nothing Hune can stop.
    awaiting: bool,
    page_title: Option<String>,
    state: PageState,
    favicon: Option<String>,
    /// The session history as Servo last reported it.
    entries: Vec<Url>,
    current: usize,
    status: Option<String>,
    page_dirty: bool,
    favicon_dirty: bool,
    status_dirty: bool,
}

impl Navigation {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn state(&self) -> &PageState {
        &self.state
    }

    pub fn url(&self) -> Option<&Url> {
        self.url.as_ref()
    }

    /// The tab shows no page (see [`PageState::blank`]).
    pub fn blank(&self) -> bool {
        self.state.blank
    }

    pub fn loading(&self) -> bool {
        self.state.load.loading()
    }

    pub fn apply(&mut self, change: Change) {
        match change {
            Change::Url(url) => {
                self.awaiting = false;
                if self.url.as_ref() != Some(&url) || self.pending.is_some() {
                    self.url = Some(url);
                    self.pending = None;
                    self.refresh();
                }
            }
            Change::Title(title) => {
                if self.page_title != title {
                    self.page_title = title;
                    self.refresh();
                }
            }
            Change::Load(load) => {
                // A new document: the old favicon goes (Servo keeps the last
                // one and never clears it).
                if load == Load::Started {
                    self.set_favicon(None);
                }
                self.awaiting = false;
                self.set_load(load);
            }
            Change::History { entries, current } => self.set_history(entries, current),
            Change::Favicon(favicon) => self.set_favicon(favicon),
            Change::Status(status) => {
                let status = status
                    .map(|text| clip(text.trim(), MAX_TEXT))
                    .filter(|text| !text.is_empty());
                if self.status != status {
                    self.status = status;
                    self.status_dirty = true;
                }
            }
        }
    }

    /// The user asked for a load (address, reload): show it as started
    /// before the engine says so. Servo reports nothing until the new
    /// document exists, and nothing at all for the start of a reload. Not
    /// for back and forward: Servo may show a page it kept alive, with no
    /// load at all. The favicon stays: the page shown is still the old one
    /// until the new document starts.
    pub fn user_started(&mut self) {
        self.awaiting = true;
        self.set_load(Load::Started);
    }

    /// The user opened `url` from the address field: shown there, with its
    /// security, until the page's URL changes (the response can take
    /// seconds; the old page stays meanwhile).
    pub fn user_opened(&mut self, url: Url) {
        self.pending = Some(url);
        self.refresh();
        self.user_started();
    }

    /// Whether stop can act: a document is loading. Before the response of
    /// a load the user started, Servo 0.8.0 has nothing to stop (its
    /// `window.stop()` does not cancel a pending navigation), and stopping
    /// the old page would abort its own fetches: the load goes on and shows
    /// as such.
    pub fn stoppable(&self) -> bool {
        self.loading() && !self.awaiting
    }

    /// The user stopped the load.
    pub fn user_stopped(&mut self) {
        if self.stoppable() {
            self.set_load(Load::Stopped);
        }
    }

    /// The events for what changed since the last call.
    pub fn take_events(&mut self) -> Vec<Event> {
        let mut events = Vec::new();
        if std::mem::take(&mut self.page_dirty) {
            events.push(Event::Page(self.state.clone()));
        }
        if std::mem::take(&mut self.favicon_dirty) {
            events.push(Event::Favicon {
                url: self.favicon.clone(),
            });
        }
        if std::mem::take(&mut self.status_dirty) {
            events.push(Event::Status {
                text: self.status.clone(),
            });
        }
        events
    }

    /// Everything, for a chrome page that just loaded.
    pub fn all_events(&mut self) -> Vec<Event> {
        self.page_dirty = true;
        self.favicon_dirty = true;
        self.status_dirty = true;
        self.take_events()
    }

    fn set_load(&mut self, load: Load) {
        if self.state.load != load {
            self.state.load = load;
            self.page_dirty = true;
        }
    }

    fn set_favicon(&mut self, favicon: Option<String>) {
        if self.favicon != favicon {
            self.favicon = favicon;
            self.favicon_dirty = true;
        }
    }

    /// A traversal keeps the entries and moves the current one. Back or
    /// forward to a page Servo kept alive comes with no load status, and
    /// Servo sends that page's favicon again if it has one: drop the one
    /// shown. A new page or `pushState` changes the entries: the favicon
    /// stays (a new document's start already dropped it).
    fn set_history(&mut self, entries: Vec<Url>, current: usize) {
        if entries == self.entries && current != self.current {
            self.set_favicon(None);
        }
        self.entries = entries;
        self.current = current;
        let back = current > 0;
        let forward = current + 1 < self.entries.len();
        if (self.state.can_go_back, self.state.can_go_forward) != (back, forward) {
            self.state.can_go_back = back;
            self.state.can_go_forward = forward;
            self.page_dirty = true;
        }
    }

    fn refresh(&mut self) {
        let (url, address, security) = match self.pending.as_ref().or(self.url.as_ref()) {
            Some(url) => (
                clip_url(url.as_str()),
                clip_url(&address(url)),
                Security::of(url),
            ),
            None => Default::default(),
        };
        self.state.url = url;
        self.state.address = address;
        self.state.security = security;
        self.state.title = title(self.page_title.as_deref(), self.url.as_ref());
        self.state.blank = is_blank(self.url.as_ref());
        self.page_dirty = true;
    }
}

/// Whether a content page may open `target` in the window itself (a link,
/// `location`, a form). `data:` never (a page could dress a phishing page
/// in it); `file:` only from a `file:` page. The address field can open
/// both (`omnibox`), and the engine's own loads do not come here.
pub fn page_may_open(current: Option<&Url>, target: &Url) -> bool {
    match target.scheme() {
        "data" => false,
        // Never on another machine: Windows would send it NTLM credentials.
        "file" => {
            current.is_some_and(|url| url.scheme() == "file")
                && target.host_str().is_none_or(str::is_empty)
        }
        _ => true,
    }
}

/// The URL in the address field at rest: no `https://`, no lone `/`.
/// `http:` keeps its scheme, so an insecure page reads as one.
pub fn address(url: &Url) -> String {
    let text = url.as_str();
    let text = if url.scheme() == "https" {
        text.strip_prefix("https://").unwrap_or(text)
    } else {
        text
    };
    let root = url.path() == "/" && url.query().is_none() && url.fragment().is_none();
    match text.strip_suffix('/') {
        Some(trimmed) if root && url.has_host() => trimmed.to_owned(),
        _ => text.to_owned(),
    }
}

/// The title to show: the page's own, whitespace collapsed, or a name made
/// from the URL.
pub fn title(page_title: Option<&str>, url: Option<&Url>) -> String {
    let own = page_title
        .map(|title| title.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|title| !title.is_empty());
    if let Some(own) = own {
        return clip(&own, MAX_TEXT);
    }
    let Some(url) = url else {
        return String::new();
    };
    let name = match url.host_str() {
        Some(host) if !host.is_empty() => host.strip_prefix("www.").unwrap_or(host).to_owned(),
        _ if url.scheme() == "file" => url
            .path_segments()
            .and_then(|mut segments| segments.rfind(|s| !s.is_empty()))
            .map(|name| {
                percent_encoding::percent_decode_str(name)
                    .decode_utf8_lossy()
                    .into_owned()
            })
            .unwrap_or_else(|| url.as_str().to_owned()),
        _ => format!("{}:", url.scheme()),
    };
    clip(&name, MAX_TEXT)
}

/// At most `max` characters, with an ellipsis when cut.
fn clip(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text.to_owned(),
    }
}

/// At most [`MAX_URL`] bytes, cut on a character boundary.
fn clip_url(text: &str) -> String {
    if text.len() <= MAX_URL {
        return text.to_owned();
    }
    let mut end = MAX_URL;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &text[..end])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    fn page(events: &[Event]) -> Option<&PageState> {
        events.iter().find_map(|event| match event {
            Event::Page(state) => Some(state),
            _ => None,
        })
    }

    #[test]
    fn a_load_from_start_to_end() {
        let mut nav = Navigation::new();
        assert!(nav.take_events().is_empty());

        nav.user_started();
        let events = nav.take_events();
        assert_eq!(page(&events).unwrap().load, Load::Started);
        assert!(nav.loading());

        nav.apply(Change::Url(url("https://www.servo.org/")));
        nav.apply(Change::History {
            entries: vec![url("about:blank"), url("https://www.servo.org/")],
            current: 1,
        });
        nav.apply(Change::Load(Load::Started));
        nav.apply(Change::Load(Load::HeadParsed));
        nav.apply(Change::Title(Some("  Servo,\n the   engine ".into())));
        let events = nav.take_events();
        assert_eq!(events.len(), 1, "one page event per frame: {events:?}");
        let state = page(&events).unwrap();
        assert_eq!(state.url, "https://www.servo.org/");
        assert_eq!(state.address, "www.servo.org");
        assert_eq!(state.title, "Servo, the engine");
        assert_eq!(state.load, Load::HeadParsed);
        assert!(state.can_go_back && !state.can_go_forward);
        assert_eq!(state.security, Security::Secure);

        nav.apply(Change::Load(Load::Complete));
        assert!(!nav.loading());
        assert_eq!(page(&nav.take_events()).unwrap().load, Load::Complete);
    }

    #[test]
    fn a_tab_is_blank_until_a_page_commits() {
        let mut nav = Navigation::new();
        assert!(nav.blank());
        nav.apply(Change::Url(url("about:blank")));
        assert!(nav.blank());

        nav.user_opened(url("https://servo.org/"));
        let events = nav.take_events();
        let state = page(&events).unwrap();
        assert!(state.blank, "typed, not committed yet");
        assert_eq!(state.url, "https://servo.org/");

        nav.apply(Change::Url(url("https://servo.org/")));
        assert!(!page(&nav.take_events()).unwrap().blank);
    }

    #[test]
    fn an_opened_address_shows_until_the_page_changes() {
        let mut nav = Navigation::new();
        nav.apply(Change::Url(url("https://old.example/")));
        nav.apply(Change::Load(Load::Complete));
        nav.take_events();

        nav.user_opened(url("http://new.example/"));
        let events = nav.take_events();
        let state = page(&events).unwrap();
        assert_eq!(state.url, "http://new.example/");
        assert_eq!(state.security, Security::Insecure);
        assert_eq!(state.load, Load::Started);
        assert_eq!(nav.url().unwrap().as_str(), "https://old.example/");

        nav.apply(Change::Url(url("http://new.example/")));
        assert_eq!(nav.url().unwrap().as_str(), "http://new.example/");
        assert_eq!(nav.state().url, "http://new.example/");

        // Stop before the response cannot stop anything: the load goes
        // on and shows as such.
        nav.take_events();
        nav.user_opened(url("https://slow.example/"));
        assert!(nav.loading() && !nav.stoppable());
        nav.user_stopped();
        assert_eq!(nav.state().load, Load::Started);
        assert_eq!(nav.state().url, "https://slow.example/");
        // Once the document starts, stop stops it.
        nav.apply(Change::Load(Load::Started));
        nav.apply(Change::Url(url("https://slow.example/")));
        assert!(nav.stoppable());
        nav.user_stopped();
        let events = nav.take_events();
        assert_eq!(page(&events).unwrap().load, Load::Stopped);
    }

    #[test]
    fn the_old_page_keeps_its_favicon_until_the_new_one_starts() {
        let mut nav = Navigation::new();
        nav.apply(Change::Favicon(Some("data:image/png;base64,QQ==".into())));
        nav.take_events();
        nav.user_opened(url("https://slow.example/"));
        nav.user_stopped();
        assert!(
            !nav.take_events()
                .iter()
                .any(|event| matches!(event, Event::Favicon { .. }))
        );
    }

    #[test]
    fn unchanged_values_send_nothing() {
        let mut nav = Navigation::new();
        nav.apply(Change::Url(url("http://example.com/")));
        nav.apply(Change::Title(None));
        nav.take_events();
        nav.apply(Change::Url(url("http://example.com/")));
        nav.apply(Change::Title(None));
        nav.apply(Change::Status(Some("  ".into())));
        assert!(nav.take_events().is_empty());
    }

    #[test]
    fn stop_only_stops_a_load() {
        let mut nav = Navigation::new();
        nav.apply(Change::Load(Load::Complete));
        nav.take_events();
        nav.user_stopped();
        assert!(nav.take_events().is_empty());
        nav.user_started();
        nav.apply(Change::Load(Load::HeadParsed));
        nav.user_stopped();
        assert_eq!(page(&nav.take_events()).unwrap().load, Load::Stopped);
        assert!(!nav.loading());
    }

    #[test]
    fn a_new_document_drops_the_old_favicon() {
        let mut nav = Navigation::new();
        nav.apply(Change::Favicon(Some("data:image/png;base64,AA==".into())));
        assert!(nav.take_events().contains(&Event::Favicon {
            url: Some("data:image/png;base64,AA==".into())
        }));
        nav.apply(Change::Load(Load::Complete));
        nav.apply(Change::Load(Load::Started));
        assert!(nav.take_events().contains(&Event::Favicon { url: None }));
    }

    #[test]
    fn back_and_forward_show_the_favicon_servo_sends_again() {
        let (a, b) = (url("https://a.example/"), url("https://b.example/"));
        let icon = Some("data:image/png;base64,QQ==".to_owned());
        let favicon = |nav: &mut Navigation| {
            nav.all_events().into_iter().find_map(|event| match event {
                Event::Favicon { url } => Some(url),
                _ => None,
            })
        };
        let history = |current: usize| Change::History {
            entries: vec![a.clone(), b.clone()],
            current,
        };
        let mut nav = Navigation::new();
        nav.apply(Change::Url(a.clone()));
        nav.apply(Change::History {
            entries: vec![a.clone()],
            current: 0,
        });
        nav.apply(Change::Favicon(icon.clone()));
        // A link to B, which has no favicon. Servo reports the history
        // change before or after the new document's start.
        nav.apply(Change::Url(b.clone()));
        nav.apply(history(1));
        nav.apply(Change::Load(Load::Started));
        nav.apply(Change::Load(Load::Complete));
        assert_eq!(favicon(&mut nav), Some(None));

        // Back to A, kept alive: no load status; Servo sends A's favicon.
        nav.apply(Change::Url(a.clone()));
        nav.apply(history(0));
        nav.apply(Change::Favicon(icon.clone()));
        assert_eq!(favicon(&mut nav), Some(icon.clone()));
        assert!(!nav.loading());
        assert!(nav.state().can_go_forward && !nav.state().can_go_back);

        // Forward to B: A's favicon does not stay.
        nav.apply(Change::Url(b.clone()));
        nav.apply(history(1));
        assert_eq!(favicon(&mut nav), Some(None));

        // pushState keeps the page's favicon.
        nav.apply(Change::Favicon(icon.clone()));
        let b2 = url("https://b.example/?page=2");
        nav.apply(Change::Url(b2.clone()));
        nav.apply(Change::History {
            entries: vec![a.clone(), b.clone(), b2],
            current: 2,
        });
        assert_eq!(favicon(&mut nav), Some(icon));
    }

    #[test]
    fn hover_text_and_everything_on_chrome_load() {
        let mut nav = Navigation::new();
        nav.apply(Change::Status(Some("https://example.com/next".into())));
        assert_eq!(
            nav.take_events(),
            [Event::Status {
                text: Some("https://example.com/next".into())
            }]
        );
        let all = nav.all_events();
        assert_eq!(all.len(), 3);
        assert!(nav.take_events().is_empty());
    }

    #[test]
    fn security_follows_the_scheme() {
        assert_eq!(Security::of(&url("https://a.example/")), Security::Secure);
        assert_eq!(Security::of(&url("http://a.example/")), Security::Insecure);
        assert_eq!(Security::of(&url("file:///C:/a.html")), Security::Local);
        assert_eq!(Security::of(&url("about:blank")), Security::Other);
        assert_eq!(Security::of(&url("data:,x")), Security::Other);
    }

    #[test]
    fn addresses_at_rest() {
        assert_eq!(address(&url("https://servo.org/")), "servo.org");
        assert_eq!(address(&url("https://servo.org/blog/")), "servo.org/blog/");
        assert_eq!(address(&url("https://servo.org/?q=1")), "servo.org/?q=1");
        assert_eq!(address(&url("http://servo.org/")), "http://servo.org");
        assert_eq!(address(&url("file:///C:/a.html")), "file:///C:/a.html");
        assert_eq!(address(&url("about:blank")), "about:blank");
    }

    #[test]
    fn titles_fall_back_to_the_address() {
        let t = |page_title: Option<&str>, u: &str| title(page_title, Some(&url(u)));
        assert_eq!(t(Some("Dunes"), "https://a.example/"), "Dunes");
        assert_eq!(t(Some(" \n "), "https://www.a.example/x"), "a.example");
        assert_eq!(
            t(None, "file:///C:/My%20Pages/page%201.html"),
            "page 1.html"
        );
        assert_eq!(t(None, "data:text/html,hi"), "data:");
        assert_eq!(title(None, None), "");
        let long = "x".repeat(MAX_TEXT + 10);
        assert_eq!(
            t(Some(&long), "https://a.example/").chars().count(),
            MAX_TEXT + 1
        );
    }

    #[test]
    fn long_urls_are_cut() {
        let mut nav = Navigation::new();
        let long = format!("data:text/plain,{}", "é".repeat(MAX_URL));
        nav.apply(Change::Url(url(&long)));
        let state = nav.state();
        assert!(state.url.len() <= MAX_URL + '…'.len_utf8());
        assert!(state.url.ends_with('…'));
    }

    #[test]
    fn pages_cannot_open_data_or_file_urls() {
        let web = url("https://example.com/");
        let local = url("file:///C:/a.html");
        assert!(!page_may_open(Some(&web), &url("data:text/html,x")));
        assert!(!page_may_open(Some(&local), &url("data:text/html,x")));
        assert!(!page_may_open(
            Some(&web),
            &url("file:///C:/Windows/win.ini")
        ));
        assert!(!page_may_open(None, &url("file:///C:/a.html")));
        assert!(page_may_open(Some(&local), &url("file:///C:/b.html")));
        assert!(!page_may_open(
            Some(&local),
            &url("file://server/share/a.html")
        ));
        assert!(page_may_open(Some(&web), &url("https://servo.org/")));
        assert!(page_may_open(Some(&local), &url("https://servo.org/")));
    }
}
