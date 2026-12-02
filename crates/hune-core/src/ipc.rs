//! Messages between the chrome page and Rust, and who may load what under
//! `hune://`.
//!
//! **Chrome to Rust.** The chrome page calls
//! `fetch("hune://ipc/v1/<command>?<arguments>", { method: "POST" })`, the
//! arguments being JSON, percent-encoded (`encodeURIComponent`), or nothing.
//! They ride in the query, not in the body: Servo 0.8.0 gives the embedder a
//! request's method, URL and headers (`WebResourceRequest`), never its body.
//! The engine intercepts the request (`load_web_resource`), checks that the
//! chrome webview sent it ([`caller`]), parses it with [`parse`] and answers
//! with JSON: the command's reply with status 200, or an [`Error`].
//!
//! Commands are versioned by the path (`v1`); unknown commands, unknown
//! fields and oversized requests are refused. New commands (for example the
//! `hune://config` page's preferences) are new variants of [`Command`].
//!
//! **Rust to the chrome.** [`Event`]s, batched and run once per frame by
//! `WebView::evaluate_javascript` with [`dispatch_script`].

use serde::{Deserialize, Serialize};

use crate::View;
use crate::compact::Mode;
use crate::controls::{Answer, Control, ControlId};
use crate::frame::{HitRegions, Rect, Region};
use crate::nav::PageState;
use crate::switcher::Card;
use crate::tabs::TabId;

/// The scheme of Hune's own pages.
pub const SCHEME: &str = "hune";
/// `hune://chrome/`: the interface files, for the chrome webview only.
pub const CHROME_HOST: &str = "chrome";
/// `hune://ipc/`: commands, from the chrome webview only.
pub const IPC_HOST: &str = "ipc";
/// The version in the path of every command.
pub const VERSION: &str = "v1";
/// Most bytes of percent-encoded arguments a command takes.
pub const MAX_ARGUMENTS: usize = 16 * 1024;
/// Most hit regions in one report.
pub const MAX_REGIONS: usize = 256;
/// Most samples in one IPC bench report.
pub const MAX_SAMPLES: usize = 1000;

/// `hune://` pages a content webview may load. None yet: `hune://config`
/// (docs/plans/README.md, "Queued") will be the first, with its own commands.
const CONTENT_PAGES: &[&str] = &[];

/// A command from the chrome page.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(
    tag = "command",
    content = "arguments",
    rename_all = "kebab-case",
    deny_unknown_fields
)]
pub enum Command {
    /// Does nothing; replies `{}`. Measures the round trip.
    Ping,
    /// The chrome's layout changed: its `data-hit` regions.
    HitRegions(Regions),
    Minimize,
    /// Maximize, or restore if maximized.
    ToggleMaximize,
    /// Close the window.
    Close,
    /// The page goes back one entry in its history.
    Back,
    Forward,
    Reload,
    /// Stops the page's load.
    Stop,
    /// Opens what the user typed in the address field: an address or a
    /// search (`omnibox::resolve`). Replies `{"url": …}`, or `refused`.
    Navigate(Address),
    /// Opens the text of the system clipboard, as [`Command::Navigate`].
    PasteAndGo,
    /// Opens a new tab at the end of the list and makes it active: its
    /// empty state, the address field focused.
    NewTab,
    /// Shows this tab.
    ActivateTab(TabArgument),
    /// Closes this tab. The last tab, if it shows a page, gives way to an
    /// empty tab; closing the last empty tab closes the window.
    CloseTab(TabArgument),
    /// Moves a tab to an index of the list (drag to reorder).
    MoveTab(MoveTab),
    /// Opens the last closed tab again, where it was.
    ReopenTab,
    /// The user answered a dialog, menu or picker of a tab
    /// (`hune_core::controls`).
    ControlAnswer(ControlAnswer),
    /// Sets compact mode: `{"mode": "off" | "sidebar" | "all"}`.
    SetCompact(CompactArgument),
    /// Compact mode off, or back to the last mode (the button, Ctrl+Shift+S).
    ToggleCompact,
    /// The address field got (`true`) or lost the keyboard: in compact
    /// mode the title bar stays while it has it.
    AddressFocus(OnArgument),
    /// The address field let go (Escape): a tab with a page gets the
    /// keyboard back, an empty tab keeps it in the chrome.
    FocusPage,
    /// "Clear browsing data": `{"kinds": ["cookies", "site-data"]}`, all
    /// time (Servo 0.8.0 clears no time range).
    ClearData(ClearData),
    /// Development only (`HUNE_IPC_BENCH`): the round trips the chrome
    /// measured, in milliseconds.
    IpcBench(BenchSamples),
}

