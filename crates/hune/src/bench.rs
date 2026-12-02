//! Measurement mode for the transparency spike (`HUNE_BENCH=1`, development
//! builds or `HUNE_DEV_PREFS=1`): once both pages have loaded, runs fixed
//! phases, prints what each one measured, and quits. Local only.
//!
//! - `chrome`: the chrome animates, the content is left alone.
//! - `content`: the chrome's animations stop, the content scrolls.
//! - `both`: the chrome animates while the content scrolls.
//! - `resize`: the window takes a few sizes in turn.

use std::fmt::Write as _;
use std::time::{Duration, Instant};

use hune_core::stats::Summary;
use hune_engine::Painted;

const SETTLE: Duration = Duration::from_secs(2);
const SCROLL_EVERY: Duration = Duration::from_millis(16);
const SCROLL_STEP: f64 = 40.0;
const SCROLL_FLIP: Duration = Duration::from_secs(2);
/// Logical sizes the `resize` phase goes through, one per second.
pub const RESIZE_STEPS: [(f64, f64); 4] = [
    (1600.0, 900.0),
    (1000.0, 700.0),
    (1400.0, 1000.0),
    (1280.0, 800.0),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Settle,
    Chrome,
    Content,
    Both,
    Resize(usize),
    Done,
}

impl Phase {
    fn duration(self) -> Duration {
        match self {
            Phase::Settle => SETTLE,
            Phase::Chrome | Phase::Content => Duration::from_secs(4),
            Phase::Both => Duration::from_secs(10),
            Phase::Resize(_) => Duration::from_secs(1),
            Phase::Done => Duration::MAX,
        }
    }

    fn next(self) -> Phase {
        match self {
            Phase::Settle => Phase::Chrome,
            Phase::Chrome => Phase::Content,
            Phase::Content => Phase::Both,
            Phase::Both => Phase::Resize(0),
            Phase::Resize(step) if step + 1 < RESIZE_STEPS.len() => Phase::Resize(step + 1),
            Phase::Resize(_) | Phase::Done => Phase::Done,
        }
    }

    fn scrolls(self) -> bool {
        matches!(self, Phase::Content | Phase::Both)
    }
}

/// What the app must do after [`Bench::tick`].
#[derive(Debug, Default)]
pub struct Actions {
    /// Wheel delta in pixels to send to the content.
    pub scroll: Option<f64>,
    /// Script to run in the chrome page.
    pub chrome_script: Option<&'static str>,
    /// Logical window size to request.
    pub resize: Option<(f64, f64)>,
    pub quit: bool,
}

#[derive(Default)]
struct Record {
    frames: usize,
    content_paints: usize,
    chrome_paints: usize,
    work: Vec<Duration>,
    intervals: Vec<Duration>,
}

pub struct Bench {
    phase: Phase,
    phase_start: Instant,
    last_scroll: Instant,
    last_present: Option<Instant>,
    record: Record,
    report: String,
}

impl Bench {
    pub fn new(now: Instant) -> Self {
        Self {
            phase: Phase::Settle,
            phase_start: now,
            last_scroll: now,
            last_present: None,
            record: Record::default(),
            report: String::new(),
        }
    }

    pub fn phase(&self) -> Phase {
        self.phase
    }

    /// Advances the phases. Call often (every few milliseconds) once both
    /// pages have loaded.
    pub fn tick(&mut self, now: Instant) -> Actions {
        let mut actions = Actions::default();
        if self.phase == Phase::Done {
            return actions;
        }
        if now.duration_since(self.phase_start) >= self.phase.duration() {
            self.finish_phase(now);
            self.phase = self.phase.next();
            self.phase_start = now;
            self.last_present = None;
            match self.phase {
                Phase::Content => {
                    actions.chrome_script = Some("document.documentElement.classList.add('still')");
                }
                Phase::Both => {
                    actions.chrome_script =
                        Some("document.documentElement.classList.remove('still')");
                }
                Phase::Resize(step) => actions.resize = Some(RESIZE_STEPS[step]),
                Phase::Done => {
                    actions.quit = true;
                    return actions;
                }
                Phase::Settle | Phase::Chrome => {}
            }
        }
        if self.phase.scrolls() && now.duration_since(self.last_scroll) >= SCROLL_EVERY {
            self.last_scroll = now;
            let elapsed = now.duration_since(self.phase_start).as_secs_f64();
            let down = ((elapsed / SCROLL_FLIP.as_secs_f64()) as u64).is_multiple_of(2);
            // Negative deltas scroll down, as winit's.
            actions.scroll = Some(if down { -SCROLL_STEP } else { SCROLL_STEP });
        }
        actions
    }

    /// Records one presented frame: what was painted and how long the frame
    /// took from the start of painting until the GPU finished it.
    pub fn frame(&mut self, painted: Painted, work: Duration, presented: Instant) {
        let record = &mut self.record;
        record.frames += 1;
        record.content_paints += usize::from(painted.content);
        record.chrome_paints += usize::from(painted.chrome);
        record.work.push(work);
        if let Some(last) = self.last_present {
            record.intervals.push(presented.duration_since(last));
        }
        self.last_present = Some(presented);
    }

    fn finish_phase(&mut self, now: Instant) {
        let record = std::mem::take(&mut self.record);
        if self.phase == Phase::Settle {
            return;
        }
        let seconds = now.duration_since(self.phase_start).as_secs_f64();
        let none = "n=0".to_owned();
        let _ = writeln!(
            self.report,
            "{:?} {:.1} s: frames {}, content paints {}, chrome paints {}\n  work (paint + composite + glFinish) {}\n  interval between presents {}",
            self.phase,
            seconds,
            record.frames,
            record.content_paints,
            record.chrome_paints,
            Summary::of(&record.work).map_or(none.clone(), |s| s.to_string()),
            Summary::of(&record.intervals).map_or(none, |s| s.to_string()),
        );
    }

    pub fn report(&self) -> &str {
        &self.report
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phases_run_in_order_then_quit() {
        let start = Instant::now();
        let mut bench = Bench::new(start);
        let mut now = start;
        let mut seen = vec![bench.phase()];
        let mut scripts = Vec::new();
        let mut resizes = 0;
        loop {
            now += Duration::from_millis(5);
            let actions = bench.tick(now);
            scripts.extend(actions.chrome_script);
            resizes += usize::from(actions.resize.is_some());
            if seen.last() != Some(&bench.phase()) {
                seen.push(bench.phase());
            }
            if actions.quit {
                break;
            }
        }
        assert_eq!(
            seen,
            [
                Phase::Settle,
                Phase::Chrome,
                Phase::Content,
                Phase::Both,
                Phase::Resize(0),
                Phase::Resize(1),
                Phase::Resize(2),
                Phase::Resize(3),
                Phase::Done
            ]
        );
        assert_eq!(scripts.len(), 2);
        assert_eq!(resizes, RESIZE_STEPS.len());
        assert!(bench.report().contains("Both 10.0 s"));
    }

    #[test]
    fn scrolls_only_in_scrolling_phases() {
        let start = Instant::now();
        let mut bench = Bench::new(start);
        assert!(
            bench
                .tick(start + Duration::from_millis(100))
                .scroll
                .is_none()
        );
        bench.tick(start + SETTLE);
        bench.tick(start + SETTLE + Duration::from_secs(4));
        assert_eq!(bench.phase(), Phase::Content);
        let scroll = bench.tick(start + SETTLE + Duration::from_secs(4) + SCROLL_EVERY);
        assert_eq!(scroll.scroll, Some(-SCROLL_STEP));
    }
}
