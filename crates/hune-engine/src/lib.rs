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
///
/// Fields drop in order: the webview closes before Servo shuts down.
pub struct Engine {
    webview: WebView,
    servo: Servo,
    rendering_context: Rc<WindowRenderingContext>,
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
            webview,
            servo,
            rendering_context,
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
/// read in debug builds, or in release builds when `HUNE_DEV_PREFS=1`, so a
/// variable left in the environment cannot change a user's build. Settings
/// will get their own UI.
fn preferences() -> Preferences {
    // Smaller pools: 8 fewer threads, same load and scroll times on a 4000-card
    // page (docs/research/14-phase1-plan.md, "Runtime after M0").
    let mut preferences = Preferences {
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