/// The `set-compact` arguments: `{"mode": "sidebar"}`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CompactArgument {
    pub mode: Mode,
}

/// The `clear-data` arguments: one kind at least, each once at most.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(try_from = "ClearDataJson")]
pub struct ClearData {
    pub kinds: Vec<DataKind>,
}

/// What `clear-data` clears. More kinds come with their data (history,
/// downloads).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DataKind {
    Cookies,
    /// localStorage and sessionStorage.
    SiteData,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ClearDataJson {
    kinds: Vec<DataKind>,
}

impl TryFrom<ClearDataJson> for ClearData {
    type Error = &'static str;

    fn try_from(json: ClearDataJson) -> Result<Self, Self::Error> {
        let kinds = json.kinds;
        if kinds.is_empty() {
            return Err("no kind of data to clear");
        }
        if kinds
            .iter()
            .enumerate()
            .any(|(n, k)| kinds[..n].contains(k))
        {
            return Err("a kind of data twice");
        }
        Ok(ClearData { kinds })
    }
}

impl ClearData {
    pub fn has(&self, kind: DataKind) -> bool {
        self.kinds.contains(&kind)
    }
}

/// A yes or no: `{"on": true}`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OnArgument {
    pub on: bool,
}

/// The `hit-regions` arguments:
/// `{"viewport": [w, h], "regions": [{"hit": "drag", "rect": [x, y, w, h]}]}`,
/// CSS pixels, document order.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(try_from = "RegionsJson")]
pub struct Regions(pub HitRegions);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RegionsJson {
    viewport: [f32; 2],
    regions: Vec<RegionJson>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RegionJson {
    hit: String,
    rect: [f32; 4],
}

impl TryFrom<RegionsJson> for Regions {
    type Error = String;

    fn try_from(json: RegionsJson) -> Result<Self, String> {
        if json.regions.len() > MAX_REGIONS {
            return Err(format!("more than {MAX_REGIONS} regions"));
        }
        let regions = json
            .regions
            .into_iter()
            .map(
                |RegionJson {
                     hit,
                     rect: [x, y, width, height],
                 }| {
                    let region =
                        Region::from_name(&hit).ok_or_else(|| format!("unknown region {hit:?}"))?;
                    Ok((region, Rect::new(x, y, width, height)))
                },
            )
            .collect::<Result<Vec<_>, String>>()?;
        let [width, height] = json.viewport;
        HitRegions::new((width, height), regions)
            .map(Regions)
            .ok_or_else(|| "empty viewport".to_owned())
    }
}

/// The `navigate` arguments: `{"input": "<text of the address field>"}`.
/// Its length is bounded by [`MAX_ARGUMENTS`], like every command's.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Address {
    pub input: String,
}

/// The arguments of the commands on one tab: `{"tab": 3}`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TabArgument {
    pub tab: u64,
}

/// The `move-tab` arguments: `{"tab": 3, "to": 0}`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MoveTab {
    pub tab: u64,
    pub to: usize,
}

/// The `control-answer` arguments:
/// `{"tab": 3, "control": 7, "answer": "dismiss"}`; the answer is
/// `"dismiss"`, `{"accept": {"value": "…", "block": false}}`, `{"item": 2}`
/// or `{"select": [0, 4]}`.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ControlAnswer {
    pub tab: u64,
    pub control: ControlId,
    pub answer: Answer,
}

/// The `ipc-bench` arguments: `{"samples": [0.41, 0.38, …]}`.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BenchSamples {
    pub samples: Vec<f64>,
}

/// Why a command was refused. Sent back as JSON with an HTTP status.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// Not a `POST`.
    Method,
    /// Not `/v1/<command>`.
    Version,
    UnknownCommand,
    TooLarge,
    /// Arguments that are not the command's JSON.
    Malformed(String),
    /// A known command this build does not run (a development switch is off).
    Disabled,
    /// A valid command Hune will not carry out (an address the address field
    /// never opens, an empty clipboard).
    Refused(String),
}

impl Error {
    pub fn status(&self) -> u16 {
        match self {
            Error::Method => 405,
            Error::Version | Error::UnknownCommand => 404,
            Error::TooLarge => 413,
            Error::Malformed(_) => 400,
            Error::Disabled | Error::Refused(_) => 403,
        }
    }

