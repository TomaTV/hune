// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bench;
mod keyutils;
mod thumbnail;

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::error::Error;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use bench::{Bench, Phase};
use hune_compositor::{Alpha, Compositor, DAY_BG, Layer, NIGHT_BG};
use hune_core::compact::{Compact, Part};
use hune_core::controls::{Control, ControlId, Controls};
use hune_core::frame::{FRAME_INSETS, Frame, PixelRect, ResizeEdge};
use hune_core::ipc::{
    self, Address, CompactArgument, ControlAnswer, MoveTab, OnArgument, Regions, TabArgument,
};
use hune_core::nav::{Change, Navigation};
use hune_core::omnibox::{self, Refused, Resolved};
use hune_core::pointer::{Action, Delivery, Pointer, Route};
use hune_core::shortcuts::{self, Shortcut};
use hune_core::startup::{Mark, StartupTimeline};
use hune_core::stats::Summary;
use hune_core::switcher::{self, Card, Step, Switcher, Thumbnails};
use hune_core::tabs::{Place, Tabs};
use hune_engine::{
    CHROME_URL, Command, Composition, Cursor, ENGINE_DATA_FORMAT, ENGINE_NAME, Engine, EngineHost,
    EngineOptions, Event, FileRequest, MouseButton, Painted, SPIKE_URL, TabId, View,
};
use hune_platform_win::{ClientRect, MaximizeButtonEvent, SnapLayouts};
use hune_storage::{Config, LockError, Profile, ProfileLock, Storage, StorageEvent};
use keyboard_types::{Key, KeyState, KeyboardEvent, NamedKey};
use url::Url;
use winit::application::ApplicationHandler;
use winit::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use winit::event::{ElementState, Ime, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy};
use winit::keyboard::ModifiersState;
use winit::raw_window_handle::{HasDisplayHandle, HasWindowHandle, RawWindowHandle};
use winit::window::{CursorIcon, ResizeDirection, Window, WindowId};

/// A new tab's page: the chrome draws its empty state over it. Hune starts
/// with one when no URL is given.
const NEW_TAB_URL: &str = "about:blank";
/// CSS pixels per wheel line, as in Servo's winit example and servoshell.
const LINE_HEIGHT: f64 = 76.0;
const STARTUP_LOG_MAX: u64 = 64 * 1024;
/// Drawn under a page, day and night: white for pages without a background
/// of their own, as on the web (a page that did not ask for a dark scheme
/// gets a light canvas).
const PAGE_UNDERLAY: [f32; 4] = [1.0, 1.0, 1.0, 1.0];
/// The window stays hidden until the chrome's first frame, so it never shows
/// an empty white or black frame; past this, it is shown anyway (a hung
/// chrome must not leave an invisible window).
const SHOW_TIMEOUT: Duration = Duration::from_millis(1500);
/// How long the capture mode waits after both pages have loaded.
const CAPTURE_DELAY: Duration = Duration::from_millis(1500);
/// Frames the capture mode saves after each resize of the bench.
const FRAMES_AFTER_RESIZE: usize = 3;
/// Round trips the IPC bench measures (`HUNE_IPC_BENCH`).
const IPC_BENCH_COUNT: u32 = 500;

/// The exit code of a second Hune on a profile already in use.
const EXIT_PROFILE_IN_USE: i32 = 3;

fn main() -> Result<(), Box<dyn Error>> {
    let start = Instant::now();
    // Page text from `alert()` must not reach a captured stdout.
    hune_platform_win::detach_stdout();
    let arguments = Arguments::parse(std::env::args().skip(1))?;
    // Without an argument: an empty tab, the address field focused.
    let url = match &arguments.url {
        Some(argument) => parse_url(argument)?,
        None => Url::parse(NEW_TAB_URL)?,
    };
    let switches = Switches::read();
    let timeline = Rc::new(RefCell::new(StartupTimeline::new(start)));
    let profile = match open_profile(arguments.profile.or(switches.profile.clone())) {
        Ok(profile) => profile,
        Err(ProfileFailure::InUse(dir)) => {
            profile_in_use(&dir, switches.no_dialogs);
            std::process::exit(EXIT_PROFILE_IN_USE);
        }
        Err(ProfileFailure::Other(error)) => return Err(error),
    };
    timeline
        .borrow_mut()
        .record(Mark::ProfileReady, Instant::now());

    let event_loop = EventLoop::<UserEvent>::with_user_event().build()?;
    let mut app = App {
        url,
        switches,
        proxy: event_loop.create_proxy(),
        wake_queued: Arc::new(AtomicBool::new(false)),
        timeline,
        running: None,
        cursor: PhysicalPosition::default(),
        profile,
    };
    event_loop.run_app(&mut app)?;
    Ok(())
}

/// The command line: `hune [--profile <dir>] [url]`.
#[derive(Debug, Default, PartialEq)]
struct Arguments {
    url: Option<String>,
    profile: Option<PathBuf>,
}

impl Arguments {
    fn parse(mut arguments: impl Iterator<Item = String>) -> Result<Self, String> {
        let mut parsed = Arguments::default();
        while let Some(argument) = arguments.next() {
            let profile = if argument == "--profile" {
                Some(arguments.next().ok_or("--profile needs a folder")?)
            } else {
                argument.strip_prefix("--profile=").map(str::to_owned)
            };
            match profile {
                Some(_) if parsed.profile.is_some() => return Err("--profile given twice".into()),
                Some(dir) if dir.trim().is_empty() => return Err("--profile needs a folder".into()),
                Some(dir) => parsed.profile = Some(PathBuf::from(dir)),
                None if argument.starts_with("--") => {
                    return Err(format!("unknown option {argument}"));
                }
                None if parsed.url.is_some() => return Err("more than one URL".into()),
                None => parsed.url = Some(argument),
            }
        }
        Ok(parsed)
    }
}

/// The profile Hune runs on, held until it exits. Fields drop in order:
/// the lock goes last.
struct ProfileState {
    config: Config,
    /// `config.toml` did not load: set aside before the first save.
    config_invalid: bool,
    /// Servo's folder in the profile.
    servo_dir: PathBuf,
    lock: ProfileLock,
    profile: Profile,
}

enum ProfileFailure {
    InUse(PathBuf),
    Other(Box<dyn Error>),
}

/// Finds and locks the profile (`--profile`, `HUNE_PROFILE`, or the
/// default one) and reads its settings: a few small files, before the
/// window. The database opens later, on the writer thread.
fn open_profile(dir: Option<PathBuf>) -> Result<ProfileState, ProfileFailure> {
    let other = |error: Box<dyn Error>| ProfileFailure::Other(error);
    let default = dir.is_none();
    let dir = match dir {
        Some(dir) => dir,
        None => Profile::default_dir().map_err(|error| other(error.into()))?,
    };
    let profile = Profile::open(dir).map_err(|error| other(error.into()))?;
    // The profile is the user's alone, whatever its parent folder allows:
    // checked at every start (one read when already so). The default
    // profile does not start otherwise; a `--profile` folder is the user's
    // choice (docs/building.md asks for a private one).
    if let Err(error) = hune_platform_win::restrict_to_user(profile.root()) {
        if default {
            return Err(other(
                format!(
                    "could not make {} private to this user: {error}",
                    profile.root().display()
                )
                .into(),
            ));
        }
        eprintln!("hune: the profile folder keeps its parent's permissions: {error}");
    }
    let lock = match ProfileLock::acquire(&profile) {
        Ok(lock) => lock,
        Err(LockError::InUse) => return Err(ProfileFailure::InUse(profile.root().to_owned())),
        Err(error) => return Err(other(error.into())),
    };
    let (config, config_invalid) = match Config::load(&profile.path(hune_storage::profile::CONFIG))
    {
        Ok(config) => (config, false),
        Err(error) => {
            eprintln!("hune: config.toml ignored, default settings used: {error}");
            (Config::default(), true)
        }
    };
    let servo = profile
        .engine_dir(ENGINE_NAME, ENGINE_DATA_FORMAT)
        .map_err(|error| other(error.into()))?;
    if let Some(old) = &servo.reset_from {
        eprintln!(
            "hune: Servo's site data in format {old} was set aside for format {ENGINE_DATA_FORMAT}: sites need a new sign-in"
        );
    }
    purge_set_aside(profile.root(), Some(SET_ASIDE_KEPT));
    Ok(ProfileState {
        config,
        config_invalid,
        servo_dir: servo.path,
        lock,
        profile,
    })
}

/// How long an engine folder set aside after a data format change is kept
/// (to go back to the previous build) before it is deleted.
const SET_ASIDE_KEPT: Duration = Duration::from_secs(30 * 24 * 3600);

/// Deletes the engine folders set aside more than `older_than` ago (all
/// with `None`), on a thread of its own: an old folder can be large.
fn purge_set_aside(root: &std::path::Path, older_than: Option<Duration>) {
    let root = root.to_owned();
    let spawned = std::thread::Builder::new()
        .name("hune-purge".to_owned())
        .spawn(move || {
            let purged = hune_storage::profile::purge_set_aside(&root, ENGINE_NAME, older_than);
            if purged > 0 {
                eprintln!("hune: deleted {purged} engine folder(s) set aside");
            }
        });
    if let Err(error) = spawned {
        eprintln!("hune: could not start the purge: {error}");
    }
}

/// Clears what `data` names in Servo, and the engine folders set aside
/// (they hold old cookies and site data).
fn clear_data(engine: &Engine, profile_root: &std::path::Path, data: &ipc::ClearData) {
    engine.clear_data(
        data.has(ipc::DataKind::Cookies),
        data.has(ipc::DataKind::SiteData),
    );
    purge_set_aside(profile_root, None);
}

/// A second Hune on a profile in use: says so and exits. Bringing the
/// first window forward (and handing it the URL) comes with the
/// default-browser work, which needs a channel between the two processes.
fn profile_in_use(dir: &std::path::Path, no_dialogs: bool) {
    let message = format!(
        "Hune is already running with this profile:\n{}\n\nUse its window, or close it first.",
        dir.display()
    );
    eprintln!("hune: {}", message.replace("\n\n", " ").replace('\n', " "));
    #[cfg(windows)]
    if !no_dialogs {
        rfd::MessageDialog::new()
            .set_level(rfd::MessageLevel::Info)
            .set_title("Hune")
            .set_description(message)
            .set_buttons(rfd::MessageButtons::Ok)
            .show();
    }
    #[cfg(not(windows))]
    let _ = no_dialogs;
}

