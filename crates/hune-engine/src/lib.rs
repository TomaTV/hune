//! The only crate that depends on Servo. The rest of Hune talks to the engine
//! through the types in this crate, so a Servo upgrade (and later the WebView2
//! fallback) touches one place.
//!
//! The chrome draws into its own `HuneSurface`, and every tab into one shared
//! content `HuneSurface`: textures in the window's GL context. Hune's
//! compositor then draws the textures into the window.

mod compat;
mod protocol;
mod surface;

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::fmt;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Instant;

use dpi::PhysicalSize;
use euclid::Scale;
use gleam::gl;
use hune_core::controls::{self, Control, ControlId, MenuItem, Resolution, SelectOption};
use hune_core::ipc;
pub use hune_core::ipc::{Command, Event};
use hune_core::nav::{self, Change, Load};
use hune_core::tabs;
pub use hune_core::tabs::TabId;
pub use hune_core::{Cursor, View};
pub use image::RgbaImage;
use keyboard_types::KeyboardEvent;
use raw_window_handle::{DisplayHandle, WindowHandle};
use servo::protocol_handler::ProtocolRegistry;
use servo::{
    CompositionEvent, CompositionState, ContextMenuItem, CreateNewWebViewRequest, DeviceIntRect,
    DevicePoint, EmbedderControl, EmbedderControlId, EventLoopWaker, ImeEvent, InputEvent,
    InputEventId, InputEventResult, LoadStatus, MouseButtonAction, MouseButtonEvent,
    MouseLeftViewportEvent, MouseMoveEvent, NavigationRequest, Opts, PrefValue, Preferences,
    RenderingContext, SelectElementOptionOrOptgroup, Servo, ServoBuilder, SimpleDialog,
    StorageType, Theme, UserContentManager, WebResourceLoad, WebResourceResponse, WebView,
    WebViewBuilder, WebViewDelegate, WheelDelta, WheelEvent, WheelMode, WindowRenderingContext,
};
use url::Url;

use crate::protocol::{ChromeId, HuneProtocol, SCHEME};
use crate::surface::HuneSurface;

/// Starts every log line about a request Hune refused to a page, for
/// `cargo xtask security`.
pub const SECURITY_LOG: &str = "hune: security: refused";

/// The window frame: title bar, sidebar, the page as an inset card.
pub const CHROME_URL: &str = "hune://chrome/window.html";
/// The M1 transparency test page, for the pixel test and the bench.
pub const SPIKE_URL: &str = "hune://chrome/spike.html";

/// The engine's folder in the profile.
pub const ENGINE_NAME: &str = "servo";
/// The format of that folder, a number Hune owns. Bump it by hand only
/// when a Servo upgrade can no longer read what the previous one wrote
/// (check its cookie jar, web storage and IndexedDB schemas on every
/// upgrade): the folder is then set aside and the user signed out of
/// every site (`Profile::engine_dir`). An upgrade that reads it keeps it.
pub const ENGINE_DATA_FORMAT: u32 = 1;

/// Called by the engine on the main thread.
pub trait EngineHost {
    /// `view` has a new frame: the host should request a redraw.
    fn new_frame_ready(&self, view: View);
    /// The page of `view` and all its subresources have loaded.
    fn load_complete(&self, view: View);
    /// `view` asks for another mouse cursor (of the tabs, the active one).
    fn cursor_changed(&self, _view: View, _cursor: Cursor) {}
    /// `view` handled a key without consuming it or preventing its default:
    /// the browser may use it (page-first shortcuts).
    fn key_unhandled(&self, _view: View, _event: KeyboardEvent) {}
    /// The page of tab `tab` changed: URL, title, load, history, favicon,
    /// hover text.
    fn page_changed(&self, _tab: TabId, _change: Change) {}
    /// A page opened a tab: [`Engine::take_opened_tabs`] has it.
    fn tab_opened(&self) {}
    /// A page closed its own tab (`window.close()`).
    fn tab_closed_by_page(&self, _tab: TabId) {}
    /// Tab `tab` asks for a dialog, menu or picker drawn by the chrome.
    /// Answer with [`Engine::resolve_control`].
    fn control_shown(&self, _tab: TabId, _id: ControlId, _control: Control) {}
    /// Servo withdrew control `id` of `tab`.
    fn control_hidden(&self, _tab: TabId, _id: ControlId) {}
    /// Tab `tab` asks for files (`<input type=file>`). Answer with
    /// [`Engine::resolve_files`], after Servo's work (the dialog is modal).
    fn file_picker(&self, _tab: TabId, _id: ControlId, _request: FileRequest) {}
    /// A text field of `view` gained focus (`Some`, its area in device
    /// pixels of the view) or lost it (`None`): turn the system IME on or
    /// off and place its candidate window.
    fn input_method(&self, _view: View, _area: Option<[i32; 4]>) {}
    /// The page of tab `tab` crashed.
    fn crashed(&self, _tab: TabId) {}
}

/// What a page's `<input type=file>` accepts.
#[derive(Clone, Debug, PartialEq)]
pub struct FileRequest {
    /// Extensions without the dot (`png`); empty for any file.
    pub extensions: Vec<String>,
    pub multiple: bool,
}

/// A step of an IME composition, sent to the focused webview.
#[derive(Clone, Debug, PartialEq)]
pub enum Composition {
    Start,
    Update(String),
    End(String),
    Dismissed,
}

/// A control Servo waits on, kept until answered. Dropping it answers
/// Servo with the control's default (Servo's `Drop` implementations).
enum Pending {
    Dialog(SimpleDialog),
    Menu(servo::ContextMenu),
    Select(servo::SelectElement),
    Files(servo::FilePicker),
}

type PendingControls = HashMap<ControlId, (TabId, EmbedderControlId, Pending)>;

/// A mouse button.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MouseButton {
    Primary,
    Secondary,
    Middle,
    Back,
    Forward,
}

/// Wakes the host's event loop from any thread, so it calls [`Engine::spin`].
pub type Waker = Arc<dyn Fn() + Send + Sync>;

#[derive(Debug)]
pub enum EngineError {
    InvalidUrl(url::ParseError),
    RenderingContext(String),
}

impl fmt::Display for EngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            EngineError::InvalidUrl(error) => write!(f, "invalid URL: {error}"),
            EngineError::RenderingContext(error) => {
                write!(f, "could not create the rendering context: {error}")
            }
        }
    }
}

impl std::error::Error for EngineError {}

pub struct EngineOptions<'a> {
    /// Window size in physical pixels.
    pub size: (u32, u32),
    pub scale_factor: f32,
    /// `None`: the tabs alone.
    pub chrome_url: Option<&'a str>,
    /// Development only, to measure what sharing saves: a surface (so a
    /// WebRender instance) per tab instead of one for all.
    pub surface_per_tab: bool,
    /// Development only (the security run): pages open tabs without a user
    /// input.
    pub allow_popups: bool,
    /// Development only (the security run): a page counts as clicked once
    /// it has loaded, so the gesture rule itself is tested.
    pub gesture_on_load: bool,
    /// Where Servo keeps its data: cookies and HSTS (JSON, saved every
    /// 10 s when changed and at exit, `vendor/servo-net/persist.rs`),
    /// localStorage and IndexedDB (SQLite, written as pages write). `None`:
    /// all in memory, except IndexedDB in a temporary folder.
    pub data_dir: Option<PathBuf>,
    /// The text caret's blink half cycle in milliseconds; `None`: it stays
    /// lit (the system turned the blink off).
    pub caret_blink_ms: Option<u32>,
}