    /// The error's code, safe to log: never the arguments (a `malformed`
    /// message from serde can quote them, and they can be typed text).
    pub fn code(&self) -> &'static str {
        match self {
            Error::Method => "method",
            Error::Version => "version",
            Error::UnknownCommand => "unknown-command",
            Error::TooLarge => "too-large",
            Error::Malformed(_) => "malformed",
            Error::Disabled => "disabled",
            Error::Refused(_) => "refused",
        }
    }

    /// `{"error": "<code>", "message": "<details>"}`.
    pub fn to_json(&self) -> String {
        let message = match self {
            Error::Method => "commands are POST requests",
            Error::Version => "expected /v1/<command>",
            Error::Malformed(message) | Error::Refused(message) => message.as_str(),
            Error::UnknownCommand | Error::TooLarge | Error::Disabled => "",
        };
        serde_json::json!({ "error": self.code(), "message": message }).to_string()
    }
}

/// The reply to `navigate` and `paste-and-go`: `{"url": "<what opens>"}`.
pub fn opened_reply(url: &str) -> String {
    serde_json::json!({ "url": url }).to_string()
}

/// Parses a request for `hune://ipc<path>?<query>`.
pub fn parse(method: &str, path: &str, query: Option<&str>) -> Result<Command, Error> {
    if method != "POST" {
        return Err(Error::Method);
    }
    let query = query.unwrap_or_default();
    if query.len() > MAX_ARGUMENTS {
        return Err(Error::TooLarge);
    }
    let Some((VERSION, name)) = path.strip_prefix('/').and_then(|p| p.split_once('/')) else {
        return Err(Error::Version);
    };
    if name.is_empty() || !name.bytes().all(|b| b.is_ascii_lowercase() || b == b'-') {
        return Err(Error::UnknownCommand);
    }
    let arguments = percent_encoding::percent_decode_str(query)
        .decode_utf8()
        .map_err(|_| Error::Malformed("arguments are not UTF-8".to_owned()))?;
    let mut message = serde_json::Map::new();
    message.insert("command".to_owned(), name.into());
    if !arguments.is_empty() {
        let arguments: serde_json::Value = serde_json::from_str(&arguments)
            .map_err(|error| Error::Malformed(error.to_string()))?;
        message.insert("arguments".to_owned(), arguments);
    }
    serde_json::from_value(message.into()).map_err(|error| {
        let error = error.to_string();
        // Not an unknown value inside the arguments (a `set-compact` mode).
        if error.starts_with(&format!("unknown variant `{name}`")) {
            Error::UnknownCommand
        } else {
            Error::Malformed(error)
        }
    })
}

/// Who sent a request: the chrome webview, another one, or none (a load
/// that belongs to no webview, such as a service worker's).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Caller {
    Chrome,
    Other,
}

/// Compares the webview a request belongs to with the chrome's. Servo sets
/// that id from the document that made the request; a page cannot change it.
pub fn caller<Id: PartialEq>(webview: Option<Id>, chrome: Option<Id>) -> Caller {
    match (webview, chrome) {
        (Some(webview), Some(chrome)) if webview == chrome => Caller::Chrome,
        _ => Caller::Other,
    }
}

/// Whether `host` (of a `hune://` URL) is `name`. The URL parser keeps the
/// case of hosts in non-special schemes such as `hune:`: compare without it.
pub fn host_is(host: Option<&str>, name: &str) -> bool {
    host.is_some_and(|host| host.eq_ignore_ascii_case(name))
}

fn content_page(host: &str) -> bool {
    CONTENT_PAGES
        .iter()
        .any(|page| page.eq_ignore_ascii_case(host))
}

/// Whether `caller` may load `hune://<host>/…` (a page, a font, a `fetch`).
pub fn may_load(caller: Caller, host: Option<&str>) -> bool {
    if host_is(host, CHROME_HOST) || host_is(host, IPC_HOST) {
        return caller == Caller::Chrome;
    }
    host.is_some_and(content_page)
}

/// Whether `view` may navigate to `<scheme>://<host>`. The chrome never
/// leaves `hune://chrome`; a content page never goes to `hune://chrome` or
/// `hune://ipc`, nor to another `hune://` host until it is in
/// [`CONTENT_PAGES`].
pub fn may_navigate(view: View, scheme: &str, host: Option<&str>) -> bool {
    let hune = scheme.eq_ignore_ascii_case(SCHEME);
    match view {
        View::Chrome => hune && host_is(host, CHROME_HOST),
        View::Content => !hune || host.is_some_and(content_page),
    }
}