/// Development switches, read in debug builds, or in release builds with
/// `HUNE_DEV_PREFS=1` (as `HUNE_PREFS`).
#[derive(Default)]
struct Switches {
    /// `HUNE_NO_CHROME=1`: the content webview alone, to measure what the
    /// chrome webview costs.
    no_chrome: bool,
    /// `HUNE_CHROME=spike`: the M1 transparency page instead of the window
    /// frame (always with `HUNE_BENCH`).
    spike: bool,
    /// `HUNE_THEME=day|night`: ignores the system's dark mode.
    dark: Option<bool>,
    /// `HUNE_SIZE=WxH`: initial inner size in physical pixels.
    size: Option<(u32, u32)>,
    /// `HUNE_BENCH=1`: see `bench.rs`.
    bench: bool,
    /// `HUNE_CAPTURE=<dir>`: saves the composited frame and the chrome
    /// surface as PNG once both pages have loaded, and the first frames
    /// after each resize of the bench.
    capture: Option<PathBuf>,
    /// `HUNE_IPC_BENCH=1`: once both pages have loaded, the chrome measures
    /// `IPC_BENCH_COUNT` round trips of a `ping` command; Hune logs them to
    /// `bench.log` and quits.
    ipc_bench: bool,
    /// `HUNE_TABS=N`: opens N tabs of the start page (or one and N - 1
    /// empty tabs with `HUNE_TABS_BLANK=1`), the last one active. For the
    /// memory per tab and the throttling of hidden tabs.
    tabs: usize,
    tabs_blank: bool,
    /// `HUNE_SURFACE_PER_TAB=1`: a surface (a WebRender instance) per tab,
    /// to measure what the shared one saves.
    surface_per_tab: bool,
    /// `HUNE_ALLOW_POPUPS=1`: pages open tabs without a click (the security
    /// run, which has no user input).
    allow_popups: bool,
    /// `HUNE_GESTURE_ON_LOAD=1`: a page counts as clicked once it has
    /// loaded (the security run's popup loop, under the 5 s rule).
    gesture_on_load: bool,
    /// `HUNE_TEST_CHROME_DELAY=<ms>`: the chrome's frames do not show the
    /// window before this, to test the timeout that shows it anyway.
    chrome_delay: Duration,
    /// Development switches are on: the switcher's timings go to stderr.
    timings: bool,
    /// `HUNE_PROFILE=<dir>`: the profile folder, as `--profile`.
    profile: Option<PathBuf>,
    /// `HUNE_NO_DIALOGS=1`: a profile in use exits without a message box
    /// (scripted runs).
    no_dialogs: bool,
    /// `HUNE_CLEAR_DATA=cookies,site-data`: clears that data once the
    /// engine starts, as the `clear-data` command does (scripted runs).
    clear_data: Option<ipc::ClearData>,
}

impl Switches {
    fn read() -> Self {
        let enabled =
            cfg!(debug_assertions) || std::env::var_os("HUNE_DEV_PREFS").is_some_and(|v| v == "1");
        if !enabled {
            return Self::default();
        }
        let var = |name| std::env::var(name).ok().filter(|value| !value.is_empty());
        let bench = var("HUNE_BENCH").is_some_and(|v| v == "1");
        Self {
            no_chrome: var("HUNE_NO_CHROME").is_some_and(|v| v == "1"),
            spike: bench || var("HUNE_CHROME").is_some_and(|v| v == "spike"),
            dark: var("HUNE_THEME").and_then(|v| match v.as_str() {
                "night" => Some(true),
                "day" => Some(false),
                _ => None,
            }),
            size: var("HUNE_SIZE").and_then(|value| {
                let (w, h) = value.split_once('x')?;
                Some((w.trim().parse().ok()?, h.trim().parse().ok()?))
            }),
            bench,
            capture: var("HUNE_CAPTURE").map(PathBuf::from),
            ipc_bench: var("HUNE_IPC_BENCH").is_some_and(|v| v == "1"),
            tabs: var("HUNE_TABS")
                .and_then(|v| v.parse().ok())
                .unwrap_or(1)
                .clamp(1, 50),
            tabs_blank: var("HUNE_TABS_BLANK").is_some_and(|v| v == "1"),
            surface_per_tab: var("HUNE_SURFACE_PER_TAB").is_some_and(|v| v == "1"),
            allow_popups: var("HUNE_ALLOW_POPUPS").is_some_and(|v| v == "1"),
            gesture_on_load: var("HUNE_GESTURE_ON_LOAD").is_some_and(|v| v == "1"),
            chrome_delay: var("HUNE_TEST_CHROME_DELAY")
                .and_then(|v| v.parse().ok())
                .map(Duration::from_millis)
                .unwrap_or_default(),
            timings: true,
            profile: var("HUNE_PROFILE").map(PathBuf::from),
            no_dialogs: var("HUNE_NO_DIALOGS").is_some_and(|v| v == "1"),
            clear_data: var("HUNE_CLEAR_DATA").map(|v| ipc::ClearData {
                kinds: v
                    .split(',')
                    .filter_map(|kind| match kind.trim() {
                        "cookies" => Some(ipc::DataKind::Cookies),
                        "site-data" => Some(ipc::DataKind::SiteData),
                        _ => None,
                    })
                    .collect(),
            }),
        }
    }
}

#[derive(Debug)]
enum UserEvent {
    /// Servo has work for the main thread.
    Wake,
    /// The pointer over the maximize button, which Windows owns for Snap
    /// Layouts.
    MaximizeButton(MaximizeButtonEvent),
}

struct App {
    url: Url,
    switches: Switches,
    proxy: EventLoopProxy<UserEvent>,
    /// A `Wake` is queued: Servo's wake-ups between two spins send one.
    wake_queued: Arc<AtomicBool>,
    timeline: Rc<RefCell<StartupTimeline>>,
    /// Dropped before `profile`: Servo writes its data at exit, and the
    /// writer thread finishes, before the profile lock is released.
    running: Option<Running>,
    cursor: PhysicalPosition<f64>,
    profile: ProfileState,
}

/// Fields drop in order: the compositor's GL objects go before the engine
/// destroys the context, and the window procedure hook before the window.
struct Running {
    compositor: Compositor,
    engine: Engine,
    snap_layouts: Option<SnapLayouts>,
    host: Rc<Host>,
    bench: Option<Bench>,
    /// Frames still to save after a resize of the bench.
    resize_captures: usize,
    captured: bool,
    /// The window needs a frame even if no webview painted (first frame,
    /// resize). Otherwise a redraw with nothing new is skipped.
    needs_composite: bool,
    /// The window is shown (it is created hidden, see `SHOW_TIMEOUT`).
    shown: bool,
    created_at: Instant,
    chrome_delay: Duration,
    /// The content surface holds a frame of the active tab's page: before
    /// that it is not drawn. Reset when another tab is shown and when a
    /// blank tab commits its first page, so neither the old frame nor a
    /// white underlay shows until the page paints.
    content_painted: bool,
    /// The content surface's size when the page last painted into it: a
    /// resize grows the surface before the page paints at the new size.
    painted_size: (u32, u32),
    /// Content frames counted when the active tab was shown: until one
    /// more comes, the shared surface may still hold the tab before.
    shown_frames: u64,
    /// `Switches::timings`.
    timings: bool,
    /// The theme in use, for the colour under an empty tab.
    dark: bool,
    frame: Frame,
    pointer: Pointer,
    modifiers: ModifiersState,
    /// Where the content webview is drawn, as last applied.
    content_rect: PixelRect,
    /// Events for the chrome page. Invariant: dispatched only at the end of
    /// `after_spin` (or dropped there before the chrome has loaded), which
    /// runs after every spin of Servo; nothing else drains this queue.
    events: Vec<Event>,
    /// The chrome has loaded and got the window's state.
    chrome_synced: bool,
    /// The theme follows the system unless a switch forces it.
    forced_dark: Option<bool>,
    /// `HUNE_IPC_BENCH`, and whether the chrome was asked to run it.
    ipc_bench: bool,
    ipc_bench_started: bool,
    /// The tabs: order, active, recent order, closed ones.
    tabs: Tabs,
    /// Each tab's page as the chrome shows it.
    navs: HashMap<TabId, Navigation>,
    /// The tab list changed since the chrome last heard of it.
    tabs_dirty: bool,
    /// A tab switch waiting for its first frame: when it started and the
    /// content frames counted then.
    switch_started: Option<(Instant, u64)>,
    /// Dialogs, menus and pickers of the tabs (`hune_core::controls`).
    controls: Controls,
    /// The control the chrome was last told about: the tab and its id.
    control_sent: Option<(TabId, Option<ControlId>)>,
    /// Tabs whose page crashed, until they load again.
    crashed: HashSet<TabId>,
    /// An IME composition is going on.
    composing: bool,
    /// A control moved the keyboard to the chrome: it goes back to the
    /// page when the control goes, unless the user moved it (Ctrl+L).
    control_took_focus: bool,
    /// The Ctrl+Tab switcher's overlay, and when it was asked for (until
    /// the chrome's next frame, to time it).
    switcher: Switcher,
    switcher_opened: Option<Instant>,
    /// The thumbnails of the most recent tabs, in memory only.
    thumbnails: Thumbnails,
    /// Compact mode and what it reveals.
    compact: Compact,
    /// The user's settings as last saved.
    config: Config,
    /// The profile folder, for "clear browsing data".
    profile_root: PathBuf,
    /// The writer thread: settings and Hune's database, off this thread.
    /// After `engine`, so Servo has exited when it finishes.
    storage: Storage,
}

/// What Servo's callbacks left for after its work.
enum Note {
    ControlShown(TabId, ControlId, Control),
    ControlHidden(TabId, ControlId),
    Files(TabId, ControlId, FileRequest),
    InputMethod(View, Option<[i32; 4]>),
    Crashed(TabId),
}

struct Host {
    window: Window,
    url: Url,
    gl_renderer: RefCell<String>,
    timeline: Rc<RefCell<StartupTimeline>>,
    has_chrome: bool,
    loaded: Cell<bool>,
    chrome_loaded: Cell<bool>,
    /// When both pages had loaded.
    ready_at: Cell<Option<Instant>>,
    /// What the window cursor follows.
    hover: Cell<Hover>,
    cursors: Cell<[Cursor; 2]>,
    /// Keys the page left alone, for the page-first shortcuts.
    unhandled_keys: RefCell<Vec<KeyboardEvent>>,
    /// Changes of the tabs' pages, applied after Servo's work.
    page_changes: RefCell<Vec<(TabId, Change)>>,
    /// Tabs pages closed (`window.close()`), handled after Servo's work.
    closed_by_page: RefCell<Vec<TabId>>,
    /// New frames of the active tab, to time tab switches.
    content_frames: Cell<u64>,
    /// Controls, IME requests and crashes, handled after Servo's work.
    notes: RefCell<Vec<Note>>,
}

