//! The only crate that depends on Servo. The rest of Hune talks to the engine
//! through the types in this crate, so a Servo upgrade (and later the WebView2
//! fallback) touches one place.
//!
//! Each webview draws into its own `HuneSurface`: a texture in the window's
//! GL context. Hune's compositor then draws the textures into the window.

mod protocol;
mod surface;

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::fmt;
use std::rc::Rc;
use std::sync::Arc;

use dpi::PhysicalSize;
use euclid::Scale;
use gleam::gl;
use hune_core::ipc;
pub use hune_core::ipc::{Command, Event};
pub use hune_core::{Cursor, View};
pub use image::RgbaImage;
use keyboard_types::KeyboardEvent;
use raw_window_handle::{DisplayHandle, WindowHandle};
use servo::protocol_handler::ProtocolRegistry;
use servo::{
    DeviceIntRect, DevicePoint, EventLoopWaker, InputEvent, InputEventId, InputEventResult,
    LoadStatus, MouseButtonAction, MouseButtonEvent, MouseLeftViewportEvent, MouseMoveEvent,
    NavigationRequest, PrefValue, Preferences, RenderingContext, Servo, ServoBuilder, Theme,
    WebResourceLoad, WebResourceResponse, WebView, WebViewBuilder, WebViewDelegate, WheelDelta,
    WheelEvent, WheelMode, WindowRenderingContext,
};
use url::Url;

use crate::protocol::{ChromeId, HuneProtocol, SCHEME};
use crate::surface::HuneSurface;

/// The window frame: title bar, sidebar, the page as an inset card.
pub const CHROME_URL: &str = "hune://chrome/window.html";
/// The M1 transparency test page, for the pixel test and the bench.
pub const SPIKE_URL: &str = "hune://chrome/spike.html";

/// Called by the engine on the main thread.
pub trait EngineHost {
    /// `view` has a new frame: the host should request a redraw.
    fn new_frame_ready(&self, view: View);
    /// The page of `view` and all its subresources have loaded.
    fn load_complete(&self, view: View);
    /// `view` asks for another mouse cursor.
    fn cursor_changed(&self, _view: View, _cursor: Cursor) {}
    /// `view` handled a key without consuming it or preventing its default:
    /// the browser may use it (page-first shortcuts).
    fn key_unhandled(&self, _view: View, _event: KeyboardEvent) {}
}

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
    pub content_url: &'a str,
    /// `None` opens the content webview alone.
    pub chrome_url: Option<&'a str>,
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

/// One Servo instance drawing a content webview and an optional chrome
/// webview into textures of a native window's GL context.
///
/// Fields drop in order: the webviews close before Servo shuts down, and the
/// window context outlives the surfaces Servo still holds.
pub struct Engine {
    content: Page,
    chrome: Option<Page>,
    /// Commands from the chrome, filled while Servo spins.
    ipc: IpcQueue,
    servo: Servo,
    window: Rc<WindowRenderingContext>,
}

struct Page {
    webview: WebView,
    surface: Rc<HuneSurface>,
    /// A new frame is ready and not painted yet.
    dirty: Rc<Cell<bool>>,
    /// Keys sent to the page and not handled yet.
    pending_keys: PendingKeys,
}

type PendingKeys = Rc<RefCell<HashMap<InputEventId, KeyboardEvent>>>;