/// State Rust pushes to the chrome page.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum Event {
    /// The window was maximized (`true`) or restored.
    Maximized { on: bool },
    /// The pointer entered or left the maximize button, which Windows owns
    /// (Snap Layouts): the page does not see it there.
    MaximizeHover { on: bool },
    /// Focus the address field and select its text (Ctrl+L).
    FocusAddress,
    /// The user pressed outside the chrome's controls (in the page, or on a
    /// drag region): the address field drops its focus and selection and
    /// shows the page's address again.
    BlurAddress,
    /// The tabs in sidebar order, and the one shown.
    Tabs {
        order: Vec<TabId>,
        active: Option<TabId>,
    },
    /// What changed in one tab: its `page`, `favicon` and `status` events.
    Tab { tab: TabId, events: Vec<Event> },
    /// A tab's page: URL, title, load, history, security. Always inside a
    /// `tab` event.
    Page(PageState),
    /// The page's favicon as a `data:image/png` URL, or none.
    Favicon { url: Option<String> },
    /// The link under the pointer, or none.
    Status { text: Option<String> },
    /// The page's clean URL went to the clipboard (Ctrl+Shift+C).
    UrlCopied,
    /// The control a tab shows (`id` and `control`), or none. Sent for the
    /// active tab only: a hidden tab's controls wait.
    Control {
        tab: TabId,
        id: Option<ControlId>,
        control: Option<Control>,
    },
    /// The tab's page stopped (its content process crashed), or runs again.
    /// Always inside a `tab` event.
    Crashed { on: bool },
    /// Ctrl+Tab is held: the switcher's cards, most recent first, and the
    /// selected tab.
    Switcher { cards: Vec<Card>, selected: TabId },
    /// The switcher's selection moved.
    SwitcherSelect { tab: TabId },
    /// The switcher closes (Ctrl released, Escape, a click).
    SwitcherClose,
    /// Compact mode, and which hidden parts are shown over the page.
    Compact { mode: Mode, side: bool, bar: bool },
    /// Development only: run `count` pings and report them (`ipc-bench`).
    IpcBench { count: u32 },
}