/// What is under the pointer, for the cursor.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Hover {
    Nothing,
    View(View),
    Resize(ResizeEdge),
}

fn view_index(view: View) -> usize {
    match view {
        View::Content => 0,
        View::Chrome => 1,
    }
}

impl EngineHost for Host {
    fn new_frame_ready(&self, view: View) {
        if view == View::Content {
            self.content_frames.set(self.content_frames.get() + 1);
        }
        self.window.request_redraw();
    }

    fn load_complete(&self, view: View) {
        let now = Instant::now();
        let mark = match view {
            View::Content => {
                self.loaded.set(true);
                Mark::LoadComplete
            }
            View::Chrome => {
                self.chrome_loaded.set(true);
                Mark::ChromeLoadComplete
            }
        };
        self.timeline.borrow_mut().record(mark, now);
        if self.loaded.get() && (self.chrome_loaded.get() || !self.has_chrome) {
            self.ready_at.set(Some(now));
        }
    }

    fn cursor_changed(&self, view: View, cursor: Cursor) {
        let mut cursors = self.cursors.get();
        cursors[view_index(view)] = cursor;
        self.cursors.set(cursors);
        if self.hover.get() == Hover::View(view) {
            self.apply_cursor();
        }
    }

    // Every callback runs while Servo spins: `after_spin` picks up what
    // they leave, with no extra wake-up.
    fn key_unhandled(&self, _view: View, event: KeyboardEvent) {
        self.unhandled_keys.borrow_mut().push(event);
    }

    fn page_changed(&self, tab: TabId, change: Change) {
        self.page_changes.borrow_mut().push((tab, change));
    }

    fn tab_opened(&self) {}

    fn tab_closed_by_page(&self, tab: TabId) {
        self.closed_by_page.borrow_mut().push(tab);
    }

    fn control_shown(&self, tab: TabId, id: ControlId, control: Control) {
        self.note(Note::ControlShown(tab, id, control));
    }

    fn control_hidden(&self, tab: TabId, id: ControlId) {
        self.note(Note::ControlHidden(tab, id));
    }

    fn file_picker(&self, tab: TabId, id: ControlId, request: FileRequest) {
        self.note(Note::Files(tab, id, request));
    }

    fn input_method(&self, view: View, area: Option<[i32; 4]>) {
        self.note(Note::InputMethod(view, area));
    }

    fn crashed(&self, tab: TabId) {
        self.note(Note::Crashed(tab));
    }
}

impl Host {
    fn note(&self, note: Note) {
        self.notes.borrow_mut().push(note);
    }
}

impl Host {
    fn frame_presented(&self, painted: Painted) {
        let now = Instant::now();
        let mut timeline = self.timeline.borrow_mut();
        timeline.record(Mark::FirstFrame, now);
        let mut new_mark = false;
        if painted.content && self.loaded.get() {
            new_mark |= timeline.record(Mark::FirstFrameAfterLoad, now);
        }
        if painted.chrome && self.chrome_loaded.get() {
            new_mark |= timeline.record(Mark::ChromeFirstFrameAfterLoad, now);
        }
        if new_mark {
            self.write_startup_log(&timeline);
        }
    }

    /// Writes the startup log once every mark is in: both pages' first
    /// frames after their loads, and the window shown.
    fn write_startup_log(&self, timeline: &StartupTimeline) {
        let complete = timeline.get(Mark::FirstFrameAfterLoad).is_some()
            && timeline.get(Mark::WindowShown).is_some()
            && (!self.has_chrome || timeline.get(Mark::ChromeFirstFrameAfterLoad).is_some());
        if complete {
            write_startup_log(&self.url, &self.gl_renderer.borrow(), timeline);
        }
    }

    fn set_hover(&self, hover: Hover) {
        if self.hover.replace(hover) != hover {
            self.apply_cursor();
        }
    }

    fn apply_cursor(&self) {
        let cursor = match self.hover.get() {
            Hover::Nothing => Cursor::Default,
            Hover::View(view) => self.cursors.get()[view_index(view)],
            Hover::Resize(edge) => match edge {
                ResizeEdge::North | ResizeEdge::South => Cursor::NsResize,
                ResizeEdge::East | ResizeEdge::West => Cursor::EwResize,
                ResizeEdge::NorthWest | ResizeEdge::SouthEast => Cursor::NwseResize,
                ResizeEdge::NorthEast | ResizeEdge::SouthWest => Cursor::NeswResize,
            },
        };
        match cursor_icon(cursor) {
            Some(icon) => {
                self.window.set_cursor(icon);
                self.window.set_cursor_visible(true);
            }
            None => self.window.set_cursor_visible(false),
        }
    }
}

impl Running {
    fn redraw(&mut self, capture: Option<&PathBuf>) {
        let start = Instant::now();
        let painted = self.engine.paint();
        if !painted.content && !painted.chrome && !self.needs_composite {
            return;
        }
        self.needs_composite = false;
        self.content_painted |= painted.content;
        if painted.content
            && let Some(surface) = self.engine.texture(View::Content)
        {
            self.painted_size = surface.size;
        }
        self.draw();
        if let Some(dir) = capture {
            self.capture(dir);
        }
        let work = self.bench.as_mut().map(|bench| {
            self.compositor.finish();
            (bench, start.elapsed())
        });
        self.engine.present();
        if let Some((bench, work)) = work {
            bench.frame(painted, work, Instant::now());
        }
        self.host.frame_presented(painted);
        if !self.shown
            && self.created_at.elapsed() >= self.chrome_delay
            && (!self.host.has_chrome
                || self
                    .host
                    .timeline
                    .borrow()
                    .get(Mark::ChromeFirstFrameAfterLoad)
                    .is_some())
        {
            self.show(true);
        }
        if painted.chrome
            && let Some(at) = self.switcher_opened.take()
            && self.timings
        {
            eprintln!(
                "hune: switcher: {:.1} ms to the first frame",
                at.elapsed().as_secs_f64() * 1000.0
            );
        }
        if let Some((at, frames)) = self.switch_started
            && painted.content
            && self.host.content_frames.get() > frames
        {
            self.switch_started = None;
            eprintln!(
                "hune: tab switch: {:.1} ms to the first frame",
                at.elapsed().as_secs_f64() * 1000.0
            );
        }
    }

    /// Draws the window's frame: the underlay, the content (unless the tab
    /// is empty or the surface has never painted), then the chrome.
    fn draw(&self) {
        let size = self.engine.begin_window_frame();
        let page = self.content_painted && !self.active_nav().is_some_and(Navigation::blank);
        let underlay = match (page, self.dark) {
            (true, _) => PAGE_UNDERLAY,
            (false, true) => NIGHT_BG,
            (false, false) => DAY_BG,
        };
        let content_origin = (self.content_rect.x, self.content_rect.y);
        let views = [(View::Content, content_origin), (View::Chrome, (0, 0))];
        let layers: Vec<Layer> = views
            .into_iter()
            .filter(|(view, _)| page || *view == View::Chrome)
            .filter_map(|(view, origin)| Some((self.engine.texture(view)?, origin)))
            .map(|(surface, origin)| Layer {
                texture: surface.texture,
                size: surface.size,
                origin,
                alpha: Alpha::Premultiplied,
            })
            .collect();
        self.compositor.draw(size, underlay, &layers);
    }

    /// Shows the window. `presented`: a frame was just presented; if not,
    /// one is drawn first.
    fn show(&mut self, presented: bool) {
        if std::mem::replace(&mut self.shown, true) {
            return;
        }
        if !presented {
            self.draw();
            self.engine.present();
        }
        let mut timeline = self.host.timeline.borrow_mut();
        timeline.record(Mark::WindowShown, Instant::now());
        drop(timeline);
        self.host.window.set_visible(true);
        self.host.write_startup_log(&self.host.timeline.borrow());
        self.needs_composite = true;
        self.host.window.request_redraw();
    }

    fn capture(&mut self, dir: &PathBuf) {
        let ready = self
            .host
            .ready_at
            .get()
            .is_some_and(|at| at.elapsed() >= CAPTURE_DELAY);
        if ready && !self.captured {
            self.captured = true;
            save(dir, "frame.png", self.engine.read_window());
            save(dir, "chrome.png", self.engine.read_surface(View::Chrome));
            save(dir, "content.png", self.engine.read_surface(View::Content));
        }
        if self.resize_captures > 0
            && let Some(Phase::Resize(step)) = self.bench.as_ref().map(Bench::phase)
        {
            let frame = FRAMES_AFTER_RESIZE - self.resize_captures;
            self.resize_captures -= 1;
            save(
                dir,
                &format!("resize-{step}-frame-{frame}.png"),
                self.engine.read_window(),
            );
        }
    }

    /// Queues an event for the chrome page: the events of one pass of
    /// `after_spin` go in one script, at its end (see `events`). Callers run
    /// inside `user_event` or `window_event`, both of which end with
    /// `after_spin`.
    fn send(&mut self, event: Event) {
        self.events.push(event);
    }

