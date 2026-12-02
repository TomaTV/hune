//! The only crate that depends on Servo. The rest of Hune talks to the engine
//! through the types in this crate, so a Servo upgrade (and later the WebView2
//! fallback) touches one place.
//!
//! Each webview draws into its own `HuneSurface`: a texture in the window's
//! GL context. Hune's compositor then draws the textures into the window.

mod protocol;
mod surface;

use std::cell::Cell;
use std::fmt;
use std::rc::Rc;
use std::sync::Arc;

use dpi::PhysicalSize;
use euclid::Scale;
use gleam::gl;
pub use image::RgbaImage;
use raw_window_handle::{DisplayHandle, WindowHandle};
use servo::protocol_handler::ProtocolRegistry;
use servo::{
    DeviceIntRect, DevicePoint, EventLoopWaker, InputEvent, LoadStatus, MouseButton,
    MouseButtonAction, MouseButtonEvent, MouseMoveEvent, PrefValue, Preferences, RenderingContext,
    Servo, ServoBuilder, WebView, WebViewBuilder, WebViewDelegate, WheelDelta, WheelEvent,
    WheelMode, WindowRenderingContext,
};
use url::Url;

use crate::protocol::{HuneProtocol, SCHEME};
use crate::surface::HuneSurface;

/// The interface page drawn over the content.
pub const CHROME_URL: &str = "hune://chrome/spike.html";

/// A webview of the window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum View {
    /// The web page.
    Content,
    /// Hune's interface, drawn over the content with transparency.
    Chrome,
}

/// Called by the engine on the main thread.
pub trait EngineHost {
    /// `view` has a new frame: the host should request a redraw.
    fn new_frame_ready(&self, view: View);
    /// The page of `view` and all its subresources have loaded.
    fn load_complete(&self, view: View);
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
    servo: Servo,
    window: Rc<WindowRenderingContext>,
}

struct Page {
    webview: WebView,
    surface: Rc<HuneSurface>,
    /// A new frame is ready and not painted yet.
    dirty: Rc<Cell<bool>>,
}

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

        let mut protocols = ProtocolRegistry::default();
        // Fails only for the schemes Servo reserves, which `hune` is not.
        let _ = protocols.register(SCHEME, HuneProtocol);

        let servo = ServoBuilder::default()
            .preferences(preferences())
            .protocol_registry(protocols)
            .event_loop_waker(Box::new(ServoWaker(waker)))
            .build();
        servo.setup_logging();

        let scale = Scale::new(options.scale_factor);
        let page = |view: View, url: Url| {
            let surface = Rc::new(HuneSurface::new(window_context.clone(), size));
            let dirty = Rc::new(Cell::new(false));
            let webview = WebViewBuilder::new(&servo, surface.clone())
                .url(url)
                .hidpi_scale_factor(scale)
                .delegate(Rc::new(Delegate {
                    view,
                    dirty: dirty.clone(),
                    host: host.clone(),
                }))
                .build();
            Page {
                webview,
                surface,
                dirty,
            }
        };
        let content = page(View::Content, content_url);
        let chrome = chrome_url.map(|url| page(View::Chrome, url));
        content.webview.set_focused(true);

        Ok(Self {
            content,
            chrome,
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

    pub fn resize(&self, width: u32, height: u32) {
        let size = PhysicalSize::new(width.max(1), height.max(1));
        self.make_current();
        self.window.resize(size);
        for page in self.pages() {
            page.webview.resize(size);
        }
    }

    pub fn set_scale_factor(&self, scale_factor: f32) {
        for page in self.pages() {
            page.webview
                .set_hidpi_scale_factor(Scale::new(scale_factor));
        }
    }

    /// Pointer position in physical pixels from the top left of the webview.
    pub fn pointer_moved(&self, x: f32, y: f32) {
        self.content
            .webview
            .notify_input_event(InputEvent::MouseMove(MouseMoveEvent::new(
                DevicePoint::new(x, y).into(),
            )));
    }

    pub fn primary_button(&self, pressed: bool, x: f32, y: f32) {
        let action = if pressed {
            MouseButtonAction::Down
        } else {
            MouseButtonAction::Up
        };
        self.content
            .webview
            .notify_input_event(InputEvent::MouseButton(MouseButtonEvent::new(
                action,
                MouseButton::Primary,
                DevicePoint::new(x, y).into(),
            )));
    }

    /// Wheel scroll. `in_lines` is true for line deltas, false for pixel deltas.
    pub fn wheel(&self, dx: f64, dy: f64, in_lines: bool, x: f32, y: f32) {
        let mode = if in_lines {
            WheelMode::DeltaLine
        } else {
            WheelMode::DeltaPixel
        };
        self.content
            .webview
            .notify_input_event(InputEvent::Wheel(WheelEvent::new(
                WheelDelta {
                    x: dx,
                    y: dy,
                    z: 0.0,
                    mode,
                },
                DevicePoint::new(x, y).into(),
            )));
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
    host: Rc<dyn EngineHost>,
}

impl WebViewDelegate for Delegate {
    fn notify_new_frame_ready(&self, _webview: WebView) {
        self.dirty.set(true);
        self.host.new_frame_ready(self.view);
    }

    fn notify_load_status_changed(&self, _webview: WebView, status: LoadStatus) {
        if matches!(status, LoadStatus::Complete) {
            self.host.load_complete(self.view);
        }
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