/// A surface texture for the compositor, in the window's GL context.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SurfaceTexture {
    /// GL texture name. Its rows go bottom up, as GL draws them.
    pub texture: u32,
    pub size: (u32, u32),
}

/// A command from the chrome page, waiting for its reply. Dropped without
/// one, the load goes on to the `hune://` handler: a network error.
pub struct IpcRequest {
    pub command: Command,
    load: WebResourceLoad,
}

impl IpcRequest {
    /// Answers with `Ok(json)` (status 200) or an IPC error.
    pub fn reply(self, result: Result<String, ipc::Error>) {
        let (status, body) = match result {
            Ok(json) => (200, json),
            Err(error) => (error.status(), error.to_json()),
        };
        respond(self.load, status, body);
    }
}

/// Answers an intercepted `hune://ipc` request with JSON.
fn respond(load: WebResourceLoad, status: u16, body: String) {
    let mut headers = http::HeaderMap::new();
    headers.insert(
        http::header::CONTENT_TYPE,
        http::HeaderValue::from_static("application/json"),
    );
    headers.insert(
        http::header::X_CONTENT_TYPE_OPTIONS,
        http::HeaderValue::from_static("nosniff"),
    );
    let status = http::StatusCode::from_u16(status).unwrap_or(http::StatusCode::BAD_REQUEST);
    let response = WebResourceResponse::new(load.request().url.clone().into_url())
        .headers(headers)
        .status_code(status)
        .status_message(status.canonical_reason().unwrap_or("").into());
    let mut load = load.intercept(response);
    load.send_body_data(body.into_bytes());
    load.finish();
}

type IpcQueue = Rc<RefCell<Vec<IpcRequest>>>;

/// Which webviews [`Engine::paint`] repainted.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Painted {
    pub content: bool,
    pub chrome: bool,
}

/// A tab a page opened (`window.open`, `target=_blank`) while Servo spun.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OpenedTab {
    pub opener: TabId,
    pub tab: TabId,
    /// Opened by a middle click: it stays in the background.
    pub background: bool,
}

/// The user's last click or key in a page.
#[derive(Clone, Copy, Debug)]
struct UserInput {
    at: Instant,
    /// A middle button press.
    middle: bool,
}

/// One Servo instance drawing the tabs' webviews and an optional chrome
/// webview into textures of a native window's GL context.
///
/// All tabs share one content surface, so one WebRender instance (Servo
/// keeps one painter per rendering context): only the active tab is shown
/// and painted, the others are hidden, which also throttles them.
///
/// Fields drop in order: the webviews close before Servo shuts down, and the
/// window context outlives the surfaces Servo still holds.
pub struct Engine {
    tabs: HashMap<TabId, Page>,
    active: Option<TabId>,
    chrome: Option<Page>,
    shared: Rc<Shared>,
    servo: Servo,
    window: Rc<WindowRenderingContext>,
}

struct Page {
    webview: WebView,
    surface: Rc<HuneSurface>,
    /// A new frame is ready and not painted yet (shared by the tabs).
    dirty: Rc<Cell<bool>>,
    /// Keys sent to the page and not handled yet.
    pending_keys: PendingKeys,
    /// The user's last click or key in the page: it may open a tab shortly
    /// after (`hune_core::tabs::may_open_tab`).
    last_input: Rc<Cell<Option<UserInput>>>,
}

type PendingKeys = Rc<RefCell<HashMap<InputEventId, KeyboardEvent>>>;

/// What the delegates need to build pages: the content surface, the
/// window's state, the host.
struct Shared {
    host: Rc<dyn EngineHost>,
    chrome_id: ChromeId,
    /// Commands from the chrome, filled while Servo spins.
    ipc: IpcQueue,
    window: Rc<WindowRenderingContext>,
    /// The surface every tab draws into (`None` with `surface_per_tab`).
    content_surface: Option<Rc<HuneSurface>>,
    /// The size of the content webview, for a new surface per tab.
    content_size: Cell<PhysicalSize<u32>>,
    content_dirty: Rc<Cell<bool>>,
    scale: Cell<f32>,
    dark: Cell<Option<bool>>,
    next_tab: Cell<u64>,
    active: Cell<Option<TabId>>,
    tab_count: Cell<usize>,
    /// Pages opened by pages, waiting for [`Engine::take_opened_tabs`].
    opened: RefCell<Vec<(OpenedTab, Page)>>,
    /// Development only: pages open tabs without a user input.
    allow_popups: bool,
    /// Development only: a page counts as clicked once it has loaded.
    gesture_on_load: bool,
    /// Controls waiting for an answer, with their tab and Servo's id.
    controls: RefCell<PendingControls>,
    next_control: Cell<ControlId>,
    /// Where the last secondary click in the content went (device pixels),
    /// for the context menu.
    context_point: Cell<[f32; 2]>,
    /// What content tabs get injected (`compat::content_manager`).
    content_manager: Rc<UserContentManager>,
}

impl Shared {
    fn new_tab_id(&self) -> TabId {
        let id = self.next_tab.get() + 1;
        self.next_tab.set(id);
        TabId(id)
    }

    /// Builds a page with `builder`, its delegate and Hune's settings.
    fn page(
        self: &Rc<Self>,
        source: Source,
        size: PhysicalSize<u32>,
        builder: impl FnOnce(Rc<dyn RenderingContext>) -> WebViewBuilder,
    ) -> Page {
        let surface = match (source, &self.content_surface) {
            (Source::Tab(_), Some(surface)) => surface.clone(),
            _ => {
                if let Err(error) = self.window.make_current() {
                    eprintln!("hune: could not make the window's GL context current: {error:?}");
                }
                Rc::new(HuneSurface::new(self.window.clone(), size))
            }
        };
        let dirty = match source {
            Source::Tab(_) => self.content_dirty.clone(),
            Source::Chrome => Rc::new(Cell::new(false)),
        };
        let pending_keys = PendingKeys::default();
        let last_input = Rc::new(Cell::new(None));
        let mut builder = builder(surface.clone());
        if let Source::Tab(_) = source {
            builder = builder.user_content_manager(self.content_manager.clone());
        }
        let webview = builder
            .hidpi_scale_factor(Scale::new(self.scale.get()))
            .delegate(Rc::new(Delegate {
                source,
                dirty: dirty.clone(),
                pending_keys: pending_keys.clone(),
                last_input: last_input.clone(),
                shared: self.clone(),
            }))
            .build();
        if let Some(dark) = self.dark.get() {
            webview.notify_theme_change(if dark { Theme::Dark } else { Theme::Light });
        }
        if let Source::Tab(_) = source {
            self.tab_count.set(self.tab_count.get() + 1);
        }
        Page {
            webview,
            surface,
            dirty,
            pending_keys,
            last_input,
        }
    }
}

/// Which webview a delegate serves.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Source {
    Chrome,
    Tab(TabId),
}

impl Source {
    fn view(self) -> View {
        match self {
            Source::Chrome => View::Chrome,
            Source::Tab(_) => View::Content,
        }
    }
}