    /// Work left by Servo's callbacks: the chrome's commands, keys the page
    /// did not use.
    fn after_spin(&mut self, event_loop: &ActiveEventLoop) {
        // Tabs pages opened first: their pages' first changes follow.
        for opened in self.engine.take_opened_tabs() {
            if self
                .tabs
                .insert(opened.tab, Place::After(opened.opener))
                .is_some()
            {
                self.navs.insert(opened.tab, Navigation::new());
                self.tabs_dirty = true;
                if !opened.background {
                    self.activate(opened.tab);
                }
            } else {
                self.engine.close_tab(opened.tab);
            }
        }
        let changes = std::mem::take(&mut *self.host.page_changes.borrow_mut());
        let active = self.tabs.active();
        for (tab, change) in changes {
            if let Some(nav) = self.navs.get_mut(&tab) {
                let was_blank = nav.blank();
                nav.apply(change);
                if was_blank && !nav.blank() && Some(tab) == active {
                    self.content_painted = false;
                }
            }
        }
        let closed = std::mem::take(&mut *self.host.closed_by_page.borrow_mut());
        for tab in closed {
            self.close_tab(tab, event_loop);
        }
        let notes = std::mem::take(&mut *self.host.notes.borrow_mut());
        for note in notes {
            self.handle_note(note);
        }
        if !self.chrome_synced && self.host.chrome_loaded.get() {
            self.chrome_synced = true;
            self.send(Event::Maximized {
                on: self.frame.maximized(),
            });
            self.send_compact();
            self.tabs_dirty = true;
            for (tab, nav) in &mut self.navs {
                self.events.push(Event::Tab {
                    tab: *tab,
                    events: nav.all_events(),
                });
            }
            // A start without a URL: typing goes to the address field; with
            // one, to the page (the chrome webview starts focused).
            if self.active_nav().is_some_and(Navigation::blank) {
                self.focus_address();
            } else {
                self.engine.set_focus(View::Content);
                self.blur_address();
            }
        }
        if self.ipc_bench && !self.ipc_bench_started && self.host.ready_at.get().is_some() {
            self.ipc_bench_started = true;
            self.send(Event::IpcBench {
                count: IPC_BENCH_COUNT,
            });
        }
        for request in self.engine.take_ipc_requests() {
            let result = self.command(request.command.clone(), event_loop);
            request.reply(result);
        }
        let keys = std::mem::take(&mut *self.host.unhandled_keys.borrow_mut());
        for key in keys {
            if let Some(shortcut) = shortcuts::shortcut(&key, shortcuts::Phase::AfterPage) {
                self.run_shortcut(shortcut, event_loop);
            }
        }
        // A click on a card, a closed tab or a page's own switch ended the
        // Ctrl+Tab cycle: the overlay goes with it.
        if !self.tabs.cycling() {
            self.close_switcher();
        }
        if self.chrome_synced {
            if std::mem::take(&mut self.tabs_dirty) {
                // Before the pages' events: the chrome adds a row per tab.
                self.events.insert(
                    0,
                    Event::Tabs {
                        order: self.tabs.order(),
                        active: self.tabs.active(),
                    },
                );
            }
            let mut events = Vec::new();
            for (tab, nav) in &mut self.navs {
                let changes = nav.take_events();
                if !changes.is_empty() {
                    events.push(Event::Tab {
                        tab: *tab,
                        events: changes,
                    });
                }
            }
            for event in events {
                self.send(event);
            }
            self.sync_control();
            // One script for all of this pass's events, before the next
            // input reaches the chrome (a key right after Ctrl+T must find
            // the address field focused).
            if !self.events.is_empty() {
                self.engine.dispatch(&std::mem::take(&mut self.events));
            }
        } else {
            // The chrome gets the whole state once it has loaded.
            self.events.clear();
        }
    }

    fn handle_note(&mut self, note: Note) {
        match note {
            Note::ControlShown(tab, id, control) => {
                if cfg!(debug_assertions) {
                    eprintln!("hune: control {id} of tab {tab:?}");
                }
                if !self.tabs.contains(tab) {
                    self.engine.dismiss_control(id);
                    return;
                }
                for id in self.controls.push(tab, id, control, Instant::now()) {
                    self.engine.dismiss_control(id);
                }
            }
            Note::ControlHidden(tab, id) => self.controls.remove(tab, id),
            Note::Files(tab, id, request) => {
                // The engine let it through only just after a click or a
                // key in the page; it must also be the tab on screen, in
                // the focused window.
                let shown = self.tabs.active() == Some(tab) && self.host.window.has_focus();
                if !shown {
                    eprintln!(
                        "{} a file picker from a hidden tab or an unfocused window",
                        hune_engine::SECURITY_LOG
                    );
                }
                let paths = shown.then(|| self.pick_files(&request)).flatten();
                self.engine.resolve_files(id, paths);
            }
            Note::InputMethod(view, area) => {
                let window = &self.host.window;
                window.set_ime_allowed(area.is_some());
                if let Some([x, y, width, height]) = area {
                    let (dx, dy) = match view {
                        View::Content => (self.content_rect.x, self.content_rect.y),
                        View::Chrome => (0, 0),
                    };
                    window.set_ime_cursor_area(
                        PhysicalPosition::new(x + dx, y + dy),
                        PhysicalSize::new(width.max(1) as u32, height.max(1) as u32),
                    );
                }
            }
            Note::Crashed(tab) => {
                self.crashed.insert(tab);
                for id in self.controls.close_tab(tab) {
                    self.engine.dismiss_control(id);
                }
                self.send(Event::Tab {
                    tab,
                    events: vec![Event::Crashed { on: true }],
                });
            }
        }
    }

    /// The system's file dialog, modal to the window. Nothing is chosen
    /// unless the user picks it.
    #[cfg(not(windows))]
    fn pick_files(&self, _request: &FileRequest) -> Option<Vec<std::path::PathBuf>> {
        None
    }

    #[cfg(windows)]
    fn pick_files(&self, request: &FileRequest) -> Option<Vec<std::path::PathBuf>> {
        let mut dialog = rfd::FileDialog::new().set_parent(&self.host.window);
        if !request.extensions.is_empty() {
            dialog = dialog.add_filter("Accepted files", &request.extensions);
        }
        if request.multiple {
            dialog.pick_files()
        } else {
            dialog.pick_file().map(|path| vec![path])
        }
    }

    /// Tells the chrome which control the active tab shows, when it
    /// changed. The chrome takes the keyboard while one is shown.
    fn sync_control(&mut self) {
        if !self.chrome_synced {
            return;
        }
        let Some(tab) = self.tabs.active() else {
            return;
        };
        let front = self.controls.front(tab);
        let id = front.map(|(id, _)| id);
        if self.control_sent == Some((tab, id)) {
            return;
        }
        let control = front.map(|(_, control)| control.clone());
        self.control_sent = Some((tab, id));
        if control.is_some() {
            if let Some(view) = self.pointer.focus(View::Chrome) {
                self.engine.set_focus(view);
                self.control_took_focus = true;
            }
        } else if std::mem::take(&mut self.control_took_focus)
            && let Some(view) = self.pointer.focus(View::Content)
        {
            // Answered, withdrawn by the page, or its tab left the screen:
            // the keyboard goes back to the page.
            self.engine.set_focus(view);
        }
        self.send(Event::Control { tab, id, control });
    }

    /// The user navigates tab `tab`: its dialogs and menus go, and a
    /// crashed page is given another try.
    fn user_navigated(&mut self, tab: TabId) {
        for id in self.controls.navigated(tab) {
            self.engine.dismiss_control(id);
        }
        if self.crashed.remove(&tab) {
            self.send(Event::Tab {
                tab,
                events: vec![Event::Crashed { on: false }],
            });
        }
    }

    /// A step of the system IME, to the webview with the keyboard.
    fn ime(&mut self, ime: Ime) {
        let view = self.pointer.focused();
        match ime {
            Ime::Enabled => {}
            Ime::Preedit(text, _) => {
                if !self.composing {
                    if text.is_empty() {
                        return;
                    }
                    self.composing = true;
                    self.engine.composition(view, Composition::Start);
                }
                self.engine.composition(view, Composition::Update(text));
            }
            Ime::Commit(text) => {
                if !self.composing {
                    self.engine.composition(view, Composition::Start);
                }
                self.composing = false;
                self.engine.composition(view, Composition::End(text));
            }
            Ime::Disabled => {
                if std::mem::take(&mut self.composing) {
                    self.engine.composition(view, Composition::Dismissed);
                }
            }
        }
    }

    fn active_nav(&self) -> Option<&Navigation> {
        self.navs.get(&self.tabs.active()?)
    }

    /// Opens `url` in a new tab at `place`; shown if `show`. None if the
    /// window is full.
    fn new_tab(&mut self, url: Url, place: Place, show: bool) -> Option<TabId> {
        if !self.tabs.has_room() {
            eprintln!("hune: no new tab: the window is full");
            return None;
        }
        let tab = self.engine.open_tab(url);
        self.tabs.insert(tab, place);
        self.navs.insert(tab, Navigation::new());
        if show {
            self.activate(tab);
        }
        self.tabs_dirty = true;
        Some(tab)
    }

    /// Ctrl+T, the new tab button: an empty tab at the end, the address
    /// field focused (`show_active`).
    fn open_empty_tab(&mut self) {
        if let Ok(url) = Url::parse(NEW_TAB_URL) {
            self.new_tab(url, Place::End, true);
        }
    }

    fn focus_address(&mut self) {
        self.control_took_focus = false;
        // In compact mode the field is hidden with the title bar.
        if self.compact.reveal(Part::Bar, Instant::now()) {
            self.send_compact();
        }
        if let Some(view) = self.pointer.focus(View::Chrome) {
            self.engine.set_focus(view);
        }
        self.send(Event::FocusAddress);
    }

    /// The keyboard goes to the page; the address field lets go.
    fn focus_page(&mut self) {
        if let Some(view) = self.pointer.focus(View::Content) {
            self.engine.set_focus(view);
            self.blur_address();
        }
    }

    /// The address field lets go; in compact mode the title bar no longer
    /// waits for it.
    fn blur_address(&mut self) {
        self.compact.hold(Part::Bar, false, Instant::now());
        self.send(Event::BlurAddress);
    }

    fn activate(&mut self, tab: TabId) {
        if self.tabs.activate(tab) {
            self.show_active();
        }
    }

    /// Shows the model's active tab, if the engine shows another. An empty
    /// tab gets the address field focused, a page the keyboard.
    fn show_active(&mut self) {
        let Some(tab) = self.tabs.active() else {
            return;
        };
        if self.engine.active_tab() != Some(tab) {
            if let Some(leaving) = self.engine.active_tab() {
                self.capture_thumbnail(leaving);
            }
            // The page left behind ends its hover state.
            self.engine.pointer_left(View::Content);
            self.shown_frames = self.host.content_frames.get();
            self.switch_started = Some((Instant::now(), self.shown_frames));
            self.engine.show_tab(tab);
            self.content_painted = false;
            if self.navs.get(&tab).is_some_and(Navigation::blank) {
                self.focus_address();
            } else {
                // The engine's new tab has no focus yet: give it, whichever
                // view the model says had the keyboard.
                self.pointer.focus(View::Content);
                self.engine.set_focus(View::Content);
                self.blur_address();
            }
            self.needs_composite = true;
            self.host.window.request_redraw();
        }
        self.tabs_dirty = true;
    }