impl Engine {
    pub fn new(
        display: DisplayHandle<'_>,
        window: WindowHandle<'_>,
        options: EngineOptions<'_>,
        waker: Waker,
        host: Rc<dyn EngineHost>,
    ) -> Result<Self, EngineError> {
        let content_url = Url::parse(options.content_url).map_err(EngineError::InvalidUrl)?;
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

        let servo = ServoBuilder::default()
            .preferences(preferences())
            .protocol_registry(protocols)
            .event_loop_waker(Box::new(ServoWaker(waker)))
            .build();
        servo.setup_logging();

        let scale = Scale::new(options.scale_factor);
        let ipc = IpcQueue::default();
        let page = |view: View, url: Url| {
            let surface = Rc::new(HuneSurface::new(window_context.clone(), size));
            let dirty = Rc::new(Cell::new(false));
            let pending_keys = PendingKeys::default();
            let webview = WebViewBuilder::new(&servo, surface.clone())
                .url(url)
                .hidpi_scale_factor(scale)
                .delegate(Rc::new(Delegate {
                    view,
                    dirty: dirty.clone(),
                    pending_keys: pending_keys.clone(),
                    host: host.clone(),
                    chrome_id: chrome_id.clone(),
                    ipc: ipc.clone(),
                }))
                .build();
            if view == View::Chrome {
                let _ = chrome_id.set(Some(webview.id()));
            }
            Page {
                webview,
                surface,
                dirty,
                pending_keys,
            }
        };
        let content = page(View::Content, content_url);
        let chrome = chrome_url.map(|url| page(View::Chrome, url));
        // Without a chrome: no webview is the chrome (the handler waits for this).
        let _ = chrome_id.set(None);
        content.webview.set_focused(true);

        Ok(Self {
            content,
            chrome,
            ipc,
            servo,
            window: window_context,
        })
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

    /// Paints into its texture each webview that has a new frame, and only those.
    pub fn paint(&self) -> Painted {
        let paint = |page: &Page| {
            let dirty = page.dirty.replace(false);
            if dirty {
                page.webview.paint();
            }
            dirty
        };
        Painted {
            content: paint(&self.content),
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
        std::mem::take(&mut *self.ipc.borrow_mut())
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

    /// Resizes one webview (the content follows the chrome's card).
    pub fn resize_view(&self, view: View, width: u32, height: u32) {
        if let Some(page) = self.page(view) {
            self.make_current();
            page.webview
                .resize(PhysicalSize::new(width.max(1), height.max(1)));
        }
    }

    pub fn set_scale_factor(&self, scale_factor: f32) {
        for page in self.pages() {
            page.webview
                .set_hidpi_scale_factor(Scale::new(scale_factor));
        }
    }

    /// Tells every page whether the system is in dark mode
    /// (`prefers-color-scheme`).
    pub fn set_dark(&self, dark: bool) {
        let theme = || if dark { Theme::Dark } else { Theme::Light };
        for page in self.pages() {
            page.webview.notify_theme_change(theme());
        }
    }

    /// Gives the keyboard focus to `view`, and takes it from the other.
    pub fn set_focus(&self, view: View) {
        for page in self.pages() {
            page.webview.set_focused(false);
        }
        if let Some(page) = self.page(view) {
            page.webview.set_focused(true);
        }
    }

    /// The cursor `view` asks for.
    pub fn cursor(&self, view: View) -> Cursor {
        self.page(view)
            .map_or(Cursor::Default, |page| cursor(page.webview.cursor()))
    }

    /// The URL of the content page.
    pub fn content_url(&self) -> Option<String> {
        self.content.webview.url().map(String::from)
    }

    pub fn go_back(&self) {
        if self.content.webview.can_go_back() {
            self.content.webview.go_back(1);
        }
    }

    pub fn go_forward(&self) {
        if self.content.webview.can_go_forward() {
            self.content.webview.go_forward(1);
        }
    }

    pub fn reload(&self) {
        self.content.webview.reload();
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

    fn page(&self, view: View) -> Option<&Page> {
        match view {
            View::Content => Some(&self.content),
            View::Chrome => self.chrome.as_ref(),
        }
    }

    fn pages(&self) -> impl Iterator<Item = &Page> {
        std::iter::once(&self.content).chain(self.chrome.as_ref())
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
fn preferences() -> Preferences {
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
        thread_pool_workers_max: 2,
        thread_pool_async_runtime_workers_max: 2,
        thread_pool_webrender_workers_max: 2,
        ..Preferences::default()
    };
    let enabled =
        cfg!(debug_assertions) || std::env::var_os("HUNE_DEV_PREFS").is_some_and(|v| v == "1");
    if enabled && let Ok(overrides) = std::env::var("HUNE_PREFS") {
        apply_overrides(&mut preferences, &overrides);
    }
    preferences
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
    view: View,
    dirty: Rc<Cell<bool>>,
    pending_keys: PendingKeys,
    host: Rc<dyn EngineHost>,
    chrome_id: ChromeId,
    ipc: IpcQueue,
}

impl WebViewDelegate for Delegate {
    /// Every load of this webview passes here first (on the main thread).
    /// `hune://ipc` commands are answered here: queued if the chrome sent
    /// them, refused otherwise. Other loads go on as usual; `hune://chrome`
    /// files are checked again by the scheme's handler.
    fn load_web_resource(&self, webview: WebView, load: WebResourceLoad) {
        let url = load.request().url.as_url().clone();
        if url.scheme() != SCHEME || url.host_str() != Some(ipc::IPC_HOST) {
            return;
        }
        let caller = ipc::caller(Some(webview.id()), self.chrome_id.get().copied().flatten());
        if caller != ipc::Caller::Chrome || self.view != View::Chrome {
            eprintln!("hune: refused a command to hune://ipc from a page");
            load.intercept(WebResourceResponse::new(url)).cancel();
            return;
        }
        let method = load.request().method.as_str().to_owned();
        match ipc::parse(&method, url.path(), url.query()) {
            Ok(command) => self.ipc.borrow_mut().push(IpcRequest { command, load }),
            Err(error) => {
                eprintln!(
                    "hune: refused a command from the chrome: {}",
                    error.to_json()
                );
                respond(load, error.status(), error.to_json());
            }
        }
    }

    /// Content pages never reach `hune://chrome` or `hune://ipc`, and the
    /// chrome never leaves `hune://chrome` (`hune_core::ipc::may_navigate`).
    fn request_navigation(&self, _webview: WebView, request: NavigationRequest) {
        let url = &request.url;
        if ipc::may_navigate(self.view, url.scheme(), url.host_str()) {
            request.allow();
        } else {
            eprintln!(
                "hune: refused a navigation of the {:?} webview to {}://{}",
                self.view,
                url.scheme(),
                url.host_str().unwrap_or("")
            );
            request.deny();
        }
    }

    fn notify_new_frame_ready(&self, _webview: WebView) {
        self.dirty.set(true);
        self.host.new_frame_ready(self.view);
    }

    fn notify_load_status_changed(&self, _webview: WebView, status: LoadStatus) {
        if matches!(status, LoadStatus::Complete) {
            self.host.load_complete(self.view);
        }
    }

    fn notify_cursor_changed(&self, _webview: WebView, new_cursor: servo::Cursor) {
        self.host.cursor_changed(self.view, cursor(new_cursor));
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
        if !result.intersects(used) {
            self.host.key_unhandled(self.view, event);
        }
    }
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