/// The script that hands `events` to the chrome page, in order:
/// `window.hune?.dispatch([…])`. The events are a JSON literal, which is
/// also a JavaScript literal once U+2028 and U+2029 are escaped (they end a
/// line in older JavaScript). Strings in them are JSON-escaped: no event can
/// end the literal or add code.
pub fn dispatch_script<T: Serialize>(events: &[T]) -> String {
    // A slice of serializable values with string keys cannot fail.
    let json = serde_json::to_string(events).unwrap_or_else(|_| "[]".to_owned());
    let json = json
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");
    format!("window.hune?.dispatch({json})")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn post(path: &str, query: Option<&str>) -> Result<Command, Error> {
        parse("POST", path, query)
    }

    fn encode(json: &str) -> String {
        percent_encoding::utf8_percent_encode(json, percent_encoding::NON_ALPHANUMERIC).to_string()
    }

    #[test]
    fn commands_without_arguments() {
        assert_eq!(post("/v1/ping", None), Ok(Command::Ping));
        assert_eq!(post("/v1/minimize", Some("")), Ok(Command::Minimize));
        assert_eq!(
            post("/v1/toggle-maximize", None),
            Ok(Command::ToggleMaximize)
        );
        assert_eq!(post("/v1/close", None), Ok(Command::Close));
        assert_eq!(post("/v1/back", None), Ok(Command::Back));
        assert_eq!(post("/v1/reload", None), Ok(Command::Reload));
        assert_eq!(post("/v1/forward", None), Ok(Command::Forward));
        assert_eq!(post("/v1/stop", None), Ok(Command::Stop));
        assert_eq!(post("/v1/paste-and-go", None), Ok(Command::PasteAndGo));
        assert_eq!(post("/v1/new-tab", None), Ok(Command::NewTab));
        assert_eq!(post("/v1/reopen-tab", None), Ok(Command::ReopenTab));
        assert_eq!(post("/v1/toggle-compact", None), Ok(Command::ToggleCompact));
        assert_eq!(post("/v1/focus-page", None), Ok(Command::FocusPage));
        assert_eq!(post("/v1/ping", Some(&encode("null"))), Ok(Command::Ping));
    }

    #[test]
    fn navigate_carries_the_typed_text() {
        let input = "dunes & wind / 100% \"night\" \u{2028}é";
        let json = serde_json::json!({ "input": input }).to_string();
        assert_eq!(
            post("/v1/navigate", Some(&encode(&json))),
            Ok(Command::Navigate(Address {
                input: input.to_owned()
            }))
        );
        let malformed = |json: &str| {
            assert!(
                matches!(
                    post("/v1/navigate", Some(&encode(json))),
                    Err(Error::Malformed(_))
                ),
                "{json}"
            );
        };
        malformed("{}");
        malformed(r#"{"input":1}"#);
        malformed(r#"{"input":"a","url":"b"}"#);
        malformed(r#""servo.org""#);
        malformed(r#"{"input":"a""#);
        assert!(matches!(
            post("/v1/navigate", None),
            Err(Error::Malformed(_))
        ));
        assert!(matches!(
            post("/v1/stop", Some(&encode("{}"))),
            Err(Error::Malformed(_))
        ));
        // URLs travel in the query: 16 KiB once encoded, no more.
        let fits = "a".repeat(MAX_ARGUMENTS - encode(r#"{"input":""}"#).len());
        let json = serde_json::json!({ "input": fits }).to_string();
        assert!(post("/v1/navigate", Some(&encode(&json))).is_ok());
        let json = serde_json::json!({ "input": format!("{fits}a") }).to_string();
        assert_eq!(
            post("/v1/navigate", Some(&encode(&json))),
            Err(Error::TooLarge)
        );
        assert_eq!(
            Error::Malformed("invalid type: string \"secret\"".into()).code(),
            "malformed"
        );
        let refused = Error::Refused("javascript".into());
        assert_eq!(refused.status(), 403);
        assert!(refused.to_json().contains("\"refused\""));
    }

    #[test]
    fn tab_commands_carry_a_tab_id() {
        assert_eq!(
            post("/v1/activate-tab", Some(&encode(r#"{"tab":3}"#))),
            Ok(Command::ActivateTab(TabArgument { tab: 3 }))
        );
        assert_eq!(
            post(
                "/v1/close-tab",
                Some(&encode(r#"{"tab":18446744073709551615}"#))
            ),
            Ok(Command::CloseTab(TabArgument { tab: u64::MAX }))
        );
        assert_eq!(
            post("/v1/move-tab", Some(&encode(r#"{"tab":2,"to":0}"#))),
            Ok(Command::MoveTab(MoveTab { tab: 2, to: 0 }))
        );
        for (path, json) in [
            ("/v1/close-tab", "{}"),
            ("/v1/close-tab", r#"{"tab":-1}"#),
            ("/v1/close-tab", r#"{"tab":"3"}"#),
            ("/v1/close-tab", r#"{"tab":1.5}"#),
            ("/v1/activate-tab", r#"{"tab":1,"url":"x"}"#),
            ("/v1/move-tab", r#"{"tab":1}"#),
            ("/v1/move-tab", r#"{"tab":1,"to":-2}"#),
            ("/v1/new-tab", r#"{"url":"https://a/"}"#),
        ] {
            assert!(
                matches!(post(path, Some(&encode(json))), Err(Error::Malformed(_))),
                "{path} {json}"
            );
        }
        assert!(matches!(
            post("/v1/close-tab", None),
            Err(Error::Malformed(_))
        ));
    }

    #[test]
    fn set_compact_takes_one_of_three_modes() {
        let set = |json: &str| post("/v1/set-compact", Some(&encode(json)));
        for (name, mode) in [
            ("off", Mode::Off),
            ("sidebar", Mode::Sidebar),
            ("all", Mode::All),
        ] {
            assert_eq!(
                set(&format!(r#"{{"mode":"{name}"}}"#)),
                Ok(Command::SetCompact(CompactArgument { mode }))
            );
        }
        for json in [
            r#"{"mode":"bar"}"#,
            r#"{"mode":"ALL"}"#,
            r#"{"mode":1}"#,
            r#"{"mode":"all","x":1}"#,
            "{}",
            r#""all""#,
        ] {
            assert!(matches!(set(json), Err(Error::Malformed(_))), "{json}");
        }
        assert!(matches!(
            post("/v1/set-compact", None),
            Err(Error::Malformed(_))
        ));
        assert!(matches!(
            post("/v1/toggle-compact", Some(&encode("{}"))),
            Err(Error::Malformed(_))
        ));
        assert_eq!(
            post("/v1/address-focus", Some(&encode(r#"{"on":true}"#))),
            Ok(Command::AddressFocus(OnArgument { on: true }))
        );
        for json in [
            r#"{"on":1}"#,
            r#"{"on":"true"}"#,
            "{}",
            r#"{"on":false,"x":0}"#,
        ] {
            assert!(
                matches!(
                    post("/v1/address-focus", Some(&encode(json))),
                    Err(Error::Malformed(_))
                ),
                "{json}"
            );
        }
    }

    #[test]
    fn clear_data_takes_known_kinds_once() {
        let clear = |json: &str| post("/v1/clear-data", Some(&encode(json)));
        let Ok(Command::ClearData(data)) = clear(r#"{"kinds":["cookies","site-data"]}"#) else {
            panic!()
        };
        assert!(data.has(DataKind::Cookies) && data.has(DataKind::SiteData));
        let Ok(Command::ClearData(data)) = clear(r#"{"kinds":["cookies"]}"#) else {
            panic!()
        };
        assert!(!data.has(DataKind::SiteData));
        for json in [
            r#"{"kinds":[]}"#,
            r#"{"kinds":["cookies","cookies"]}"#,
            r#"{"kinds":["history"]}"#,
            r#"{"kinds":"cookies"}"#,
            r#"{"kinds":["cookies"],"range":"all"}"#,
            r#"{"kinds":[1]}"#,
            "{}",
        ] {
            assert!(matches!(clear(json), Err(Error::Malformed(_))), "{json}");
        }
        assert!(matches!(
            post("/v1/clear-data", None),
            Err(Error::Malformed(_))
        ));
        let oversized = format!(r#"{{"kinds":["{}"]}}"#, "c".repeat(MAX_ARGUMENTS));
        assert_eq!(clear(&oversized), Err(Error::TooLarge));
    }

    #[test]
    fn switcher_and_compact_events_are_data() {
        assert_eq!(
            dispatch_script(&[
                Event::SwitcherSelect { tab: TabId(4) },
                Event::SwitcherClose,
                Event::Compact {
                    mode: Mode::Sidebar,
                    side: true,
                    bar: false
                },
            ]),
            r#"window.hune?.dispatch([{"type":"switcher-select","tab":4},{"type":"switcher-close"},{"type":"compact","mode":"sidebar","side":true,"bar":false}])"#
        );
    }

    #[test]
    fn control_answers_parse_strictly() {
        let answer = |json: &str| post("/v1/control-answer", Some(&encode(json)));
        assert_eq!(
            answer(r#"{"tab":1,"control":7,"answer":"dismiss"}"#),
            Ok(Command::ControlAnswer(ControlAnswer {
                tab: 1,
                control: 7,
                answer: Answer::Dismiss
            }))
        );
        assert_eq!(
            answer(r#"{"tab":1,"control":7,"answer":{"accept":{"value":"dune","block":true}}}"#),
            Ok(Command::ControlAnswer(ControlAnswer {
                tab: 1,
                control: 7,
                answer: Answer::Accept {
                    value: Some("dune".to_owned()),
                    block: true
                }
            }))
        );
        assert_eq!(
            answer(r#"{"tab":1,"control":7,"answer":{"accept":{}}}"#),
            Ok(Command::ControlAnswer(ControlAnswer {
                tab: 1,
                control: 7,
                answer: Answer::Accept {
                    value: None,
                    block: false
                }
            }))
        );
        assert_eq!(
            answer(r#"{"tab":2,"control":1,"answer":{"select":[0,3]}}"#),
            Ok(Command::ControlAnswer(ControlAnswer {
                tab: 2,
                control: 1,
                answer: Answer::Select(vec![0, 3])
            }))
        );
        for json in [
            r#"{"tab":1,"control":7}"#,
            r#"{"tab":1,"control":7,"answer":"accept"}"#,
            r#"{"tab":1,"control":7,"answer":{"item":-1}}"#,
            r#"{"tab":1,"control":7,"answer":{"item":1},"x":1}"#,
            r#"{"tab":1,"control":7,"answer":{"accept":{"value":1}}}"#,
            r#"{"tab":1,"control":7,"answer":{"accept":{"other":1}}}"#,
            r#"{"tab":"1","control":7,"answer":"dismiss"}"#,
        ] {
            assert!(matches!(answer(json), Err(Error::Malformed(_))), "{json}");
        }
    }

    #[test]
    fn control_events_are_tagged_data() {
        let event = Event::Control {
            tab: TabId(3),
            id: Some(9),
            control: Some(Control::alert("</script>\u{2028}")),
        };
        let script = dispatch_script(&[event]);
        assert!(script.contains(r#""type":"control""#));
        assert!(script.contains(r#""kind":"alert""#));
        assert!(script.contains("\\u2028"));
        assert!(!script.contains('\u{2028}'));
    }

    #[test]
    fn tab_events_wrap_the_page_events() {
        assert_eq!(
            dispatch_script(&[
                Event::Tabs {
                    order: vec![TabId(2), TabId(1)],
                    active: Some(TabId(1)),
                },
                Event::Tab {
                    tab: TabId(2),
                    events: vec![Event::Status { text: None }],
                },
            ]),
            r#"window.hune?.dispatch([{"type":"tabs","order":[2,1],"active":1},{"type":"tab","tab":2,"events":[{"type":"status","text":null}]}])"#
        );
    }

    #[test]
    fn hit_regions_parse_into_the_frames_regions() {
        let json = r#"{"viewport":[1000,600],"regions":[
            {"hit":"drag","rect":[0,0,1000,48]},
            {"hit":"maximize","rect":[912,8,40,32]},
            {"hit":"content","rect":[248,48,744,544]}]}"#;
        let Ok(Command::HitRegions(Regions(regions))) =
            post("/v1/hit-regions", Some(&encode(json)))
        else {
            panic!("not parsed");
        };
        assert_eq!(regions.viewport(), (1000.0, 600.0));
        assert_eq!(
            regions.regions()[1],
            (Region::Maximize, Rect::new(912.0, 8.0, 40.0, 32.0))
        );
        assert_eq!(regions.regions().len(), 3);
    }

    #[test]
    fn unknown_commands_and_versions_are_refused() {
        assert_eq!(post("/v1/format-disk", None), Err(Error::UnknownCommand));
        assert_eq!(post("/v1/Ping", None), Err(Error::UnknownCommand));
        assert_eq!(post("/v1/", None), Err(Error::UnknownCommand));
        assert_eq!(post("/v1/ping/x", None), Err(Error::UnknownCommand));
        assert_eq!(post("/v2/ping", None), Err(Error::Version));
        assert_eq!(post("/ping", None), Err(Error::Version));
        assert_eq!(post("", None), Err(Error::Version));
        assert_eq!(parse("GET", "/v1/ping", None), Err(Error::Method));
        assert_eq!(parse("post", "/v1/ping", None), Err(Error::Method));
    }

    #[test]
    fn unknown_fields_and_wrong_shapes_are_refused() {
        let malformed = |path, json: &str| {
            assert!(
                matches!(post(path, Some(&encode(json))), Err(Error::Malformed(_))),
                "{path} {json}"
            );
        };
        malformed("/v1/ping", "{}");
        malformed("/v1/ping", "{\"x\":1}");
        malformed("/v1/close", "true");
        malformed("/v1/hit-regions", "{");
        malformed("/v1/hit-regions", "null");
        malformed(
            "/v1/hit-regions",
            r#"{"viewport":[1,1],"regions":[],"extra":1}"#,
        );
        malformed(
            "/v1/hit-regions",
            r#"{"viewport":[1,1],"regions":[{"hit":"drag","rect":[0,0,1,1],"z":1}]}"#,
        );
        malformed(
            "/v1/hit-regions",
            r#"{"viewport":[1,1],"regions":[{"hit":"mystery","rect":[0,0,1,1]}]}"#,
        );
        malformed(
            "/v1/hit-regions",
            r#"{"viewport":[1,1],"regions":[{"hit":"drag","rect":[0,0,1]}]}"#,
        );
        malformed("/v1/hit-regions", r#"{"viewport":[0,600],"regions":[]}"#);
        malformed("/v1/hit-regions", r#"{"viewport":["a",600],"regions":[]}"#);
        malformed(
            "/v1/hit-regions",
            r#"{"viewport":[1e999,600],"regions":[]}"#,
        );
        malformed("/v1/ipc-bench", r#"{"samples":"fast"}"#);
        // Not UTF-8 once decoded.
        assert!(matches!(
            post("/v1/ping", Some("%FF")),
            Err(Error::Malformed(_))
        ));
    }

    #[test]
    fn oversized_requests_are_refused() {
        let region = r#"{"hit":"drag","rect":[0,0,1,1]},"#;
        let many = format!(
            r#"{{"viewport":[1,1],"regions":[{}{}]}}"#,
            region.repeat(MAX_REGIONS),
            &region[..region.len() - 1]
        );
        assert!(matches!(
            post("/v1/hit-regions", Some(&many)),
            Err(Error::Malformed(message)) if message.contains("regions")
        ));
        let huge = "a".repeat(MAX_ARGUMENTS + 1);
        assert_eq!(post("/v1/ping", Some(&huge)), Err(Error::TooLarge));
    }

    #[test]
    fn errors_are_json_with_a_status() {
        assert_eq!(Error::Method.status(), 405);
        assert_eq!(Error::TooLarge.status(), 413);
        let body: serde_json::Value =
            serde_json::from_str(&Error::Malformed("bad \"x\"".into()).to_json()).unwrap();
        assert_eq!(body["error"], "malformed");
        assert_eq!(body["message"], "bad \"x\"");
    }

    #[test]
    fn only_the_chrome_webview_is_the_chrome() {
        assert_eq!(caller(Some(7), Some(7)), Caller::Chrome);
        assert_eq!(caller(Some(3), Some(7)), Caller::Other);
        assert_eq!(caller(None, Some(7)), Caller::Other);
        assert_eq!(caller(Some(7), None), Caller::Other);
        assert_eq!(caller::<u32>(None, None), Caller::Other);
    }

    #[test]
    fn only_the_chrome_loads_chrome_files_and_sends_commands() {
        for host in [CHROME_HOST, IPC_HOST] {
            assert!(may_load(Caller::Chrome, Some(host)));
            assert!(!may_load(Caller::Other, Some(host)));
        }
        assert!(!may_load(Caller::Other, Some("config")));
        assert!(!may_load(Caller::Chrome, Some("elsewhere")));
        assert!(!may_load(Caller::Other, None));
        // Hosts of `hune:` URLs keep their case: compare without it.
        assert!(!may_load(Caller::Other, Some("CHROME")));
        assert!(!may_load(Caller::Other, Some("Ipc")));
        assert!(may_load(Caller::Chrome, Some("Chrome")));
        assert!(host_is(Some("IPC"), IPC_HOST));
        assert!(!host_is(None, IPC_HOST));
    }

    #[test]
    fn content_cannot_navigate_to_hune_pages() {
        let content = |scheme, host| may_navigate(View::Content, scheme, host);
        assert!(!content("hune", Some("chrome")));
        assert!(!content("hune", Some("ipc")));
        assert!(!content("HUNE", Some("chrome")));
        assert!(!content("hune", Some("other")));
        assert!(!content("hune", Some("CHROME")));
        assert!(!content("Hune", Some("Ipc")));
        assert!(!content("hune", None));
        assert!(content("https", Some("servo.org")));
        assert!(content("file", None));
        assert!(content("about", None));
    }

    #[test]
    fn the_chrome_stays_on_hune_chrome() {
        let chrome = |scheme, host| may_navigate(View::Chrome, scheme, host);
        assert!(chrome("hune", Some("chrome")));
        assert!(!chrome("hune", Some("ipc")));
        assert!(chrome("hune", Some("CHROME")));
        assert!(!chrome("https", Some("servo.org")));
        assert!(!chrome("javascript", None));
    }

    #[test]
    fn dispatched_events_stay_data() {
        assert_eq!(
            dispatch_script(&[
                Event::Maximized { on: true },
                Event::FocusAddress,
                Event::BlurAddress
            ]),
            r#"window.hune?.dispatch([{"type":"maximized","on":true},{"type":"focus-address"},{"type":"blur-address"}])"#
        );
        let page = dispatch_script(&[Event::Page(PageState {
            url: "https://servo.org/".into(),
            address: "servo.org".into(),
            title: "Servo".into(),
            can_go_back: true,
            ..PageState::default()
        })]);
        assert_eq!(
            page,
            r#"window.hune?.dispatch([{"type":"page","url":"https://servo.org/","address":"servo.org","title":"Servo","load":"idle","canGoBack":true,"canGoForward":false,"security":"other","blank":true}])"#
        );
        assert_eq!(
            dispatch_script(&[Event::Favicon { url: None }, Event::UrlCopied]),
            r#"window.hune?.dispatch([{"type":"favicon","url":null},{"type":"url-copied"}])"#
        );
        let hostile = ["\"]); alert(1); (\"", "</script>\u{2028}\u{2029}\\", "\n"];
        let script = dispatch_script(&hostile);
        assert!(script.starts_with(r#"window.hune?.dispatch(["\"]); alert(1); (\"","#));
        assert!(script.contains("\\u2028\\u2029"));
        assert!(!script.contains(['\u{2028}', '\u{2029}', '\n']));
        let literal = &script["window.hune?.dispatch(".len()..script.len() - 1];
        let back: Vec<String> = serde_json::from_str(literal).unwrap();
        assert_eq!(back, hostile);
    }
}