impl Engine {
    /// Starts Servo with the chrome page (if any). Tabs open with
    /// [`Engine::open_tab`].
    pub fn new(
        display: DisplayHandle<'_>,
        window: WindowHandle<'_>,
        options: EngineOptions<'_>,
        waker: Waker,
        host: Rc<dyn EngineHost>,
    ) -> Result<Self, EngineError> {
        let chrome_url = options
            .chrome_url
            .map(Url::parse)
            .transpose()
            .map_err(EngineError::InvalidUrl)?;

        // Fails only if a provider is already installed, which is fine.
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();

        let size = PhysicalSize::new(options.size.0.max(1), options.size.1.max(1));
        let window_context = Rc::new(
            WindowRenderingContext::new(display, window, size)
                .map_err(|error| EngineError::RenderingContext(format!("{error:?}")))?,
        );
        window_context
            .make_current()
            .map_err(|error| EngineError::RenderingContext(format!("{error:?}")))?;

        let chrome_id = ChromeId::default();
        let mut protocols = ProtocolRegistry::default();
        // Fails only for the schemes Servo reserves, which `hune` is not.
        let _ = protocols.register(
            SCHEME,
            HuneProtocol {
                chrome: chrome_id.clone(),
            },
        );

        let opts = Opts {
            config_dir: options.data_dir,
            ..Opts::default()
        };
        let servo = ServoBuilder::default()
            .opts(opts)
            .preferences(preferences(options.caret_blink_ms))
            .protocol_registry(protocols)
            .event_loop_waker(Box::new(ServoWaker(waker)))
            .build();
        match log_filter() {
            Some(filter) => install_logger(&filter),
            None => servo.setup_logging(),
        }

        let content_surface = (!options.surface_per_tab)
            .then(|| Rc::new(HuneSurface::new(window_context.clone(), size)));
        let shared = Rc::new(Shared {
            host,
            chrome_id: chrome_id.clone(),
            ipc: IpcQueue::default(),
            window: window_context.clone(),
            content_surface,
            content_size: Cell::new(size),
            content_dirty: Rc::new(Cell::new(false)),
            scale: Cell::new(options.scale_factor),
            dark: Cell::new(None),
            next_tab: Cell::new(0),
            active: Cell::new(None),
            tab_count: Cell::new(0),
            opened: RefCell::default(),
            allow_popups: options.allow_popups,
            gesture_on_load: options.gesture_on_load,
            controls: RefCell::default(),
            next_control: Cell::new(0),
            context_point: Cell::new([0.0, 0.0]),
            content_manager: compat::content_manager(&servo, svg_color()),
        });
        let chrome = chrome_url.map(|url| {
            let page = shared.page(Source::Chrome, size, |surface| {
                WebViewBuilder::new(&servo, surface).url(url)
            });
            let _ = chrome_id.set(Some(page.webview.id()));
            page
        });
        // Without a chrome: no webview is the chrome (the handler waits for this).
        let _ = chrome_id.set(None);

        Ok(Self {
            tabs: HashMap::new(),
            active: None,
            chrome,
            shared,
            servo,
            window: window_context,
        })
    }

    /// Opens `url` in a new hidden tab. [`Engine::show_tab`] shows it.
    pub fn open_tab(&mut self, url: Url) -> TabId {
        let id = self.shared.new_tab_id();
        let size = self.shared.content_size.get();
        let page = self.shared.page(Source::Tab(id), size, |surface| {
            WebViewBuilder::new(&self.servo, surface).url(url)
        });
        // Every webview starts shown and focused.
        page.webview.hide();
        page.webview.set_focused(false);
        self.tabs.insert(id, page);
        id
    }

    /// Tabs pages opened while Servo spun, hidden, in order.
    pub fn take_opened_tabs(&mut self) -> Vec<OpenedTab> {
        let opened = std::mem::take(&mut *self.shared.opened.borrow_mut());
        opened
            .into_iter()
            .map(|(opened, page)| {
                page.webview.hide();
                page.webview.set_focused(false);
                self.tabs.insert(opened.tab, page);
                opened
            })
            .collect()
    }

    /// Shows `id` in the content surface and hides the tab shown before,
    /// which Servo then throttles. The new tab has no keyboard focus until
    /// [`Engine::set_focus`] gives it.
    pub fn show_tab(&mut self, id: TabId) {
        if self.active == Some(id) || !self.tabs.contains_key(&id) {
            return;
        }
        if let Some(old) = self.active.and_then(|old| self.tabs.get(&old)) {
            old.webview.set_focused(false);
            old.webview.hide();
            // A hidden tab opens no tab: forget its last click or key.
            old.last_input.set(None);
        }
        self.active = Some(id);
        self.shared.active.set(Some(id));
        let page = &self.tabs[&id];
        self.make_current();
        page.webview.resize(self.shared.content_size.get());
        page.webview.show();
        page.dirty.set(true);
        self.shared
            .host
            .cursor_changed(View::Content, cursor(page.webview.cursor()));
    }

    /// Closes `id`: its webview goes, and its page with it.
    pub fn close_tab(&mut self, id: TabId) {
        // Dropped before the webview: Servo gets its default answers.
        self.shared
            .controls
            .borrow_mut()
            .retain(|_, (tab, _, _)| *tab != id);
        if self.tabs.remove(&id).is_some() {
            self.shared
                .tab_count
                .set(self.shared.tab_count.get().saturating_sub(1));
        }
        if self.active == Some(id) {
            self.active = None;
            self.shared.active.set(None);
        }
    }

    pub fn active_tab(&self) -> Option<TabId> {
        self.active
    }

    /// "Clear browsing data": every cookie, and localStorage and
    /// sessionStorage of every site. Servo 0.8.0 clears neither by time
    /// range nor IndexedDB.
    pub fn clear_data(&self, cookies: bool, site_data: bool) {
        let manager = self.servo.site_data_manager();
        if cookies {
            manager.clear_cookies(None);
        }
        if site_data {
            let kinds = StorageType::Local | StorageType::Session;
            let sites: Vec<String> = manager
                .site_data(kinds)
                .iter()
                .map(|site| site.name())
                .collect();
            let sites: Vec<&str> = sites.iter().map(String::as_str).collect();
            manager.clear_site_data(&sites, kinds);
        }
    }

    /// Lets Servo process its pending messages. Call on every event loop wake-up.
    pub fn spin(&self) {
        self.servo.spin_event_loop();
    }

    /// `GL_RENDERER` of the window's context: the GPU, through ANGLE.
    pub fn gl_renderer(&self) -> String {
        self.window.gleam_gl_api().get_string(gl::RENDERER)
    }

    /// The window's GL context, for the compositor.
    pub fn gl(&self) -> Arc<glow::Context> {
        self.window.glow_gl_api()
    }

    /// Paints into its texture each webview that has a new frame, and only
    /// those. Of the tabs, only the active one paints.
    pub fn paint(&self) -> Painted {
        let paint = |page: &Page| {
            let dirty = page.dirty.replace(false);
            if dirty {
                page.webview.paint();
            }
            dirty
        };
        Painted {
            content: self.page(View::Content).is_some_and(paint),
            chrome: self.chrome.as_ref().is_some_and(paint),
        }
    }