    /// Closes `tab`. The last tab never closes the window while it shows a
    /// page: an empty tab takes its place, and closing that one closes the
    /// window (no dialog; nothing is lost that Ctrl+Shift+T cannot bring
    /// back, until the window closes).
    fn close_tab(&mut self, tab: TabId, event_loop: &ActiveEventLoop) {
        let Some(nav) = self.navs.get(&tab) else {
            return;
        };
        let (url, title) = match nav.url().filter(|url| url.as_str() != NEW_TAB_URL) {
            Some(url) => (url.to_string(), nav.state().title.clone()),
            None => (String::new(), String::new()),
        };
        if self.tabs.len() == 1 {
            if url.is_empty() {
                event_loop.exit();
                return;
            }
            self.open_empty_tab();
        }
        self.tabs.close(tab, &url, &title);
        for id in self.controls.close_tab(tab) {
            self.engine.dismiss_control(id);
        }
        self.crashed.remove(&tab);
        self.thumbnails.remove(tab);
        self.engine.close_tab(tab);
        self.navs.remove(&tab);
        self.show_active();
    }

    /// Ctrl+Shift+T: the last closed tab, where it was.
    fn reopen_tab(&mut self) {
        while let Some(closed) = self.tabs.reopen() {
            if let Ok(url) = Url::parse(&closed.url) {
                self.new_tab(url, Place::At(closed.index), true);
                return;
            }
        }
    }

    /// Opens what the user typed or pasted, resolved to an address or a
    /// search. Replies with the URL it opens.
    fn open(&mut self, resolved: Result<Resolved, Refused>) -> Result<String, ipc::Error> {
        let resolved = resolved.map_err(|refused| {
            ipc::Error::Refused(match refused {
                Refused::Empty => "nothing to open".to_owned(),
                Refused::Scheme(scheme) => {
                    format!("{scheme}: URLs do not open from the address field")
                }
                Refused::TooLong => "too long for an address".to_owned(),
                Refused::RemoteFile => "files on another machine do not open".to_owned(),
                Refused::NotAnAddress => {
                    "the clipboard holds text, not an address: paste it to search it".to_owned()
                }
            })
        })?;
        let url = resolved.url().clone();
        let reply = ipc::opened_reply(url.as_str());
        // With no tab open, the address opens in a new one.
        let tab = match self.tabs.active() {
            Some(tab) => {
                self.user_navigated(tab);
                self.engine.load(tab, url.clone());
                tab
            }
            None => self
                .new_tab(url.clone(), Place::End, true)
                .ok_or_else(|| ipc::Error::Refused("the window is full".to_owned()))?,
        };
        if let Some(nav) = self.navs.get_mut(&tab) {
            nav.user_opened(url);
        }
        // The keyboard goes to the page, as after Enter in any browser.
        self.focus_page();
        Ok(reply)
    }

    fn reload(&mut self) {
        let Some(tab) = self.tabs.active() else {
            return;
        };
        self.user_navigated(tab);
        self.engine.reload(tab);
        if let Some(nav) = self.navs.get_mut(&tab) {
            nav.user_started();
        }
    }

    fn go_back(&mut self) {
        if let Some(tab) = self.tabs.active() {
            self.user_navigated(tab);
            self.engine.go_back(tab);
        }
    }

    fn go_forward(&mut self) {
        if let Some(tab) = self.tabs.active() {
            self.user_navigated(tab);
            self.engine.go_forward(tab);
        }
    }

    /// Stops a loading document. Before the response of a load the user
    /// started there is nothing Servo 0.8.0 can stop: the load goes on and
    /// the chrome keeps showing it (`Navigation::stoppable`).
    fn stop(&mut self) {
        let Some(tab) = self.tabs.active() else {
            return;
        };
        let Some(nav) = self.navs.get_mut(&tab) else {
            return;
        };
        if nav.stoppable() {
            self.engine.stop(tab);
            nav.user_stopped();
        } else if nav.loading() {
            eprintln!("hune: stop: no response yet, nothing to stop (Servo 0.8.0)");
        }
    }

    /// Copies the page's URL without its trackers (`omnibox::clean_url`).
    fn copy_clean_url(&mut self) {
        let Some(url) = self
            .active_nav()
            .and_then(Navigation::url)
            .map(omnibox::clean_url)
        else {
            return;
        };
        match arboard::Clipboard::new().and_then(|mut clipboard| clipboard.set_text(url.as_str())) {
            Ok(()) => self.send(Event::UrlCopied),
            Err(error) => eprintln!("hune: could not copy the URL: {error}"),
        }
    }

    /// Runs a command from the chrome page.
    fn command(
        &mut self,
        command: Command,
        event_loop: &ActiveEventLoop,
    ) -> Result<String, ipc::Error> {
        let window = &self.host.window;
        match command {
            Command::Navigate(Address { input }) => {
                let engine = self.config.search_engine();
                return self.open(omnibox::resolve_with(&input, engine));
            }
            Command::PasteAndGo => {
                let text = arboard::Clipboard::new()
                    .and_then(|mut clipboard| clipboard.get_text())
                    .map_err(|_| ipc::Error::Refused("no text in the clipboard".to_owned()))?;
                let engine = self.config.search_engine();
                return self.open(omnibox::resolve_pasted_with(&text, engine));
            }
            Command::ClearData(data) => clear_data(&self.engine, &self.profile_root, &data),
            Command::Ping => {}
            Command::HitRegions(Regions(regions)) => {
                self.frame.set_regions(regions);
                self.apply_layout();
            }
            Command::Minimize => window.set_minimized(true),
            Command::ToggleMaximize => window.set_maximized(!window.is_maximized()),
            Command::Close => event_loop.exit(),
            Command::Back => self.go_back(),
            Command::Forward => self.go_forward(),
            Command::Reload => self.reload(),
            Command::Stop => self.stop(),
            Command::NewTab => self.open_empty_tab(),
            Command::ReopenTab => self.reopen_tab(),
            Command::ActivateTab(TabArgument { tab }) => {
                let tab = TabId(tab);
                if !self.tabs.contains(tab) {
                    return Err(ipc::Error::Refused("no such tab".to_owned()));
                }
                self.activate(tab);
            }
            Command::CloseTab(TabArgument { tab }) => {
                let tab = TabId(tab);
                if !self.tabs.contains(tab) {
                    return Err(ipc::Error::Refused("no such tab".to_owned()));
                }
                self.close_tab(tab, event_loop);
            }
            Command::ControlAnswer(ControlAnswer {
                tab,
                control,
                answer,
            }) => {
                let resolution = self
                    .controls
                    .answer(TabId(tab), control, answer, Instant::now())
                    .map_err(|_| ipc::Error::Refused("no such control".to_owned()))?;
                self.engine.resolve_control(control, resolution);
                // The keyboard goes back to the page if the control took it.
                self.sync_control();
            }
            Command::MoveTab(MoveTab { tab, to }) => {
                if !self.tabs.move_to(TabId(tab), to) {
                    return Err(ipc::Error::Refused("no such tab".to_owned()));
                }
                self.tabs_dirty = true;
            }
            Command::SetCompact(CompactArgument { mode }) => {
                if self.compact.set_mode(mode) {
                    self.send_compact();
                }
            }
            Command::ToggleCompact => self.toggle_compact(),
            Command::AddressFocus(OnArgument { on }) => {
                self.compact.hold(Part::Bar, on, Instant::now());
            }
            Command::FocusPage => {
                if self.active_nav().is_some_and(|nav| !nav.blank()) {
                    self.focus_page();
                }
            }
            Command::IpcBench(report) => {
                if !self.ipc_bench {
                    return Err(ipc::Error::Disabled);
                }
                let samples = report
                    .samples
                    .iter()
                    .filter_map(|ms| Duration::try_from_secs_f64(ms / 1000.0).ok())
                    .take(ipc::MAX_SAMPLES)
                    .collect::<Vec<_>>();
                let summary = Summary::of(&samples)
                    .ok_or_else(|| ipc::Error::Malformed("no samples".to_owned()))?;
                write_local_log(
                    "bench.log",
                    &format!(
                        "--- ipc round trip (ping), {}\n{summary}\n",
                        page_name(&self.host.url)
                    ),
                );
                event_loop.exit();
            }
        }
        Ok("{}".to_owned())
    }

    /// Places the content webview in the chrome's card, and the maximize
    /// button's rectangle in the Snap Layouts hook.
    fn apply_layout(&mut self) {
        let rect = self.frame.content_rect();
        if rect != self.content_rect {
            if (rect.width, rect.height) != (self.content_rect.width, self.content_rect.height) {
                self.engine
                    .resize_view(View::Content, rect.width, rect.height);
            }
            self.content_rect = rect;
            self.needs_composite = true;
            self.host.window.request_redraw();
        }
        if let Some(snap_layouts) = &self.snap_layouts {
            let rect = self.frame.maximize_rect().map(|rect| ClientRect {
                left: rect.x.round() as i32,
                top: rect.y.round() as i32,
                right: (rect.x + rect.width).round() as i32,
                bottom: (rect.y + rect.height).round() as i32,
            });
            snap_layouts.set_maximize_button(rect);
        }
    }

    fn resized(&mut self, size: PhysicalSize<u32>) {
        // Minimized: nothing to draw, and the tabs keep their size.
        if size.width == 0 || size.height == 0 {
            return;
        }
        self.engine.resize_window(size.width, size.height);
        // ANGLE resizes the swap chain only after a present: present a frame
        // once now, so the next one is drawn at the new size instead of
        // being stretched (M1, "Resize"). Drawn first: the back buffer may
        // never have held one (a black frame at startup).
        self.draw();
        self.engine.present();
        self.frame.set_size((size.width, size.height));
        let maximized = self.host.window.is_maximized();
        if maximized != self.frame.maximized() {
            self.frame.set_maximized(maximized);
            self.send(Event::Maximized { on: maximized });
        }
        self.apply_layout();
        self.needs_composite = true;
        self.host.window.request_redraw();
    }

    fn set_dark(&mut self, dark: bool) {
        self.dark = self.forced_dark.unwrap_or(dark);
        self.engine.set_dark(self.dark);
        self.needs_composite = true;
    }

    /// Sends one routed pointer event: "left" first, then the event.
    fn deliver(&self, route: Route, send: impl FnOnce(&Engine, Delivery)) {
        if let Some(view) = route.left {
            self.engine.pointer_left(view);
        }
        if let Some(view) = route.focus {
            self.engine.set_focus(view);
        }
        if let Some(delivery) = route.delivery {
            send(&self.engine, delivery);
        }
    }

