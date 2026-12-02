// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bench;

use std::cell::{Cell, RefCell};
use std::error::Error;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use bench::{Bench, Phase};
use hune_compositor::{Alpha, Compositor, Layer};
use hune_core::startup::{Mark, StartupTimeline};
use hune_engine::{CHROME_URL, Engine, EngineHost, EngineOptions, Painted, View};
use url::Url;
use winit::application::ApplicationHandler;
use winit::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy};
use winit::raw_window_handle::{HasDisplayHandle, HasWindowHandle};
use winit::window::{Window, WindowId};

const DEFAULT_URL: &str = "https://servo.org";
/// Pixels per wheel line, as in Servo's winit example and servoshell.
const LINE_HEIGHT: f64 = 76.0;
const STARTUP_LOG_MAX: u64 = 64 * 1024;
/// Drawn under the content, for pages without a background of their own.
const UNDERLAY: [f32; 4] = [1.0, 1.0, 1.0, 1.0];
/// How long the capture mode waits after both pages have loaded.
const CAPTURE_DELAY: Duration = Duration::from_millis(1500);
/// Frames the capture mode saves after each resize of the bench.
const FRAMES_AFTER_RESIZE: usize = 3;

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
        switches: Switches::read(),
        proxy: event_loop.create_proxy(),
        timeline: Rc::new(RefCell::new(StartupTimeline::new(start))),
        running: None,
        cursor: PhysicalPosition::default(),
    };
    event_loop.run_app(&mut app)?;
    Ok(())
}

/// Development switches, read in debug builds, or in release builds with
/// `HUNE_DEV_PREFS=1` (as `HUNE_PREFS`).
#[derive(Default)]
struct Switches {
    /// `HUNE_NO_CHROME=1`: the content webview alone, to measure what the
    /// chrome webview costs.
    no_chrome: bool,
    /// `HUNE_SIZE=WxH`: initial inner size in physical pixels.
    size: Option<(u32, u32)>,
    /// `HUNE_BENCH=1`: see `bench.rs`.
    bench: bool,
    /// `HUNE_CAPTURE=<dir>`: saves the composited frame and the chrome
    /// surface as PNG once both pages have loaded, and the first frames
    /// after each resize of the bench.
    capture: Option<PathBuf>,
}

impl Switches {
    fn read() -> Self {
        let enabled =
            cfg!(debug_assertions) || std::env::var_os("HUNE_DEV_PREFS").is_some_and(|v| v == "1");
        if !enabled {
            return Self::default();
        }
        let var = |name| std::env::var(name).ok().filter(|value| !value.is_empty());
        Self {
            no_chrome: var("HUNE_NO_CHROME").is_some_and(|v| v == "1"),
            size: var("HUNE_SIZE").and_then(|value| {
                let (w, h) = value.split_once('x')?;
                Some((w.trim().parse().ok()?, h.trim().parse().ok()?))
            }),
            bench: var("HUNE_BENCH").is_some_and(|v| v == "1"),
            capture: var("HUNE_CAPTURE").map(PathBuf::from),
        }
    }
}

#[derive(Debug)]
struct Wake;

struct App {
    url: Url,
    switches: Switches,
    proxy: EventLoopProxy<Wake>,
    timeline: Rc<RefCell<StartupTimeline>>,
    running: Option<Running>,
    cursor: PhysicalPosition<f64>,
}

/// Fields drop in order: the compositor's GL objects go before the engine
/// destroys the context.
struct Running {
    compositor: Compositor,
    engine: Engine,
    host: Rc<Host>,
    bench: Option<Bench>,
    /// Frames still to save after a resize of the bench.
    resize_captures: usize,
    captured: bool,
    /// The window needs a frame even if no webview painted (first frame,
    /// resize). Otherwise a redraw with nothing new is skipped.
    needs_composite: bool,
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
}

impl EngineHost for Host {
    fn new_frame_ready(&self, _view: View) {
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
        let complete = timeline.get(Mark::FirstFrameAfterLoad).is_some()
            && (!self.has_chrome || timeline.get(Mark::ChromeFirstFrameAfterLoad).is_some());
        if new_mark && complete {
            write_startup_log(&self.url, &self.gl_renderer.borrow(), &timeline);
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
        let size = self.engine.begin_window_frame();
        let layers: Vec<Layer> = [View::Content, View::Chrome]
            .into_iter()
            .filter_map(|view| self.engine.texture(view))
            .map(|surface| Layer {
                texture: surface.texture,
                size: surface.size,
                origin: (0, 0),
                alpha: Alpha::Premultiplied,
            })
            .collect();
        self.compositor.draw(size, UNDERLAY, &layers);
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

impl ApplicationHandler<Wake> for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.running.is_some() {
            return;
        }
        let mut attributes = Window::default_attributes().with_title("Hune");
        attributes = match self.switches.size {
            Some((width, height)) => attributes.with_inner_size(PhysicalSize::new(width, height)),
            None => attributes.with_inner_size(LogicalSize::new(1280.0, 800.0)),
        };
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
                    EngineOptions {
                        size: (size.width, size.height),
                        scale_factor: host.window.scale_factor() as f32,
                        content_url: self.url.as_str(),
                        chrome_url: has_chrome.then_some(CHROME_URL),
                    },
                    waker,
                    host.clone(),
                )
                .map_err(|error| error.to_string())
            }
            (Err(error), _) | (_, Err(error)) => Err(error.to_string()),
        };
        let running = engine.and_then(|engine| {
            let compositor = Compositor::new(engine.gl())?;
            Ok((engine, compositor))
        });
        match running {
            Ok((engine, compositor)) => {
                self.timeline
                    .borrow_mut()
                    .record(Mark::EngineReady, Instant::now());
                let renderer = engine.gl_renderer();
                let size = host.window.inner_size();
                eprintln!(
                    "hune: GL_RENDERER {renderer}, window {}x{}",
                    size.width, size.height
                );
                *host.gl_renderer.borrow_mut() = renderer;
                self.running = Some(Running {
                    compositor,
                    engine,
                    host,
                    bench: None,
                    resize_captures: 0,
                    captured: false,
                    needs_composite: true,
                });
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

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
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
                running.engine.wheel(0.0, dy, false, 640.0, 400.0);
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
        let engine = &running.engine;
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::RedrawRequested => running.redraw(self.switches.capture.as_ref()),
            WindowEvent::Resized(size) => {
                engine.resize(size.width, size.height);
                running.needs_composite = true;
                running.host.window.request_redraw();
            }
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

/// The page by scheme and host only, for local logs.
fn page_name(url: &Url) -> String {
    match url.host_str() {
        Some(host) => format!("{}://{host}", url.scheme()),
        None => format!("{}:", url.scheme()),
    }
}

/// Appends the startup timeline to stderr and `%LOCALAPPDATA%\Hune\startup.log`,
/// in debug builds or when `HUNE_STARTUP_LOG` is set. Local only: Hune sends
/// no telemetry. The log names the page by scheme and host only.
fn write_startup_log(url: &Url, gl_renderer: &str, timeline: &StartupTimeline) {
    if !cfg!(debug_assertions) && std::env::var_os("HUNE_STARTUP_LOG").is_none() {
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
        assert!(parse_url("hune://chrome/spike.html").is_err());
    }
}