    /// The texture `view` draws into, if that view exists.
    pub fn texture(&self, view: View) -> Option<SurfaceTexture> {
        let surface = &self.page(view)?.surface;
        let size = surface.size();
        Some(SurfaceTexture {
            texture: surface.texture(),
            size: (size.width, size.height),
        })
    }

    /// Makes the window's context current and binds its framebuffer, for the
    /// compositor. Returns its size in pixels.
    pub fn begin_window_frame(&self) -> (u32, u32) {
        self.make_current();
        self.window.prepare_for_rendering();
        let size = self.window.size();
        (size.width, size.height)
    }

    /// Shows the frame the compositor drew.
    pub fn present(&self) {
        self.window.present();
    }

    /// Reads back the window's frame; call before [`Engine::present`].
    pub fn read_window(&self) -> Option<RgbaImage> {
        self.make_current();
        read_all(&*self.window)
    }

    /// Reads back the texture of `view`: its last painted frame.
    pub fn read_surface(&self, view: View) -> Option<RgbaImage> {
        self.make_current();
        read_all(&*self.page(view)?.surface)
    }

    /// Runs `script` in the chrome page, ignoring its result.
    pub fn run_in_chrome(&self, script: &str) {
        if let Some(chrome) = &self.chrome {
            chrome.webview.evaluate_javascript(script, |_| {});
        }
    }

    /// Hands `events` to the chrome page in one script
    /// (`window.hune.dispatch`).
    pub fn dispatch(&self, events: &[Event]) {
        if !events.is_empty() {
            self.run_in_chrome(&ipc::dispatch_script(events));
        }
    }

    /// The chrome's commands received since the last call, in order.
    pub fn take_ipc_requests(&self) -> Vec<IpcRequest> {
        std::mem::take(&mut *self.shared.ipc.borrow_mut())
    }

    /// Resizes the window's surface and the chrome, which covers the window.
    pub fn resize_window(&self, width: u32, height: u32) {
        let size = PhysicalSize::new(width.max(1), height.max(1));
        self.make_current();
        self.window.resize(size);
        if let Some(chrome) = &self.chrome {
            chrome.webview.resize(size);
        }
    }

    /// Resizes one webview (the content follows the chrome's card). Every
    /// tab shares the content surface: resizing the active one resizes all.
    pub fn resize_view(&self, view: View, width: u32, height: u32) {
        let size = PhysicalSize::new(width.max(1), height.max(1));
        if view == View::Content {
            self.shared.content_size.set(size);
        }
        if let Some(page) = self.page(view) {
            self.make_current();
            page.webview.resize(size);
        }
    }

    pub fn set_scale_factor(&self, scale_factor: f32) {
        self.shared.scale.set(scale_factor);
        for page in self.pages() {
            page.webview
                .set_hidpi_scale_factor(Scale::new(scale_factor));
        }
    }

    /// Tells every page whether the system is in dark mode
    /// (`prefers-color-scheme`).
    pub fn set_dark(&self, dark: bool) {
        self.shared.dark.set(Some(dark));
        let theme = || if dark { Theme::Dark } else { Theme::Light };
        for page in self.pages() {
            page.webview.notify_theme_change(theme());
        }
    }

    /// Gives the keyboard focus to `view` (the content is the active tab),
    /// and takes it from the others.
    ///
    /// While the active tab's `<select>` list or context menu is open, the
    /// chrome draws it and takes the keyboard, but the page keeps its focus
    /// too: Servo withdraws a select's list on any focus event of the
    /// element (`HTMLSelectElement::handle_event`).
    pub fn set_focus(&self, view: View) {
        let keep_content = view == View::Chrome
            && self.active.is_some_and(|tab| {
                self.shared
                    .controls
                    .borrow()
                    .values()
                    .any(|(owner, _, pending)| {
                        *owner == tab && matches!(pending, Pending::Select(_) | Pending::Menu(_))
                    })
            });
        let kept = keep_content.then(|| self.page(View::Content)).flatten();
        let target = self.page(view);
        // The target is not blurred first: a blur and focus in a row would
        // reach the page as two events (and select the address field's text
        // again).
        for page in self.pages() {
            let stays = |other: Option<&Page>| other.is_some_and(|o| o.webview == page.webview);
            if !stays(kept) && !stays(target) {
                page.webview.set_focused(false);
            }
        }
        if let Some(page) = target {
            page.webview.set_focused(true);
        }
    }

    /// The window lost the system focus: no webview has the keyboard until
    /// [`Engine::set_focus`] gives it back.
    pub fn blur_all(&self) {
        for page in self.pages() {
            page.webview.set_focused(false);
        }
    }

    /// Opens `url` in tab `id`, as a new history entry. The engine's own
    /// loads skip `request_navigation`: the caller checks the URL (the
    /// address field's rules, `hune_core::omnibox`).
    pub fn load(&self, id: TabId, url: Url) {
        if let Some(page) = self.tabs.get(&id) {
            page.webview.load(url);
        }
    }

    pub fn go_back(&self, id: TabId) {
        if let Some(page) = self.tabs.get(&id)
            && page.webview.can_go_back()
        {
            page.webview.go_back(1);
        }
    }

    pub fn go_forward(&self, id: TabId) {
        if let Some(page) = self.tabs.get(&id)
            && page.webview.can_go_forward()
        {
            page.webview.go_forward(1);
        }
    }

    pub fn reload(&self, id: TabId) {
        if let Some(page) = self.tabs.get(&id) {
            page.webview.reload();
        }
    }

    /// Stops the page's load in tab `id`. Servo 0.8.0 has no `WebView::stop`:
    /// this runs the page's `window.stop()`, which aborts the current
    /// document's loading (parser, subresources) and reports
    /// `LoadStatus::Stopped`. A navigation whose response has not arrived
    /// yet is not cancelled (Servo's `stop_loading` has a TODO to send
    /// `AbortLoadUrl`). Call it only while the page loads: on a loaded page
    /// it would abort the page's own fetches.
    pub fn stop(&self, id: TabId) {
        if let Some(page) = self.tabs.get(&id) {
            page.webview.evaluate_javascript("window.stop()", |_| {});
        }
    }

    /// Answers control `id` (checked by `hune_core::controls`). An answer
    /// that does not fit the control dismisses it.
    pub fn resolve_control(&self, id: ControlId, resolution: Resolution) {
        let Some((_, _, pending)) = self.shared.controls.borrow_mut().remove(&id) else {
            return;
        };
        match (pending, resolution) {
            (Pending::Dialog(dialog), Resolution::Accept(value)) => match (dialog, value) {
                (SimpleDialog::Prompt(mut prompt), Some(value)) => {
                    prompt.set_current_value(&value);
                    prompt.confirm();
                }
                (dialog, _) => dialog.confirm(),
            },
            (Pending::Dialog(dialog), _) => dialog.dismiss(),
            (Pending::Menu(menu), Resolution::Item(index)) => {
                match menu.items().get(index).cloned() {
                    Some(ContextMenuItem::Item { action, .. }) => menu.select(action),
                    _ => menu.dismiss(),
                }
            }
            (Pending::Menu(menu), _) => menu.dismiss(),
            (Pending::Select(mut select), Resolution::Select(ids)) => {
                select.select(ids);
                select.submit();
            }
            (Pending::Files(picker), _) => picker.dismiss(),
            // Dropping a picker answers "no change".
            (Pending::Select(_), _) => {}
        }
    }