    fn pointer_moved(&mut self, x: f32, y: f32) {
        let scale = self.frame.scale();
        self.compact
            .pointer_moved(x / scale, y / scale, Instant::now());
        let route = self.pointer.moved(&self.frame, x, y);
        self.deliver(route, |engine, at| {
            engine.pointer_moved(at.view, at.x, at.y)
        });
        let hover = match route.delivery {
            Some(delivery) => Hover::View(delivery.view),
            None => match self.frame.hit_test(x, y) {
                hune_core::frame::Hit::Resize(edge) => Hover::Resize(edge),
                _ => Hover::Nothing,
            },
        };
        self.host.set_hover(hover);
    }

    fn mouse_input(
        &mut self,
        button: winit::event::MouseButton,
        state: ElementState,
        x: f32,
        y: f32,
    ) {
        let button = match button {
            winit::event::MouseButton::Left => MouseButton::Primary,
            winit::event::MouseButton::Right => MouseButton::Secondary,
            winit::event::MouseButton::Middle => MouseButton::Middle,
            winit::event::MouseButton::Back => MouseButton::Back,
            winit::event::MouseButton::Forward => MouseButton::Forward,
            winit::event::MouseButton::Other(_) => return,
        };
        let primary = button == MouseButton::Primary;
        let pressed = state == ElementState::Pressed;
        let route = if pressed {
            self.pointer
                .pressed(&self.frame, x, y, primary, Instant::now())
        } else {
            self.pointer.released(&self.frame, x, y)
        };
        self.deliver(route, |engine, at| {
            engine.mouse_button(at.view, button, pressed, at.x, at.y);
        });
        // A press in the page, or on the title bar or the sidebar's empty
        // parts: the address field lets go, and the page has the keyboard.
        if route.focus == Some(View::Content) {
            self.blur_address();
        } else if matches!(route.action, Some(Action::Move | Action::ToggleMaximize)) {
            self.focus_page();
        }
        let window = &self.host.window;
        let result = match route.action {
            None => Ok(()),
            Some(Action::Move) => window.drag_window(),
            Some(Action::Resize(edge)) => window.drag_resize_window(resize_direction(edge)),
            Some(Action::ToggleMaximize) => {
                window.set_maximized(!window.is_maximized());
                Ok(())
            }
        };
        if let Err(error) = result {
            eprintln!("hune: could not move or resize the window: {error}");
        }
    }

    /// The window gained or lost the system focus. Lost: no webview keeps
    /// the keyboard, and a Ctrl+Tab cycle is cancelled (its Ctrl release
    /// goes to another window).
    fn focused(&mut self, focused: bool) {
        if focused {
            self.engine.set_focus(self.pointer.focused());
        } else {
            // The releases of keys held now (Alt of Alt+Tab) go to the other
            // window: the page hears them here, or it thinks they stay down.
            let view = self.pointer.focused();
            for release in keyutils::modifier_releases(self.modifiers) {
                self.engine.key(view, release);
            }
            // A Ctrl+Tab cycle ends where it started: the user went
            // elsewhere (Ctrl+Escape, which Windows takes for its Start
            // menu, lands here too).
            self.tabs.cancel_cycle();
            self.close_switcher();
            self.engine.blur_all();
            self.modifiers = ModifiersState::empty();
        }
    }

    fn key(&mut self, event: KeyboardEvent, event_loop: &ActiveEventLoop) {
        // Escape during Ctrl+Tab: back where the cycle started.
        if self.tabs.cycling()
            && event.state == KeyState::Down
            && event.key == Key::Named(NamedKey::Escape)
        {
            self.tabs.cancel_cycle();
            self.close_switcher();
            return;
        }
        match shortcuts::shortcut(&event, shortcuts::Phase::BeforePage) {
            Some(shortcut) => self.run_shortcut(shortcut, event_loop),
            None => self.engine.key(self.pointer.focused(), event),
        }
    }

    fn run_shortcut(&mut self, shortcut: Shortcut, event_loop: &ActiveEventLoop) {
        match shortcut {
            Shortcut::FocusAddressBar => self.focus_address(),
            Shortcut::CloseTab => {
                if let Some(tab) = self.tabs.active() {
                    self.close_tab(tab, event_loop);
                }
            }
            Shortcut::NewTab => self.open_empty_tab(),
            Shortcut::ReopenTab => self.reopen_tab(),
            Shortcut::NextRecentTab | Shortcut::PreviousRecentTab => {
                let backward = shortcut == Shortcut::PreviousRecentTab;
                if let Some(selected) = self.tabs.cycle(backward) {
                    match self.switcher.press(Instant::now()) {
                        Step::Wait => {}
                        Step::Open => self.open_switcher(),
                        Step::Select => self.send(Event::SwitcherSelect { tab: selected }),
                    }
                }
            }
            Shortcut::NextTab | Shortcut::PreviousTab => {
                if let Some(tab) = self.tabs.step(shortcut == Shortcut::PreviousTab) {
                    self.activate(tab);
                }
            }
            Shortcut::SelectTab(n) => {
                if let Some(tab) = self.tabs.nth(n) {
                    self.activate(tab);
                }
            }
            Shortcut::Reload => self.reload(),
            Shortcut::Back => self.go_back(),
            Shortcut::Forward => self.go_forward(),
            Shortcut::Stop => self.stop(),
            Shortcut::CopyCleanUrl => self.copy_clean_url(),
            Shortcut::ToggleCompact => self.toggle_compact(),
        }
    }

    /// Keeps a small image of `tab`'s page, which the content surface
    /// shows now (call before another tab is shown in it). Nothing for an
    /// empty or crashed tab, or a page that has not painted.
    fn capture_thumbnail(&mut self, tab: TabId) {
        let page = self.content_painted
            && self.host.content_frames.get() > self.shown_frames
            && self.engine.active_tab() == Some(tab)
            && !self.crashed.contains(&tab)
            && self.navs.get(&tab).is_some_and(|nav| !nav.blank());
        let Some(surface) = page.then(|| self.engine.texture(View::Content)).flatten() else {
            self.thumbnails.remove(tab);
            return;
        };
        let start = Instant::now();
        let (width, height) = switcher::THUMBNAIL_SIZE;
        self.engine.begin_window_frame();
        let jpeg = self
            .compositor
            .thumbnail(
                surface.texture,
                surface.size,
                self.painted_size,
                (width, height),
            )
            .and_then(|rgba| thumbnail::encode(&rgba, width, height));
        let bytes = jpeg.as_ref().map_or(0, Vec::len);
        match jpeg {
            Some(jpeg) => {
                self.thumbnails.put(tab, jpeg, self.tabs.mru());
            }
            None => self.thumbnails.remove(tab),
        }
        if !self.timings {
            return;
        }
        eprintln!(
            "hune: thumbnail: {:.2} ms, {bytes} bytes, {} held, {} bytes in all",
            start.elapsed().as_secs_f64() * 1000.0,
            self.thumbnails.len(),
            self.thumbnails.bytes()
        );
    }

    /// Shows the switcher's cards: the tabs in the order the cycle walks,
    /// the most recent ones with their thumbnail. The tab on screen gets a
    /// fresh one first.
    fn open_switcher(&mut self) {
        let (Some(order), Some(selected)) = (self.tabs.cycle_order(), self.tabs.selected()) else {
            return;
        };
        let order = order.to_vec();
        if let Some(active) = self.tabs.active() {
            self.capture_thumbnail(active);
        }
        // Thumbnails while the script stays within its budget (12 of the
        // largest size fit; the rest of the card is a few bytes).
        let mut room = switcher::MAX_EVENT_BYTES - 64 * order.len();
        let cards = order
            .into_iter()
            .map(|tab| {
                let thumbnail = self
                    .thumbnails
                    .get(tab)
                    .map(thumbnail::data_url)
                    .filter(|url| url.len() <= room);
                room -= thumbnail.as_ref().map_or(0, String::len);
                Card { tab, thumbnail }
            })
            .collect();
        self.switcher_opened = Some(Instant::now());
        self.send(Event::Switcher { cards, selected });
    }

    /// Ctrl was released: the selected tab is shown and the overlay
    /// closes.
    fn end_switch(&mut self) {
        if self.tabs.end_cycle().is_some() {
            self.show_active();
        }
        self.close_switcher();
    }

    fn close_switcher(&mut self) {
        if self.switcher.close() {
            self.switcher_opened = None;
            self.send(Event::SwitcherClose);
        }
    }

    /// Queues `config.toml` for the writer thread.
    fn save_settings(&self) {
        let write = hune_storage::Write::Config(self.config.clone());
        if !self.storage.send(write) {
            eprintln!("hune: settings not saved: the storage queue is full");
        }
    }

    fn toggle_compact(&mut self) {
        self.compact.toggle();
        self.send_compact();
    }

    fn send_compact(&mut self) {
        if self.config.compact != self.compact.mode() {
            self.config.compact = self.compact.mode();
            self.save_settings();
        }
        self.send(Event::Compact {
            mode: self.compact.mode(),
            side: self.compact.revealed(Part::Side),
            bar: self.compact.revealed(Part::Bar),
        });
    }

    /// Timers: the switcher's hold, compact mode's reveal and hide delays.
    /// Returns whether something changed.
    fn tick(&mut self, now: Instant) -> bool {
        let mut changed = false;
        if self.switcher.tick(now) {
            self.open_switcher();
            changed = true;
        }
        if self.compact.tick(now) {
            self.send_compact();
            changed = true;
        }
        changed
    }

    /// When [`Running::tick`] next has something to do.
    fn deadline(&self) -> Option<Instant> {
        match (self.switcher.deadline(), self.compact.deadline()) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        }
    }

    fn maximize_button(&mut self, event: MaximizeButtonEvent) {
        match event {
            MaximizeButtonEvent::Hover(on) => {
                self.send(Event::MaximizeHover { on });
                if on {
                    self.host.set_hover(Hover::Nothing);
                }
            }
            MaximizeButtonEvent::Pressed => {}
            MaximizeButtonEvent::Clicked => {
                let window = &self.host.window;
                window.set_maximized(!window.is_maximized());
            }
        }
    }
}

fn resize_direction(edge: ResizeEdge) -> ResizeDirection {
    match edge {
        ResizeEdge::North => ResizeDirection::North,
        ResizeEdge::South => ResizeDirection::South,
        ResizeEdge::East => ResizeDirection::East,
        ResizeEdge::West => ResizeDirection::West,
        ResizeEdge::NorthEast => ResizeDirection::NorthEast,
        ResizeEdge::NorthWest => ResizeDirection::NorthWest,
        ResizeEdge::SouthEast => ResizeDirection::SouthEast,
        ResizeEdge::SouthWest => ResizeDirection::SouthWest,
    }
}

