//! Startup timeline: named marks relative to process start, recorded once each.

use std::fmt;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mark {
    /// The profile is found, locked, `config.toml` read.
    ProfileReady,
    /// The window exists, hidden.
    WindowCreated,
    /// The window is shown: on the chrome's first frame, or by the timeout.
    WindowShown,
    EngineReady,
    FirstFrame,
    LoadComplete,
    FirstFrameAfterLoad,
    ChromeLoadComplete,
    ChromeFirstFrameAfterLoad,
}

impl Mark {
    pub fn name(self) -> &'static str {
        match self {
            Mark::ProfileReady => "profile_ready",
            Mark::WindowCreated => "window_created",
            Mark::WindowShown => "window_shown",
            Mark::EngineReady => "engine_ready",
            Mark::FirstFrame => "first_frame",
            Mark::LoadComplete => "load_complete",
            Mark::FirstFrameAfterLoad => "first_frame_after_load",
            Mark::ChromeLoadComplete => "chrome_load_complete",
            Mark::ChromeFirstFrameAfterLoad => "chrome_first_frame_after_load",
        }
    }
}

pub struct StartupTimeline {
    start: Instant,
    marks: Vec<(Mark, Duration)>,
}

impl StartupTimeline {
    pub fn new(start: Instant) -> Self {
        Self {
            start,
            marks: Vec::new(),
        }
    }

    /// Records `mark` at `at`. Returns false if it was already recorded.
    pub fn record(&mut self, mark: Mark, at: Instant) -> bool {
        if self.get(mark).is_some() {
            return false;
        }
        self.marks
            .push((mark, at.saturating_duration_since(self.start)));
        true
    }

    pub fn get(&self, mark: Mark) -> Option<Duration> {
        self.marks.iter().find(|(m, _)| *m == mark).map(|(_, d)| *d)
    }
}

impl fmt::Display for StartupTimeline {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for (mark, elapsed) in &self.marks {
            writeln!(
                f,
                "{} {:.1} ms",
                mark.name(),
                elapsed.as_secs_f64() * 1000.0
            )?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_each_mark_once() {
        let start = Instant::now();
        let mut timeline = StartupTimeline::new(start);
        assert!(timeline.record(Mark::FirstFrame, start + Duration::from_millis(5)));
        assert!(!timeline.record(Mark::FirstFrame, start + Duration::from_millis(9)));
        assert_eq!(
            timeline.get(Mark::FirstFrame),
            Some(Duration::from_millis(5))
        );
        assert_eq!(timeline.get(Mark::WindowShown), None);
    }

    #[test]
    fn formats_in_recording_order() {
        let start = Instant::now();
        let mut timeline = StartupTimeline::new(start);
        timeline.record(Mark::WindowShown, start + Duration::from_micros(1500));
        timeline.record(Mark::FirstFrame, start + Duration::from_millis(40));
        assert_eq!(
            timeline.to_string(),
            "window_shown 1.5 ms\nfirst_frame 40.0 ms\n"
        );
    }
}