    /// Dismisses control `id` (its tab closed or navigated, or it was
    /// refused).
    pub fn dismiss_control(&self, id: ControlId) {
        self.resolve_control(id, Resolution::Dismiss);
    }

    /// Answers file picker `id` with the files the user chose, or none.
    pub fn resolve_files(&self, id: ControlId, paths: Option<Vec<PathBuf>>) {
        let Some((_, _, pending)) = self.shared.controls.borrow_mut().remove(&id) else {
            return;
        };
        let Pending::Files(mut picker) = pending else {
            return;
        };
        match paths {
            Some(paths) => {
                picker.select(&paths);
                picker.submit();
            }
            None => picker.dismiss(),
        }
    }

    /// Sends a step of an IME composition to `view`.
    pub fn composition(&self, view: View, step: Composition) {
        let composition =
            |state, data| InputEvent::Ime(ImeEvent::Composition(CompositionEvent { state, data }));
        let event = match step {
            Composition::Start => composition(CompositionState::Start, String::new()),
            Composition::Update(text) => composition(CompositionState::Update, text),
            Composition::End(text) => composition(CompositionState::End, text),
            Composition::Dismissed => InputEvent::Ime(ImeEvent::Dismissed),
        };
        self.input(view, event);
    }

    /// Pointer position in physical pixels from the top left of the webview.
    pub fn pointer_moved(&self, view: View, x: f32, y: f32) {
        self.input(
            view,
            InputEvent::MouseMove(MouseMoveEvent::new(DevicePoint::new(x, y).into())),
        );
    }

    /// The pointer left `view`: its hover state ends.
    pub fn pointer_left(&self, view: View) {
        self.input(
            view,
            InputEvent::MouseLeftViewport(MouseLeftViewportEvent::default()),
        );
    }

    pub fn mouse_button(&self, view: View, button: MouseButton, pressed: bool, x: f32, y: f32) {
        let action = if pressed {
            MouseButtonAction::Down
        } else {
            MouseButtonAction::Up
        };
        let button = match button {
            MouseButton::Primary => servo::MouseButton::Primary,
            MouseButton::Secondary => servo::MouseButton::Secondary,
            MouseButton::Middle => servo::MouseButton::Auxiliary,
            MouseButton::Back => servo::MouseButton::Back,
            MouseButton::Forward => servo::MouseButton::Forward,
        };
        if let Some(page) = self.page(view) {
            page.last_input.set(Some(UserInput {
                at: Instant::now(),
                middle: matches!(button, servo::MouseButton::Auxiliary),
            }));
        }
        if view == View::Content && pressed && matches!(button, servo::MouseButton::Secondary) {
            self.shared.context_point.set([x, y]);
        }
        self.input(
            view,
            InputEvent::MouseButton(MouseButtonEvent::new(
                action,
                button,
                DevicePoint::new(x, y).into(),
            )),
        );
    }

    /// Wheel scroll. `in_lines` is true for line deltas, false for pixel deltas.
    pub fn wheel(&self, view: View, dx: f64, dy: f64, in_lines: bool, x: f32, y: f32) {
        let mode = if in_lines {
            WheelMode::DeltaLine
        } else {
            WheelMode::DeltaPixel
        };
        self.input(
            view,
            InputEvent::Wheel(WheelEvent::new(
                WheelDelta {
                    x: dx,
                    y: dy,
                    z: 0.0,
                    mode,
                },
                DevicePoint::new(x, y).into(),
            )),
        );
    }

    /// Sends a key to `view`. If the page neither consumes it nor prevents
    /// its default, the host gets it back through
    /// [`EngineHost::key_unhandled`].
    pub fn key(&self, view: View, event: KeyboardEvent) {
        let Some(page) = self.page(view) else {
            return;
        };
        page.last_input.set(Some(UserInput {
            at: Instant::now(),
            middle: false,
        }));
        let id = page
            .webview
            .notify_input_event(InputEvent::Keyboard(servo::KeyboardEvent::new(
                event.clone(),
            )));
        page.pending_keys.borrow_mut().insert(id, event);
    }

    fn input(&self, view: View, event: InputEvent) {
        if let Some(page) = self.page(view) {
            page.webview.notify_input_event(event);
        }
    }

    fn make_current(&self) {
        if let Err(error) = self.window.make_current() {
            eprintln!("hune: could not make the window's GL context current: {error:?}");
        }
    }

    /// The chrome, or the active tab for [`View::Content`].
    fn page(&self, view: View) -> Option<&Page> {
        match view {
            View::Content => self.tabs.get(&self.active?),
            View::Chrome => self.chrome.as_ref(),
        }
    }

    fn pages(&self) -> impl Iterator<Item = &Page> {
        self.tabs.values().chain(self.chrome.as_ref())
    }
}

fn read_all(context: &dyn RenderingContext) -> Option<RgbaImage> {
    let size = context.size2d().to_i32();
    context.read_to_image(DeviceIntRect::from_size(size))
}

/// Servo's preferences with Hune's defaults, then overrides from `HUNE_PREFS`
/// (`name=value;name=value`, Servo's field names). For measurements only:
/// read in debug builds, or in release builds when `HUNE_DEV_PREFS=1`, so a
/// variable left in the environment cannot change a user's build. Settings
/// will get their own UI.
fn preferences(caret_blink_ms: Option<u32>) -> Preferences {
    // Smaller pools: 8 fewer threads, same load and scroll times on a 4000-card
    // page (docs/research/14-phase1-plan.md, "Runtime after M0").
    let mut preferences = Preferences {
        // Transparent until a page paints: the chrome page shows the content
        // through its empty areas, and the compositor draws an opaque underlay
        // under the content (docs/research/14-phase1-plan.md, 1.6).
        shell_background_color_rgba: [0.0, 0.0, 0.0, 0.0],
        // Off by default in Servo 0.8.0: without it, `font-weight` does not
        // reach the `wght` axis of a variable font, and the chrome's Red Hat
        // Display renders every weight alike (M1).
        layout_css_font_variations_enabled: true,
        user_agent: compat::user_agent(),
        // The system's blink rate; zero or less: a steady caret.
        editing_caret_blink_time: caret_blink_ms.map_or(0, i64::from),
        thread_pool_workers_max: 2,
        thread_pool_async_runtime_workers_max: 2,
        thread_pool_webrender_workers_max: 2,
        ..Preferences::default()
    };
    compat::enable_web_platform_features(&mut preferences);
    if let Some(overrides) = dev_var("HUNE_PREFS") {
        apply_overrides(&mut preferences, &overrides);
    }
    preferences
}

/// A development switch: read in debug builds, or in release builds when
/// `HUNE_DEV_PREFS=1`, so a variable left in the environment cannot change a
/// user's build.
fn dev_var(name: &str) -> Option<String> {
    let enabled =
        cfg!(debug_assertions) || std::env::var_os("HUNE_DEV_PREFS").is_some_and(|v| v == "1");
    enabled.then(|| std::env::var(name).ok()).flatten()
}

/// `HUNE_SVG_COLOR=0` turns off the inline SVG colour script
/// (`svg-color.js`), to measure it or rule it out.
fn svg_color() -> bool {
    dev_var("HUNE_SVG_COLOR").is_none_or(|v| v != "0")
}