/// winit names cursors as CSS does. `None` hides the cursor.
fn cursor_icon(cursor: Cursor) -> Option<CursorIcon> {
    Some(match cursor {
        Cursor::None => return None,
        Cursor::Default => CursorIcon::Default,
        Cursor::Pointer => CursorIcon::Pointer,
        Cursor::ContextMenu => CursorIcon::ContextMenu,
        Cursor::Help => CursorIcon::Help,
        Cursor::Progress => CursorIcon::Progress,
        Cursor::Wait => CursorIcon::Wait,
        Cursor::Cell => CursorIcon::Cell,
        Cursor::Crosshair => CursorIcon::Crosshair,
        Cursor::Text => CursorIcon::Text,
        Cursor::VerticalText => CursorIcon::VerticalText,
        Cursor::Alias => CursorIcon::Alias,
        Cursor::Copy => CursorIcon::Copy,
        Cursor::Move => CursorIcon::Move,
        Cursor::NoDrop => CursorIcon::NoDrop,
        Cursor::NotAllowed => CursorIcon::NotAllowed,
        Cursor::Grab => CursorIcon::Grab,
        Cursor::Grabbing => CursorIcon::Grabbing,
        Cursor::EResize => CursorIcon::EResize,
        Cursor::NResize => CursorIcon::NResize,
        Cursor::NeResize => CursorIcon::NeResize,
        Cursor::NwResize => CursorIcon::NwResize,
        Cursor::SResize => CursorIcon::SResize,
        Cursor::SeResize => CursorIcon::SeResize,
        Cursor::SwResize => CursorIcon::SwResize,
        Cursor::WResize => CursorIcon::WResize,
        Cursor::EwResize => CursorIcon::EwResize,
        Cursor::NsResize => CursorIcon::NsResize,
        Cursor::NeswResize => CursorIcon::NeswResize,
        Cursor::NwseResize => CursorIcon::NwseResize,
        Cursor::ColResize => CursorIcon::ColResize,
        Cursor::RowResize => CursorIcon::RowResize,
        Cursor::AllScroll => CursorIcon::AllScroll,
        Cursor::ZoomIn => CursorIcon::ZoomIn,
        Cursor::ZoomOut => CursorIcon::ZoomOut,
    })
}

fn save(dir: &PathBuf, name: &str, image: Option<hune_engine::RgbaImage>) {
    let result = match image {
        Some(image) => fs::create_dir_all(dir)
            .map_err(|error| error.to_string())
            .and_then(|()| image.save(dir.join(name)).map_err(|e| e.to_string())),
        None => Err("nothing to read".to_owned()),
    };
    if let Err(error) = result {
        eprintln!("hune: could not save {name}: {error}");
    }
}

/// The window's `HWND`, for the Snap Layouts hook.
fn hwnd(window: &Window) -> Option<isize> {
    match window.window_handle().ok()?.as_raw() {
        RawWindowHandle::Win32(handle) => Some(handle.hwnd.get()),
        _ => None,
    }
}

fn window_attributes(size: Option<(u32, u32)>) -> winit::window::WindowAttributes {
    let attributes = Window::default_attributes()
        .with_title("Hune")
        .with_decorations(false)
        // Shown on the chrome's first frame (`SHOW_TIMEOUT`).
        .with_visible(false)
        .with_min_inner_size(LogicalSize::new(480.0, 320.0));
    let attributes = match size {
        Some((width, height)) => attributes.with_inner_size(PhysicalSize::new(width, height)),
        None => attributes.with_inner_size(LogicalSize::new(1280.0, 800.0)),
    };
    #[cfg(windows)]
    let attributes = {
        use winit::platform::windows::{CornerPreference, WindowAttributesExtWindows};
        // The system's shadow and rounded corners, kept without a title bar.
        attributes
            .with_undecorated_shadow(true)
            .with_corner_preference(CornerPreference::Round)
    };
    attributes
}

impl ApplicationHandler<UserEvent> for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.running.is_some() {
            return;
        }
        let window = match event_loop.create_window(window_attributes(self.switches.size)) {
            Ok(window) => window,
            Err(error) => {
                eprintln!("hune: could not create the window: {error}");
                event_loop.exit();
                return;
            }
        };
        let created_at = Instant::now();
        self.timeline
            .borrow_mut()
            .record(Mark::WindowCreated, created_at);

        let has_chrome = !self.switches.no_chrome;
        let host = Rc::new(Host {
            window,
            url: self.url.clone(),
            gl_renderer: RefCell::default(),
            timeline: self.timeline.clone(),
            has_chrome,
            loaded: Cell::new(false),
            chrome_loaded: Cell::new(false),
            ready_at: Cell::new(None),
            hover: Cell::new(Hover::Nothing),
            cursors: Cell::new([Cursor::Default; 2]),
            unhandled_keys: RefCell::default(),
            page_changes: RefCell::default(),
            closed_by_page: RefCell::default(),
            content_frames: Cell::new(0),
            notes: RefCell::default(),
        });
        let proxy = self.proxy.clone();
        let queued = self.wake_queued.clone();
        let waker = Arc::new(move || {
            // One wake-up at a time: `user_event` spins Servo for all of them.
            if !queued.swap(true, Ordering::AcqRel) {
                // Fails only once the event loop has exited.
                let _ = proxy.send_event(UserEvent::Wake);
            }
        });
        let chrome_url = if self.switches.spike {
            SPIKE_URL
        } else {
            CHROME_URL
        };

        let size = host.window.inner_size();
        let scale = host.window.scale_factor() as f32;
        let engine = match (event_loop.display_handle(), host.window.window_handle()) {
            (Ok(display), Ok(window)) => Engine::new(
                display,
                window,
                EngineOptions {
                    size: (size.width, size.height),
                    scale_factor: scale,
                    chrome_url: has_chrome.then_some(chrome_url),
                    surface_per_tab: self.switches.surface_per_tab,
                    allow_popups: self.switches.allow_popups,
                    gesture_on_load: self.switches.gesture_on_load,
                    data_dir: Some(self.profile.servo_dir.clone()),
                    caret_blink_ms: hune_platform_win::caret_blink_ms(),
                },
                waker,
                host.clone(),
            )
            .map_err(|error| error.to_string()),
            (Err(error), _) | (_, Err(error)) => Err(error.to_string()),
        };
        let running = engine.and_then(|engine| {
            let compositor = Compositor::new(engine.gl())?;
            Ok((engine, compositor))
        });
        let (engine, compositor) = match running {
            Ok(running) => running,
            Err(error) => {
                eprintln!("hune: could not start the engine: {error}");
                event_loop.exit();
                return;
            }
        };
        self.timeline
            .borrow_mut()
            .record(Mark::EngineReady, Instant::now());
        let renderer = engine.gl_renderer();
        eprintln!(
            "hune: GL_RENDERER {renderer}, window {}x{}, scale {scale}",
            size.width, size.height
        );
        *host.gl_renderer.borrow_mut() = renderer;

        let proxy = self.proxy.clone();
        let snap_layouts = (has_chrome && !self.switches.spike)
            .then(|| hwnd(&host.window))
            .flatten()
            .and_then(|hwnd| {
                SnapLayouts::install(hwnd, move |event| {
                    let _ = proxy.send_event(UserEvent::MaximizeButton(event));
                })
            });
        let mut frame = Frame::new((size.width, size.height), scale);
        if has_chrome && !self.switches.spike {
            frame = frame.with_default_insets(FRAME_INSETS);
        }
        frame.set_maximized(host.window.is_maximized());
        let profile = &self.profile;
        let options = hune_storage::Options::for_profile(
            &profile.profile,
            profile.lock.previous_run_unclean(),
            profile.config_invalid,
        );
        let storage = match Storage::start(options, log_storage_event) {
            Ok(storage) => storage,
            Err(error) => {
                eprintln!("hune: could not start the storage thread: {error}");
                event_loop.exit();
                return;
            }
        };
        let mut compact = Compact::new();
        compact.set_mode(profile.config.compact);
        let mut running = Running {
            compositor,
            engine,
            snap_layouts,
            host,
            bench: None,
            resize_captures: 0,
            captured: false,
            needs_composite: true,
            shown: false,
            created_at,
            chrome_delay: self.switches.chrome_delay,
            content_painted: false,
            painted_size: (0, 0),
            shown_frames: 0,
            timings: self.switches.timings,
            dark: false,
            // Not the frame's: `apply_layout` sizes the content below.
            content_rect: PixelRect {
                x: 0,
                y: 0,
                width: 0,
                height: 0,
            },
            frame,
            pointer: Pointer::new(),
            modifiers: ModifiersState::empty(),
            events: Vec::new(),
            chrome_synced: false,
            forced_dark: self.switches.dark.or(profile.config.theme.forced_dark()),
            ipc_bench: self.switches.ipc_bench && has_chrome && !self.switches.spike,
            ipc_bench_started: false,
            tabs: Tabs::new(),
            navs: HashMap::new(),
            tabs_dirty: true,
            switch_started: None,
            controls: Controls::new(),
            control_sent: None,
            crashed: HashSet::new(),
            composing: false,
            control_took_focus: false,
            switcher: Switcher::new(),
            switcher_opened: None,
            thumbnails: Thumbnails::new(),
            compact,
            config: self.profile.config.clone(),
            profile_root: self.profile.profile.root().to_owned(),
            storage,
        };
        if let Some(data) = &self.switches.clear_data {
            clear_data(&running.engine, &running.profile_root, data);
            eprintln!("hune: cleared {:?}", data.kinds);
        }
        let dark = running.host.window.theme() == Some(winit::window::Theme::Dark);
        running.set_dark(dark);
        running.apply_layout();
        let blank = Url::parse(NEW_TAB_URL).ok();
        for n in 0..self.switches.tabs {
            let url = match (&blank, n > 0 && self.switches.tabs_blank) {
                (Some(blank), true) => blank.clone(),
                _ => self.url.clone(),
            };
            running.new_tab(url, Place::End, n + 1 == self.switches.tabs);
        }
        running.switch_started = None;
        self.running = Some(running);
    }

    fn user_event(&mut self, event_loop: &ActiveEventLoop, event: UserEvent) {
        let Some(running) = &mut self.running else {
            return;
        };
        if let UserEvent::Wake = event {
            self.wake_queued.store(false, Ordering::Release);
        }
        running.engine.spin();
        if let UserEvent::MaximizeButton(event) = event {
            running.maximize_button(event);
        }
        running.after_spin(event_loop);
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        if let Some(running) = &mut self.running
            && !running.shown
        {
            // A hidden window gets no `RedrawRequested`: draw here.
            running.redraw(self.switches.capture.as_ref());
            let deadline = running.created_at + SHOW_TIMEOUT;
            if running.shown {
                event_loop.set_control_flow(ControlFlow::Wait);
            } else if Instant::now() >= deadline {
                eprintln!("hune: window shown by timeout");
                running.show(false);
                event_loop.set_control_flow(ControlFlow::Wait);
            } else {
                event_loop.set_control_flow(ControlFlow::WaitUntil(deadline));
            }
        }
        if let Some(running) = &mut self.running
            && running.shown
        {
            if running.tick(Instant::now()) {
                running.after_spin(event_loop);
            }
            event_loop.set_control_flow(match running.deadline() {
                Some(deadline) => ControlFlow::WaitUntil(deadline),
                None => ControlFlow::Wait,
            });
        }
        if !self.switches.bench {
            return;
        }
        let Some(running) = &mut self.running else {
            return;
        };
        let now = Instant::now();
        if running.bench.is_none() && running.host.ready_at.get().is_some() {
            running.bench = Some(Bench::new(now));
        }
        if let Some(bench) = &mut running.bench {
            let actions = bench.tick(now);
            if let Some(script) = actions.chrome_script {
                running.engine.run_in_chrome(script);
            }
            if let Some(dy) = actions.scroll {
                running
                    .engine
                    .wheel(View::Content, 0.0, dy, false, 640.0, 400.0);
            }
            if let Some((width, height)) = actions.resize {
                let _ = running
                    .host
                    .window
                    .request_inner_size(LogicalSize::new(width, height));
                running.resize_captures = FRAMES_AFTER_RESIZE;
                running.host.window.request_redraw();
            }
            if actions.quit {
                let size = running.host.window.inner_size();
                let report = format!(
                    "--- bench {}, window {}x{}, {}\n{}",
                    page_name(&self.url),
                    size.width,
                    size.height,
                    running.host.gl_renderer.borrow(),
                    bench.report()
                );
                write_local_log("bench.log", &report);
                event_loop.exit();
                return;
            }
            running.engine.spin();
        }
        event_loop.set_control_flow(ControlFlow::WaitUntil(now + Duration::from_millis(4)));
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        let Some(running) = &mut self.running else {
            return;
        };
        running.engine.spin();

        let (x, y) = (self.cursor.x as f32, self.cursor.y as f32);
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::RedrawRequested => running.redraw(self.switches.capture.as_ref()),
            WindowEvent::Resized(size) => running.resized(size),
            WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
                running.engine.set_scale_factor(scale_factor as f32);
                running.frame.set_scale(scale_factor as f32);
                running.apply_layout();
            }
            WindowEvent::ThemeChanged(theme) => {
                running.set_dark(theme == winit::window::Theme::Dark);
            }
            WindowEvent::CursorMoved { position, .. } => {
                self.cursor = position;
                running.pointer_moved(position.x as f32, position.y as f32);
            }
            WindowEvent::CursorLeft { .. } => {
                running.compact.pointer_left(Instant::now());
                if let Some(view) = running.pointer.left_window() {
                    running.engine.pointer_left(view);
                }
                running.host.set_hover(Hover::Nothing);
            }
            WindowEvent::MouseInput { state, button, .. } => {
                running.mouse_input(button, state, x, y);
            }
            WindowEvent::MouseWheel { delta, .. } => {
                if let Some(at) = running.pointer.wheel(&running.frame, x, y) {
                    // In device pixels: a line is LINE_HEIGHT CSS pixels.
                    let (dx, dy) = match delta {
                        MouseScrollDelta::LineDelta(dx, dy) => {
                            let line = LINE_HEIGHT * f64::from(running.frame.scale());
                            (f64::from(dx) * line, f64::from(dy) * line)
                        }
                        MouseScrollDelta::PixelDelta(delta) => (delta.x, delta.y),
                    };
                    running.engine.wheel(at.view, dx, dy, false, at.x, at.y);
                }
            }
            WindowEvent::ModifiersChanged(modifiers) => {
                running.modifiers = modifiers.state();
                // Ctrl released: the tab Ctrl+Tab reached is shown and
                // becomes the most recent.
                if !running.modifiers.control_key() {
                    running.end_switch();
                }
            }
            // Synthetic presses are the keys held when the window gets the
            // focus: the user did not press them here.
            WindowEvent::KeyboardInput {
                event,
                is_synthetic: false,
                ..
            } => {
                let event = keyutils::keyboard_event_from_winit(&event, running.modifiers);
                running.key(event, event_loop);
            }
            WindowEvent::Focused(focused) => running.focused(focused),
            WindowEvent::Ime(ime) => running.ime(ime),
            _ => {}
        }
        running.after_spin(event_loop);
    }
}

