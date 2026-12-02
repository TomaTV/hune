//! M1 transparency spike, criteria 1 and 2 (docs/research/14-phase1-plan.md):
//! renders the chrome spike page into its surface on the real GPU and checks
//! the alpha of known pixels.
//!
//! Needs a GPU and a desktop session, hence ignored by default:
//! `cargo test -p hune-engine --test transparency -- --ignored --nocapture`.
//! Set `HUNE_TEST_OUT=<dir>` to keep the read-back surface as `chrome.png`.

#![cfg(windows)]

use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use hune_engine::{Engine, EngineHost, EngineOptions, RgbaImage, SPIKE_URL, View};
use winit::dpi::PhysicalSize;
use winit::event_loop::EventLoop;
use winit::platform::windows::EventLoopBuilderExtWindows;
use winit::raw_window_handle::{HasDisplayHandle, HasWindowHandle};
use winit::window::Window;

const SIZE: (u32, u32) = (1024, 768);

/// Positions in `hune-chrome/ui/spike.html`, at scale 1.
const EMPTY: (u32, u32) = (640, 400);
const OPAQUE_CARD: (u32, u32) = (132, 128);
const HALF_PANEL: (u32, u32) = (132, 700);
const SAND: [u8; 3] = [251, 246, 238];

#[derive(Default)]
struct Host {
    chrome_loaded: Cell<Option<Instant>>,
}

impl EngineHost for Host {
    fn new_frame_ready(&self, _view: View) {}

    fn load_complete(&self, view: View) {
        if view == View::Chrome {
            self.chrome_loaded.set(Some(Instant::now()));
        }
    }
}

#[test]
#[ignore = "needs a GPU and a desktop session"]
fn chrome_surface_keeps_its_alpha() {
    let event_loop = EventLoop::builder().with_any_thread(true).build().unwrap();
    #[allow(deprecated)]
    let window = event_loop
        .create_window(
            Window::default_attributes()
                .with_visible(false)
                .with_inner_size(PhysicalSize::new(SIZE.0, SIZE.1)),
        )
        .unwrap();
    let host = Rc::new(Host::default());
    let engine = Engine::new(
        event_loop.display_handle().unwrap(),
        window.window_handle().unwrap(),
        EngineOptions {
            size: SIZE,
            scale_factor: 1.0,
            chrome_url: Some(SPIKE_URL),
            surface_per_tab: false,
            allow_popups: false,
            gesture_on_load: false,
            data_dir: None,
            caret_blink_ms: Some(600),
        },
        Arc::new(|| {}),
        host.clone(),
    )
    .unwrap();
    println!("GL_RENDERER {}", engine.gl_renderer());

    // Paint until the chrome page has loaded and has been painted for a while
    // (fonts, first animation frames).
    let start = Instant::now();
    let mut painted_after_load = 0;
    loop {
        engine.spin();
        let painted = engine.paint();
        if let Some(loaded) = host.chrome_loaded.get() {
            painted_after_load += usize::from(painted.chrome);
            if painted_after_load >= 2 && loaded.elapsed() > Duration::from_millis(1500) {
                break;
            }
        }
        assert!(
            start.elapsed() < Duration::from_secs(30),
            "the chrome page did not load and paint in 30 s"
        );
        std::thread::sleep(Duration::from_millis(5));
    }

    let image = engine
        .read_surface(View::Chrome)
        .expect("read the chrome surface");
    assert_eq!(image.dimensions(), SIZE);
    if let Some(dir) = std::env::var_os("HUNE_TEST_OUT") {
        let dir = std::path::PathBuf::from(dir);
        std::fs::create_dir_all(&dir).unwrap();
        image.save(dir.join("chrome.png")).unwrap();
    }

    let empty = pixel(&image, EMPTY);
    let card = pixel(&image, OPAQUE_CARD);
    let half = pixel(&image, HALF_PANEL);
    println!("empty {empty:?}, opaque card {card:?}, 50 % panel {half:?}");

    // Criterion 1: empty areas are fully transparent.
    assert_eq!(empty[3], 0, "empty area");
    // Criterion 2: the opaque card is opaque, the 50 % panel half transparent.
    assert_eq!(card[3], 255, "opaque card");
    for channel in 0..3 {
        assert!(
            card[channel].abs_diff(SAND[channel]) <= 2,
            "card colour {card:?}"
        );
    }
    assert!(
        (120..=135).contains(&half[3]),
        "50 % panel alpha {}",
        half[3]
    );

    // Premultiplied or straight: the panel's colour is sand times its alpha if
    // premultiplied, sand itself if straight.
    let alpha = f32::from(half[3]) / 255.0;
    let premultiplied =
        (0..3).all(|c| (f32::from(half[c]) - f32::from(SAND[c]) * alpha).abs() <= 2.0);
    let straight = (0..3).all(|c| half[c].abs_diff(SAND[c]) <= 2);
    println!("output alpha: premultiplied {premultiplied}, straight {straight}");
    assert!(
        premultiplied,
        "the compositor blends premultiplied textures"
    );

    // A premultiplied pixel never has a colour channel above its alpha. One
    // that does would show as a light fringe once composited (criterion 3).
    let invalid = image
        .pixels()
        .filter(|p| p.0[..3].iter().any(|&c| c > p.0[3].saturating_add(1)))
        .count();
    println!("pixels with colour above alpha: {invalid}");
    assert_eq!(invalid, 0);
}

fn pixel(image: &RgbaImage, (x, y): (u32, u32)) -> [u8; 4] {
    image.get_pixel(x, y).0
}
