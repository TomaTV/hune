// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::cell::{Cell, RefCell};
use std::error::Error;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Instant;

use hune_core::startup::{Mark, StartupTimeline};
use hune_engine::{Engine, EngineHost};
use url::Url;
use winit::application::ApplicationHandler;
use winit::dpi::{LogicalSize, PhysicalPosition};
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop, EventLoopProxy};
use winit::raw_window_handle::{HasDisplayHandle, HasWindowHandle};
use winit::window::{Window, WindowId};

const DEFAULT_URL: &str = "https://servo.org";
/// Pixels per wheel line, as in Servo's winit example and servoshell.
const LINE_HEIGHT: f64 = 76.0;
const STARTUP_LOG_MAX: u64 = 64 * 1024;

fn main() -> Result<(), Box<dyn Error>> {
    let start = Instant::now();
    let url = parse_url(
        &std::env::args()
            .nth(1)
            .unwrap_or_else(|| DEFAULT_URL.to_owned()),
    )?;

    let event_loop = EventLoop::<Wake>::with_user_event().build()?;
    let mut app = App {
        url,
        proxy: event_loop.create_proxy(),
        timeline: Rc::new(RefCell::new(StartupTimeline::new(start))),
        running: None,
        cursor: PhysicalPosition::default(),
    };
    event_loop.run_app(&mut app)?;
    Ok(())
}

#[derive(Debug)]
struct Wake;

struct App {
    url: Url,
    proxy: EventLoopProxy<Wake>,
    timeline: Rc<RefCell<StartupTimeline>>,
    running: Option<Running>,
    cursor: PhysicalPosition<f64>,
}

struct Running {
    engine: Engine,
    host: Rc<Host>,
}

struct Host {
    window: Window,
    url: Url,
    timeline: Rc<RefCell<StartupTimeline>>,
    loaded: Cell<bool>,
}

impl EngineHost for Host {
    fn new_frame_ready(&self) {
        self.window.request_redraw();
    }

    fn load_complete(&self) {
        self.loaded.set(true);
        self.timeline
            .borrow_mut()
            .record(Mark::LoadComplete, Instant::now());
    }
}

impl Host {
    fn frame_presented(&self) {
        let now = Instant::now();
        let mut timeline = self.timeline.borrow_mut();
        timeline.record(Mark::FirstFrame, now);
        if self.loaded.get() && timeline.record(Mark::FirstFrameAfterLoad, now) {
            write_startup_log(&self.url, &timeline);
        }
    }
}

impl ApplicationHandler<Wake> for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.running.is_some() {
            return;
        }
        let attributes = Window::default_attributes()
            .with_title("Hune")
            .with_inner_size(LogicalSize::new(1280.0, 800.0));
        let window = match event_loop.create_window(attributes) {
            Ok(window) => window,
            Err(error) => {
                eprintln!("hune: could not create the window: {error}");
                event_loop.exit();
                return;
            }
        };
        self.timeline
            .borrow_mut()
            .record(Mark::WindowShown, Instant::now());

        let host = Rc::new(Host {
            window,
            url: self.url.clone(),
            timeline: self.timeline.clone(),
            loaded: Cell::new(false),
        });
        let proxy = self.proxy.clone();
        let waker = Arc::new(move || {
            // Fails only once the event loop has exited.
            let _ = proxy.send_event(Wake);
        });

        let engine = match (event_loop.display_handle(), host.window.window_handle()) {
            (Ok(display), Ok(window)) => {
                let size = host.window.inner_size();
                Engine::new(
                    display,
                    window,
                    (size.width, size.height),
                    host.window.scale_factor() as f32,
                    self.url.as_str(),
                    waker,
                    host.clone(),
                )
                .map_err(|error| error.to_string())
            }
            (Err(error), _) | (_, Err(error)) => Err(error.to_string()),
        };
        match engine {
            Ok(engine) => {
                self.timeline
                    .borrow_mut()
                    .record(Mark::EngineReady, Instant::now());
                self.running = Some(Running { engine, host });
            }
            Err(error) => {
                eprintln!("hune: could not start the engine: {error}");
                event_loop.exit();
            }
        }
    }

    fn user_event(&mut self, _event_loop: &ActiveEventLoop, _event: Wake) {
        if let Some(running) = &self.running {
            running.engine.spin();
        }
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        let Some(running) = &self.running else {
            return;
        };
        let engine = &running.engine;
        engine.spin();

        let (x, y) = (self.cursor.x as f32, self.cursor.y as f32);
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::RedrawRequested => {
                engine.paint();
                running.host.frame_presented();
            }
            WindowEvent::Resized(size) => engine.resize(size.width, size.height),
            WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
                engine.set_scale_factor(scale_factor as f32);
            }
            WindowEvent::CursorMoved { position, .. } => {
                self.cursor = position;
                engine.pointer_moved(position.x as f32, position.y as f32);
            }
            WindowEvent::MouseInput {
                state,
                button: MouseButton::Left,
                ..
            } => engine.primary_button(state == ElementState::Pressed, x, y),
            WindowEvent::MouseWheel { delta, .. } => match delta {
                MouseScrollDelta::LineDelta(dx, dy) => engine.wheel(
                    f64::from(dx) * LINE_HEIGHT,
                    f64::from(dy) * LINE_HEIGHT,
                    true,
                    x,
                    y,
                ),
                MouseScrollDelta::PixelDelta(delta) => engine.wheel(delta.x, delta.y, false, x, y),
            },
            _ => {}
        }
    }
}

/// Appends the startup timeline to stderr and `%LOCALAPPDATA%\Hune\startup.log`,
/// in debug builds or when `HUNE_STARTUP_LOG` is set. Local only: Hune sends
/// no telemetry. The log names the page by scheme and host only, and starts
/// over once it passes `STARTUP_LOG_MAX` bytes.
fn write_startup_log(url: &Url, timeline: &StartupTimeline) {
    if !cfg!(debug_assertions) && std::env::var_os("HUNE_STARTUP_LOG").is_none() {
        return;
    }
    let page = match url.host_str() {
        Some(host) => format!("{}://{host}", url.scheme()),
        None => format!("{}:", url.scheme()),
    };
    let entry = format!(
        "--- {page}
{timeline}"
    );
    eprint!("{entry}");
    let Some(dir) = std::env::var_os("LOCALAPPDATA").map(|dir| PathBuf::from(dir).join("Hune"))
    else {
        return;
    };
    let path = dir.join("startup.log");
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
        eprintln!("hune: could not write the startup log: {error}");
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
    use super::parse_url;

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
    }
}