/// `HUNE_LOG`: an `env_logger` filter for Servo's and Hune's `log` records
/// on stderr, such as `net=warn`; `net` alone stands for
/// `error,net=warn` (the network errors behind "client error
/// (SendRequest)"). Without it, Servo's own logger reads `RUST_LOG`.
fn log_filter() -> Option<String> {
    let filter = dev_var("HUNE_LOG").filter(|v| !v.trim().is_empty())?;
    Some(match filter.trim() {
        "net" => "error,net=warn".to_owned(),
        filter => filter.to_owned(),
    })
}

fn install_logger(filter: &str) {
    let logger = env_logger::Builder::new().parse_filters(filter).build();
    log::set_max_level(logger.filter());
    if log::set_boxed_logger(Box::new(logger)).is_err() {
        eprintln!("HUNE_LOG: a logger is already installed");
    }
}

/// Applies `name=value;name=value`. Unknown names and values that do not fit
/// the preference's type are skipped with a warning: never a panic.
fn apply_overrides(preferences: &mut Preferences, overrides: &str) {
    for item in overrides.split(';').filter(|item| !item.trim().is_empty()) {
        let Some((name, value)) = item.split_once('=') else {
            eprintln!("HUNE_PREFS: ignored {item:?}, expected name=value");
            continue;
        };
        let (name, value) = (name.trim(), value.trim());
        if !Preferences::exists(name) {
            eprintln!("HUNE_PREFS: unknown preference {name:?}");
            continue;
        }
        match parse_value(Preferences::type_of(name), value) {
            Some(value) => preferences.set_value(name, value),
            None => eprintln!(
                "HUNE_PREFS: ignored {name:?}, {value:?} is not a {}",
                Preferences::type_of(name)
            ),
        }
    }
}

/// Parses `value` as the Rust type `Preferences::type_of` names, into the
/// `PrefValue` variant `Preferences::set_value` converts without panicking.
fn parse_value(type_name: &str, value: &str) -> Option<PrefValue> {
    match type_name {
        "bool" => value.parse::<bool>().ok().map(PrefValue::Bool),
        "i64" => value.parse::<i64>().ok().map(PrefValue::Int),
        "u64" => value.parse::<u64>().ok().map(PrefValue::UInt),
        "f64" => value.parse::<f64>().ok().map(PrefValue::Float),
        "alloc::string::String" => Some(PrefValue::Str(value.to_owned())),
        _ => None,
    }
}

struct ServoWaker(Waker);

impl EventLoopWaker for ServoWaker {
    fn clone_box(&self) -> Box<dyn EventLoopWaker> {
        Box::new(ServoWaker(self.0.clone()))
    }

    fn wake(&self) {
        (self.0)();
    }
}

struct Delegate {
    source: Source,
    dirty: Rc<Cell<bool>>,
    pending_keys: PendingKeys,
    last_input: Rc<Cell<Option<UserInput>>>,
    shared: Rc<Shared>,
}

impl Delegate {
    fn view(&self) -> View {
        self.source.view()
    }

    /// Whether this delegate's webview is the one on screen (the chrome, or
    /// the active tab).
    fn shown(&self) -> bool {
        match self.source {
            Source::Chrome => true,
            Source::Tab(tab) => self.shared.active.get() == Some(tab),
        }
    }

    fn page_changed(&self, change: Change) {
        if let Source::Tab(tab) = self.source {
            self.shared.host.page_changed(tab, change);
        }
    }
}

impl WebViewDelegate for Delegate {
    /// Every load of this webview passes here first (on the main thread).
    /// `hune://ipc` commands are answered here: queued if the chrome sent
    /// them, refused otherwise. Other loads go on as usual; `hune://chrome`
    /// files are checked again by the scheme's handler.
    fn load_web_resource(&self, webview: WebView, load: WebResourceLoad) {
        let url = load.request().url.as_url().clone();
        if url.scheme() != SCHEME || !ipc::host_is(url.host_str(), ipc::IPC_HOST) {
            return;
        }
        let chrome = self.shared.chrome_id.get().copied().flatten();
        let caller = ipc::caller(Some(webview.id()), chrome);
        if caller != ipc::Caller::Chrome || self.source != Source::Chrome {
            eprintln!("{SECURITY_LOG} a command to hune://ipc from a page");
            load.intercept(WebResourceResponse::new(url)).cancel();
            return;
        }
        let method = load.request().method.as_str().to_owned();
        match ipc::parse(&method, url.path(), url.query()) {
            Ok(command) => self
                .shared
                .ipc
                .borrow_mut()
                .push(IpcRequest { command, load }),
            Err(error) => {
                eprintln!("hune: refused a command from the chrome: {}", error.code());
                respond(load, error.status(), error.to_json());
            }
        }
    }

    /// Content pages never reach `hune://chrome` or `hune://ipc`, and the
    /// chrome never leaves `hune://chrome` (`hune_core::ipc::may_navigate`).
    /// Content pages open no `data:` URL, and `file:` URLs only from a
    /// `file:` page (`hune_core::nav::page_may_open`). Servo asks here for
    /// the page's own navigations only: links, `location`, forms, and the
    /// first page of a tab a page opened (`window.open`).
    fn request_navigation(&self, webview: WebView, request: NavigationRequest) {
        let url = &request.url;
        let view = self.view();
        let allowed = ipc::may_navigate(view, url.scheme(), url.host_str())
            && (view == View::Chrome || nav::page_may_open(webview.url().as_ref(), url));
        if allowed {
            request.allow();
        } else {
            eprintln!(
                "{SECURITY_LOG} a navigation of the {view:?} webview to {}://{}",
                url.scheme(),
                url.host_str().unwrap_or("")
            );
            request.deny();
        }
    }

    /// A page opens a tab (`window.open`, `target=_blank`): only shortly
    /// after the user clicked or typed in it (Servo 0.8.0 has no popup
    /// blocker), never from the chrome. The new tab shares the content
    /// surface; its first page comes through `request_navigation`. Servo
    /// opens a link clicked with the middle button this way too: that tab
    /// stays in the background.
    fn request_create_new(&self, _parent: WebView, request: CreateNewWebViewRequest) {
        let Source::Tab(opener) = self.source else {
            eprintln!("{SECURITY_LOG} a new window from the chrome");
            return;
        };
        let shared = &self.shared;
        let input = self.last_input.get();
        if !shared.allow_popups && !tabs::may_open_tab(input.map(|input| input.at), Instant::now())
        {
            eprintln!("hune: blocked a tab opened without a click or a key in the page");
            return;
        }
        if shared.tab_count.get() >= tabs::MAX_TABS {
            eprintln!(
                "hune: blocked a tab: the window has {} tabs",
                tabs::MAX_TABS
            );
            return;
        }
        // One click or key opens one tab.
        self.last_input.set(None);
        let tab = shared.new_tab_id();
        let size = shared.content_size.get();
        let page = shared.page(Source::Tab(tab), size, |surface| request.builder(surface));
        shared.opened.borrow_mut().push((
            OpenedTab {
                opener,
                tab,
                background: input.is_some_and(|input| input.middle),
            },
            page,
        ));
        shared.host.tab_opened();
    }