/// What the writer thread reports, on stderr. Paths and counts only: no
/// setting values, no page data.
fn log_storage_event(event: StorageEvent) {
    match event {
        StorageEvent::Opened { opened, took } => eprintln!(
            "hune: storage: hune.db {}, {:.1} ms",
            match opened {
                hune_storage::db::Opened::Created => "created".to_owned(),
                hune_storage::db::Opened::Existing { from } => format!("opened (schema {from})"),
                hune_storage::db::Opened::Recreated { moved_to } => format!(
                    "damaged, moved to {} and created again: history and bookmarks start empty",
                    moved_to.display()
                ),
            },
            took.as_secs_f64() * 1000.0
        ),
        StorageEvent::Failed(error) => eprintln!("hune: storage: hune.db not opened: {error}"),
        StorageEvent::ConfigSetAside(path) => {
            eprintln!(
                "hune: storage: the invalid config.toml was kept as {}",
                path.display()
            )
        }
        StorageEvent::ConfigNotSaved(error) => {
            eprintln!("hune: storage: config.toml not saved: {error}")
        }
        StorageEvent::WriteFailed(error) => eprintln!("hune: storage: a write failed: {error}"),
    }
}

/// The page by scheme and host only, for local logs.
fn page_name(url: &Url) -> String {
    match url.host_str() {
        Some(host) => format!("{}://{host}", url.scheme()),
        None => format!("{}:", url.scheme()),
    }
}

/// Appends the startup timeline to stderr and `%LOCALAPPDATA%\Hune\startup.log`,
/// in debug builds or with `HUNE_STARTUP_LOG=1`. Local only: Hune sends no
/// telemetry. The log names the page by scheme and host only.
fn write_startup_log(url: &Url, gl_renderer: &str, timeline: &StartupTimeline) {
    if !cfg!(debug_assertions) && std::env::var_os("HUNE_STARTUP_LOG").is_none_or(|v| v != "1") {
        return;
    }
    let entry = format!(
        "--- {}
gl_renderer {gl_renderer}
{timeline}",
        page_name(url)
    );
    write_local_log("startup.log", &entry);
}

/// Writes `entry` to stderr and appends it to `%LOCALAPPDATA%\Hune\<name>`,
/// which starts over once it passes `STARTUP_LOG_MAX` bytes.
fn write_local_log(name: &str, entry: &str) {
    eprint!("{entry}");
    let Some(dir) = std::env::var_os("LOCALAPPDATA").map(|dir| PathBuf::from(dir).join("Hune"))
    else {
        return;
    };
    let path = dir.join(name);
    let full = fs::metadata(&path).is_ok_and(|metadata| metadata.len() > STARTUP_LOG_MAX);
    let result = fs::create_dir_all(&dir).and_then(|()| {
        OpenOptions::new()
            .create(true)
            .write(true)
            .append(!full)
            .truncate(full)
            .open(&path)?
            .write_all(entry.as_bytes())
    });
    if let Err(error) = result {
        eprintln!("hune: could not write {name}: {error}");
    }
}

/// Parses the URL given on the command line. Without a scheme, `https://` is
/// assumed (`servo.org`); only web and file URLs are opened.
fn parse_url(input: &str) -> Result<Url, String> {
    let input = input.trim();
    let url = match Url::parse(input) {
        Ok(url) => url,
        Err(url::ParseError::RelativeUrlWithoutBase) => Url::parse(&format!("https://{input}"))
            .map_err(|error| format!("invalid URL {input:?}: {error}"))?,
        Err(error) => return Err(format!("invalid URL {input:?}: {error}")),
    };
    match url.scheme() {
        "http" | "https" | "file" => Ok(url),
        scheme => Err(format!("hune does not open {scheme}: URLs")),
    }
}

#[cfg(test)]
mod tests {
    use super::{Arguments, parse_url};
    use std::path::PathBuf;

    fn arguments(list: &[&str]) -> Result<Arguments, String> {
        Arguments::parse(list.iter().map(|s| s.to_string()))
    }

    #[test]
    fn the_command_line_takes_a_profile_and_a_url() {
        assert_eq!(arguments(&[]).unwrap(), Arguments::default());
        let parsed = arguments(&["--profile", r"C:\p", "servo.org"]).unwrap();
        assert_eq!(parsed.profile, Some(PathBuf::from(r"C:\p")));
        assert_eq!(parsed.url.as_deref(), Some("servo.org"));
        let parsed = arguments(&["servo.org", "--profile=D:\\q"]).unwrap();
        assert_eq!(parsed.profile, Some(PathBuf::from(r"D:\q")));
        for bad in [
            &["--profile"][..],
            &["--profile", ""],
            &["--profile=a", "--profile", "b"],
            &["--private"],
            &["a.org", "b.org"],
        ] {
            assert!(arguments(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn urls_without_a_scheme_use_https() {
        assert_eq!(
            parse_url("servo.org").unwrap().as_str(),
            "https://servo.org/"
        );
        assert_eq!(
            parse_url("example.com/a?b").unwrap().as_str(),
            "https://example.com/a?b"
        );
    }

    #[test]
    fn web_and_file_urls_are_kept() {
        assert_eq!(parse_url("http://servo.org").unwrap().scheme(), "http");
        assert_eq!(parse_url("file:///C:/page.html").unwrap().scheme(), "file");
    }

    #[test]
    fn script_and_other_schemes_are_refused() {
        assert!(parse_url("javascript:alert(1)").is_err());
        assert!(parse_url("JavaScript:alert(1)").is_err());
        assert!(parse_url("data:text/html,hi").is_err());
        assert!(parse_url("about:blank").is_err());
        assert!(parse_url("hune://chrome/spike.html").is_err());
    }
}
