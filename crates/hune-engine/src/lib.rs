//! The only crate that depends on Servo. The rest of Hune talks to the engine
//! through the types in this crate, so a Servo upgrade (and later the WebView2
//! fallback) touches one place.

use std::fmt;
use std::rc::Rc;
use std::sync::Arc;

use dpi::PhysicalSize;
use euclid::Scale;
use raw_window_handle::{DisplayHandle, WindowHandle};
use servo::{
    DevicePoint, EventLoopWaker, InputEvent, LoadStatus, MouseButton, MouseButtonAction,
    MouseButtonEvent, MouseMoveEvent, PrefValue, Preferences, RenderingContext, Servo,
    ServoBuilder, WebView, WebViewBuilder, WebViewDelegate, WheelDelta, WheelEvent, WheelMode,
    WindowRenderingContext,
};
use url::Url;

/// Called by the engine on the main thread.
pub trait EngineHost {
    /// A new frame is ready: the host should request a redraw.
    fn new_frame_ready(&self);
    /// The page and all its subresources have loaded.
    fn load_complete(&self);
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

/// One Servo instance drawing one webview into a native window.
pub struct Engine {
    servo: Servo,
    rendering_context: Rc<WindowRenderingContext>,
    webview: WebView,
}

impl Engine {
    pub fn new(
        display: DisplayHandle<'_>,
        window: WindowHandle<'_>,
        (width, height): (u32, u32),
        scale_factor: f32,
        url: &str,
        waker: Waker,
        host: Rc<dyn EngineHost>,
    ) -> Result<Self, EngineError> {
        let url = Url::parse(url).map_err(EngineError::InvalidUrl)?;

        // Fails only if a provider is already installed, which is fine.
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();

        let rendering_context = Rc::new(
            WindowRenderingContext::new(display, window, PhysicalSize::new(width, height))
                .map_err(|error| EngineError::RenderingContext(format!("{error:?}")))?,
        );
        rendering_context
            .make_current()
            .map_err(|error| EngineError::RenderingContext(format!("{error:?}")))?;

        let servo = ServoBuilder::default()
            .preferences(preferences())
            .event_loop_waker(Box::new(ServoWaker(waker)))
            .build();
        servo.setup_logging();

        let webview = WebViewBuilder::new(&servo, rendering_context.clone())
            .url(url)
            .hidpi_scale_factor(Scale::new(scale_factor))
            .delegate(Rc::new(Delegate { host }))
            .build();
        webview.set_focused(true);

        Ok(Self {
            servo,
            rendering_context,
            webview,
        })
    }

    /// Lets Servo process its pending messages. Call on every event loop wake-up.
    pub fn spin(&self) {
        self.servo.spin_event_loop();
    }

    /// Paints the webview and presents the frame.
    pub fn paint(&self) {
        self.webview.paint();
        self.rendering_context.present();
    }

    pub fn resize(&self, width: u32, height: u32) {
        self.webview.resize(PhysicalSize::new(width, height));
    }

    pub fn set_scale_factor(&self, scale_factor: f32) {
        self.webview
            .set_hidpi_scale_factor(Scale::new(scale_factor));
    }

    /// Pointer position in physical pixels from the top left of the webview.
    pub fn pointer_moved(&self, x: f32, y: f32) {
        self.webview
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
        self.webview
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
        self.webview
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
}

/// Servo's preferences with Hune's defaults, then overrides from `HUNE_PREFS`
/// (`name=value;name=value`, Servo's field names). For measurements only:
/// settings will get their own UI.
fn preferences() -> Preferences {
    // Smaller pools: 8 fewer threads, same load and scroll times on a 4000-card
    // page (docs/research/14-phase1-plan.md, "Runtime after M0").
    let mut preferences = Preferences {
        thread_pool_workers_max: 2,
        thread_pool_async_runtime_workers_max: 2,
        thread_pool_webrender_workers_max: 2,
        ..Preferences::default()
    };
    let overrides = std::env::var("HUNE_PREFS").unwrap_or_default();
    for item in overrides.split(';').filter(|item| !item.trim().is_empty()) {
        let Some((name, value)) = item.split_once('=') else {
            eprintln!("HUNE_PREFS: ignored {item:?}, expected name=value");
            continue;
        };
        let name = name.trim();
        if Preferences::exists(name) {
            preferences.set_value(name, PrefValue::from_booleanish_str(value.trim()));
        } else {
            eprintln!("HUNE_PREFS: unknown preference {name:?}");
        }
    }
    preferences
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
    host: Rc<dyn EngineHost>,
}

impl WebViewDelegate for Delegate {
    fn notify_new_frame_ready(&self, _webview: WebView) {
        self.host.new_frame_ready();
    }

    fn notify_load_status_changed(&self, _webview: WebView, status: LoadStatus) {
        if matches!(status, LoadStatus::Complete) {
            self.host.load_complete();
        }
    }
}