    /// Dialogs, menus and pickers of a tab. The chrome draws them (the host
    /// decides when, `hune_core::controls`); files go through the system
    /// dialog. The chrome page's own controls are dropped, except its IME.
    fn show_embedder_control(&self, _webview: WebView, control: EmbedderControl) {
        let servo_id = control.id();
        if let EmbedderControl::InputMethod(input) = &control {
            self.shared
                .host
                .input_method(self.view(), Some(rect(input.position())));
            return;
        }
        let Source::Tab(tab) = self.source else {
            return;
        };
        let shared = &self.shared;
        let id = shared.next_control.get() + 1;
        shared.next_control.set(id);
        let (shown, pending) = match control {
            EmbedderControl::SimpleDialog(dialog) => {
                let shown = match &dialog {
                    SimpleDialog::Alert(alert) => Control::alert(alert.message()),
                    SimpleDialog::Confirm(confirm) => Control::confirm(confirm.message()),
                    SimpleDialog::Prompt(prompt) => {
                        Control::prompt(prompt.message(), prompt.current_value())
                    }
                };
                (shown, Pending::Dialog(dialog))
            }
            EmbedderControl::ContextMenu(menu) => {
                let items = menu.items().iter().map(|item| match item {
                    ContextMenuItem::Item { label, enabled, .. } => MenuItem::item(label, *enabled),
                    ContextMenuItem::Separator => MenuItem::separator(),
                });
                let shown = Control::context_menu(shared.context_point.get(), items);
                (shown, Pending::Menu(menu))
            }
            EmbedderControl::SelectElement(select) => {
                let options = select.options().iter().flat_map(|entry| match entry {
                    SelectElementOptionOrOptgroup::Option(option) => vec![SelectOption::new(
                        option.id,
                        &option.label,
                        option.is_disabled,
                        None,
                    )],
                    SelectElementOptionOrOptgroup::Optgroup { label, options } => options
                        .iter()
                        .map(|option| {
                            SelectOption::new(
                                option.id,
                                &option.label,
                                option.is_disabled,
                                Some(label),
                            )
                        })
                        .collect(),
                });
                let shown = Control::select(
                    rect(select.position()),
                    select.allow_select_multiple(),
                    options,
                    &select.selected_options(),
                );
                (shown, Pending::Select(select))
            }
            EmbedderControl::FilePicker(picker) => {
                // Only right after a click or a key in this page, and one
                // dialog per input (a script's `input.click()` loop gets
                // none). Dropping the picker answers "nothing chosen".
                let input = self.last_input.get().map(|input| input.at);
                if !controls::may_pick_files(input, Instant::now()) {
                    eprintln!("{SECURITY_LOG} a file picker without a click or a key in the page");
                    return;
                }
                self.last_input.set(None);
                let request = FileRequest {
                    extensions: picker
                        .filter_patterns()
                        .iter()
                        .map(|pattern| pattern.0.clone())
                        .filter(|extension| {
                            !extension.is_empty()
                                && extension.len() <= 16
                                && extension.bytes().all(|b| b.is_ascii_alphanumeric())
                        })
                        .take(controls::MAX_MENU_ITEMS)
                        .collect(),
                    multiple: picker.allow_select_multiple(),
                };
                shared
                    .controls
                    .borrow_mut()
                    .insert(id, (tab, servo_id, Pending::Files(picker)));
                shared.host.file_picker(tab, id, request);
                return;
            }
            // `<input type=color>` is not drawn yet: dropping it keeps the
            // colour.
            EmbedderControl::ColorPicker(_) | EmbedderControl::InputMethod(_) => return,
        };
        shared
            .controls
            .borrow_mut()
            .insert(id, (tab, servo_id, pending));
        shared.host.control_shown(tab, id, shown);
    }

    fn hide_embedder_control(&self, _webview: WebView, servo_id: EmbedderControlId) {
        let found = self
            .shared
            .controls
            .borrow()
            .iter()
            .find(|(_, (_, id, _))| *id == servo_id)
            .map(|(id, (tab, _, _))| (*id, *tab));
        match found {
            Some((id, tab)) => {
                self.shared.controls.borrow_mut().remove(&id);
                self.shared.host.control_hidden(tab, id);
            }
            // The IME's field lost the focus.
            None => self.shared.host.input_method(self.view(), None),
        }
    }

    /// The webviews' consoles, in debug builds only (pages can log anything).
    fn show_console_message(
        &self,
        _webview: WebView,
        level: servo::ConsoleLogLevel,
        message: String,
    ) {
        if cfg!(debug_assertions) {
            eprintln!("hune: console of {:?} {level:?}: {message}", self.view());
        }
    }

    fn notify_crashed(&self, _webview: WebView, reason: String, _backtrace: Option<String>) {
        eprintln!("hune: a page crashed: {reason}");
        if let Source::Tab(tab) = self.source {
            self.shared.host.crashed(tab);
        }
    }

    /// The page closed its tab (`window.close()`; Servo lets a page close
    /// only a tab a page opened).
    fn notify_closed(&self, _webview: WebView) {
        if let Source::Tab(tab) = self.source {
            self.shared.host.tab_closed_by_page(tab);
        }
    }

    fn notify_new_frame_ready(&self, _webview: WebView) {
        // A hidden tab's frame is never drawn: no paint, no redraw.
        if self.shown() {
            self.dirty.set(true);
            self.shared.host.new_frame_ready(self.view());
        }
    }

    fn notify_load_status_changed(&self, _webview: WebView, status: LoadStatus) {
        if matches!(status, LoadStatus::Complete) {
            self.shared.host.load_complete(self.view());
            if self.shared.gesture_on_load && self.source != Source::Chrome {
                self.last_input.set(Some(UserInput {
                    at: Instant::now(),
                    middle: false,
                }));
            }
        }
        let load = match status {
            LoadStatus::Started => Load::Started,
            LoadStatus::HeadParsed => Load::HeadParsed,
            LoadStatus::Complete => Load::Complete,
            LoadStatus::Stopped => Load::Stopped,
        };
        self.page_changed(Change::Load(load));
    }

    fn notify_url_changed(&self, _webview: WebView, url: Url) {
        self.page_changed(Change::Url(url));
    }

    fn notify_page_title_changed(&self, _webview: WebView, title: Option<String>) {
        self.page_changed(Change::Title(title));
    }

    fn notify_history_changed(&self, _webview: WebView, entries: Vec<Url>, current: usize) {
        self.page_changed(Change::History { entries, current });
    }

    fn notify_favicon_changed(&self, webview: WebView) {
        if self.source == Source::Chrome {
            return;
        }
        let favicon = webview.favicon().and_then(|image| {
            favicon_data_url(image.width, image.height, image.format, image.data())
        });
        self.page_changed(Change::Favicon(favicon));
    }

    fn notify_status_text_changed(&self, _webview: WebView, status: Option<String>) {
        self.page_changed(Change::Status(status));
    }

    fn notify_cursor_changed(&self, _webview: WebView, new_cursor: servo::Cursor) {
        if self.shown() {
            self.shared
                .host
                .cursor_changed(self.view(), cursor(new_cursor));
        }
    }

    fn notify_input_event_handled(
        &self,
        _webview: WebView,
        id: InputEventId,
        result: InputEventResult,
    ) {
        let Some(event) = self.pending_keys.borrow_mut().remove(&id) else {
            return;
        };
        let used = InputEventResult::DefaultPrevented
            | InputEventResult::Consumed
            | InputEventResult::DispatchFailed;
        if !result.intersects(used) && self.shown() {
            self.shared.host.key_unhandled(self.view(), event);
        }
    }
}

/// Largest side of a favicon sent to the chrome, in pixels (16 CSS pixels
/// at 200 %).
const FAVICON_SIZE: u32 = 32;
/// Most bytes of a favicon's `data:` URL.
const FAVICON_MAX: usize = 16 * 1024;
/// Larger favicons are not shown: scaling one down would cost more than it
/// is worth.
const FAVICON_SOURCE_MAX: u32 = 1024;

/// A favicon as a `data:image/png;base64,…` URL, at most [`FAVICON_SIZE`]
/// pixels a side and [`FAVICON_MAX`] bytes. `None` if the pixels do not
/// match the size and format.
fn rect(rect: DeviceIntRect) -> [i32; 4] {
    [rect.min.x, rect.min.y, rect.width(), rect.height()]
}

fn favicon_data_url(
    width: u32,
    height: u32,
    format: servo::PixelFormat,
    data: &[u8],
) -> Option<String> {
    use base64::Engine as _;
    use servo::PixelFormat as F;

    if width.max(height) > FAVICON_SOURCE_MAX {
        return None;
    }
    let pixels = width as usize * height as usize;
    if pixels == 0 {
        return None;
    }
    let channels = match format {
        F::K8 => 1,
        F::KA8 => 2,
        F::RGB8 => 3,
        F::RGBA8 | F::BGRA8 => 4,
    };
    let data = data.get(..pixels.checked_mul(channels)?)?;
    let rgba: Vec<u8> = data
        .chunks_exact(channels)
        .flat_map(|p| match format {
            F::K8 => [p[0], p[0], p[0], 255],
            F::KA8 => [p[0], p[0], p[0], p[1]],
            F::RGB8 => [p[0], p[1], p[2], 255],
            F::RGBA8 => [p[0], p[1], p[2], p[3]],
            F::BGRA8 => [p[2], p[1], p[0], p[3]],
        })
        .collect();
    let mut image = RgbaImage::from_raw(width, height, rgba)?;
    if width.max(height) > FAVICON_SIZE {
        let scale = f64::from(FAVICON_SIZE) / f64::from(width.max(height));
        let w = ((f64::from(width) * scale).round() as u32).max(1);
        let h = ((f64::from(height) * scale).round() as u32).max(1);
        image = image::imageops::resize(&image, w, h, image::imageops::FilterType::Triangle);
    }
    let mut png = std::io::Cursor::new(Vec::new());
    image.write_to(&mut png, image::ImageFormat::Png).ok()?;
    let url = format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(png.into_inner())
    );
    (url.len() <= FAVICON_MAX).then_some(url)
}

fn cursor(cursor: servo::Cursor) -> Cursor {
    use servo::Cursor as S;
    match cursor {
        S::None => Cursor::None,
        S::Default => Cursor::Default,
        S::Pointer => Cursor::Pointer,
        S::ContextMenu => Cursor::ContextMenu,
        S::Help => Cursor::Help,
        S::Progress => Cursor::Progress,
        S::Wait => Cursor::Wait,
        S::Cell => Cursor::Cell,
        S::Crosshair => Cursor::Crosshair,
        S::Text => Cursor::Text,
        S::VerticalText => Cursor::VerticalText,
        S::Alias => Cursor::Alias,
        S::Copy => Cursor::Copy,
        S::Move => Cursor::Move,
        S::NoDrop => Cursor::NoDrop,
        S::NotAllowed => Cursor::NotAllowed,
        S::Grab => Cursor::Grab,
        S::Grabbing => Cursor::Grabbing,
        S::EResize => Cursor::EResize,
        S::NResize => Cursor::NResize,
        S::NeResize => Cursor::NeResize,
        S::NwResize => Cursor::NwResize,
        S::SResize => Cursor::SResize,
        S::SeResize => Cursor::SeResize,
        S::SwResize => Cursor::SwResize,
        S::WResize => Cursor::WResize,
        S::EwResize => Cursor::EwResize,
        S::NsResize => Cursor::NsResize,
        S::NeswResize => Cursor::NeswResize,
        S::NwseResize => Cursor::NwseResize,
        S::ColResize => Cursor::ColResize,
        S::RowResize => Cursor::RowResize,
        S::AllScroll => Cursor::AllScroll,
        S::ZoomIn => Cursor::ZoomIn,
        S::ZoomOut => Cursor::ZoomOut,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overrides_of_the_wrong_type_are_skipped() {
        let mut preferences = Preferences::default();
        let before = preferences.thread_pool_workers_max;
        apply_overrides(
            &mut preferences,
            "thread_pool_workers_max=many;layout_threads=-1;js_offthread_compilation_enabled=1;             shell_background_color_rgba=0;nope=1;broken",
        );
        assert_eq!(preferences.thread_pool_workers_max, before);
    }

    #[test]
    fn overrides_of_each_type_apply() {
        let mut preferences = Preferences::default();
        apply_overrides(
            &mut preferences,
            " thread_pool_workers_max = 3 ;js_offthread_compilation_enabled=false",
        );
        assert_eq!(preferences.thread_pool_workers_max, 3);
        assert!(!preferences.js_offthread_compilation_enabled);
    }

    #[test]
    fn favicons_become_small_png_data_urls() {
        use base64::Engine as _;
        use servo::PixelFormat as F;
        let decode = |url: String| {
            let png = url
                .strip_prefix("data:image/png;base64,")
                .unwrap()
                .to_owned();
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(png)
                .unwrap();
            image::load_from_memory(&bytes).unwrap().to_rgba8()
        };
        let red_bgra = [0u8, 0, 255, 255].repeat(16 * 16);
        let image = decode(favicon_data_url(16, 16, F::BGRA8, &red_bgra).unwrap());
        assert_eq!(image.dimensions(), (16, 16));
        assert_eq!(image.get_pixel(3, 3).0, [255, 0, 0, 255]);

        let big = [10u8, 20, 30].repeat(256 * 128);
        let image = decode(favicon_data_url(256, 128, F::RGB8, &big).unwrap());
        assert_eq!(image.dimensions(), (32, 16));

        assert!(favicon_data_url(2, 2, F::K8, &[128; 4]).is_some());
        // Too few bytes for the size, or no pixels.
        assert!(favicon_data_url(16, 16, F::RGBA8, &[0; 10]).is_none());
        assert!(favicon_data_url(0, 16, F::RGBA8, &[]).is_none());
        assert!(favicon_data_url(u32::MAX, u32::MAX, F::RGBA8, &[]).is_none());
        assert!(favicon_data_url(2048, 1, F::K8, &[0; 2048]).is_none());
    }

    #[test]
    fn values_parse_by_type() {
        assert_eq!(parse_value("u64", "-1"), None);
        assert_eq!(parse_value("i64", "-1"), Some(PrefValue::Int(-1)));
        assert_eq!(parse_value("f64", "0.5"), Some(PrefValue::Float(0.5)));
        assert_eq!(parse_value("bool", "1"), None);
        assert_eq!(parse_value("[f64; 4]", "0"), None);
        assert_eq!(
            parse_value("alloc::string::String", "x"),
            Some(PrefValue::Str("x".into()))
        );
    }
}
