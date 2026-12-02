//! Compact mode: the sidebar and the title bar step aside and the page
//! takes the whole window. They come back over the page, without resizing
//! it, when the pointer rests at the window's left or top edge, or by
//! keyboard (Ctrl+L reveals the title bar).
//!
//! Points are CSS pixels from the window's top left. Rust owns the edges:
//! the chrome page does not see the pointer over the window's resize
//! border, where an edge gesture usually ends.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::frame::FRAME_INSETS;

/// How far from the edge the pointer reveals a part, in CSS pixels: the
/// resize border and the gap around the page.
pub const HOT_ZONE: f32 = 8.0;
/// How long the pointer must stay in the hot zone: a pointer only crossing
/// the edge reveals nothing.
pub const REVEAL_DELAY: Duration = Duration::from_millis(120);
/// How long a revealed part stays once the pointer has left it.
pub const HIDE_DELAY: Duration = Duration::from_millis(400);
/// The gap around the page card, in CSS pixels (`--gap`).
const GAP: f32 = FRAME_INSETS.2;
/// How far from the left edge the pointer keeps the revealed sidebar. The
/// panel ends at `--side` (240 px: the gap, then 232 px); the extra 16 px
/// are slack, so a pointer that slips just past its edge does not start
/// the hide.
pub const SIDE_EXTENT: f32 = GAP + FRAME_INSETS.0 + GAP;
/// How far from the top the pointer keeps the revealed title bar. The
/// panel ends at 56 px (the gap and `--bar`); 8 px of slack, as above.
pub const BAR_EXTENT: f32 = GAP + FRAME_INSETS.1 + GAP;

/// What compact mode hides.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Mode {
    /// Nothing: the sidebar and the title bar stay.
    #[default]
    Off,
    /// The sidebar.
    Sidebar,
    /// The sidebar and the title bar.
    All,
}

impl Mode {
    pub fn hides(self, part: Part) -> bool {
        match part {
            Part::Side => self != Mode::Off,
            Part::Bar => self == Mode::All,
        }
    }
}

/// A part of the frame compact mode hides.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    Side,
    Bar,
}

impl Part {
    /// Whether `(x, y)` is close enough to this part's window edge.
    fn in_zone(self, x: f32, y: f32) -> bool {
        match self {
            Part::Side => x < HOT_ZONE,
            Part::Bar => y < HOT_ZONE,
        }
    }

    /// Whether `(x, y)` is over this part once revealed.
    fn in_extent(self, x: f32, y: f32) -> bool {
        match self {
            Part::Side => x < SIDE_EXTENT,
            Part::Bar => y < BAR_EXTENT,
        }
    }
}

/// One hidden part: revealed or not, and its pending timer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Edge {
    revealed: bool,
    /// Hidden: when the pointer entered the hot zone.
    entered: Option<Instant>,
    /// Revealed: when the pointer left the part.
    left: Option<Instant>,
    /// Revealed and kept (its field has the keyboard).
    held: bool,
}

impl Edge {
    fn deadline(&self) -> Option<Instant> {
        if self.revealed {
            self.left.map(|at| at + HIDE_DELAY)
        } else {
            self.entered.map(|at| at + REVEAL_DELAY)
        }
    }
}

/// The mode and what it currently shows.
#[derive(Clone, Debug, Default)]
pub struct Compact {
    mode: Mode,
    /// The mode the toggle turns back on.
    last: Option<Mode>,
    side: Edge,
    bar: Edge,
    /// Where the pointer is in the window, if it is in it.
    pointer: Option<(f32, f32)>,
}

impl Compact {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn mode(&self) -> Mode {
        self.mode
    }

    /// Whether `part` is shown over the page now.
    pub fn revealed(&self, part: Part) -> bool {
        self.edge(part).revealed
    }

    fn edge(&self, part: Part) -> &Edge {
        match part {
            Part::Side => &self.side,
            Part::Bar => &self.bar,
        }
    }

    fn edge_mut(&mut self, part: Part) -> &mut Edge {
        match part {
            Part::Side => &mut self.side,
            Part::Bar => &mut self.bar,
        }
    }

    /// Sets the mode; nothing is revealed after a change.
    pub fn set_mode(&mut self, mode: Mode) -> bool {
        if mode == self.mode {
            return false;
        }
        if self.mode != Mode::Off {
            self.last = Some(self.mode);
        }
        self.mode = mode;
        self.side = Edge::default();
        self.bar = Edge::default();
        true
    }

    /// The shortcut and the button: off, or back to the last mode (both
    /// parts the first time).
    pub fn toggle(&mut self) {
        let next = match self.mode {
            Mode::Off => self.last.unwrap_or(Mode::All),
            _ => Mode::Off,
        };
        self.set_mode(next);
    }

    /// The pointer moved to `(x, y)` at `now`. Parts show and hide in
    /// [`Compact::tick`], once their delay has passed.
    pub fn pointer_moved(&mut self, x: f32, y: f32, now: Instant) {
        self.pointer = Some((x, y));
        for part in [Part::Side, Part::Bar] {
            self.update(part, now);
        }
    }

    /// The pointer left the window.
    pub fn pointer_left(&mut self, now: Instant) {
        self.pointer = None;
        for part in [Part::Side, Part::Bar] {
            self.update(part, now);
        }
    }

    /// Keeps `part` revealed while `held` (its field has the keyboard).
    pub fn hold(&mut self, part: Part, held: bool, now: Instant) {
        let edge = self.edge_mut(part);
        if edge.held != held {
            edge.held = held;
            self.update(part, now);
        }
    }

    /// Shows `part` at once (a shortcut). Returns whether it was hidden.
    pub fn reveal(&mut self, part: Part, now: Instant) -> bool {
        if !self.mode.hides(part) || self.edge(part).revealed {
            return false;
        }
        let edge = self.edge_mut(part);
        edge.revealed = true;
        edge.entered = None;
        self.update(part, now);
        true
    }

    fn update(&mut self, part: Part, now: Instant) {
        if !self.mode.hides(part) {
            return;
        }
        let pointer = self.pointer;
        let edge = self.edge_mut(part);
        if edge.revealed {
            let over = pointer.is_some_and(|(x, y)| part.in_extent(x, y));
            if over || edge.held {
                edge.left = None;
            } else if edge.left.is_none() {
                edge.left = Some(now);
            }
        } else if pointer.is_some_and(|(x, y)| part.in_zone(x, y)) {
            edge.entered.get_or_insert(now);
        } else {
            edge.entered = None;
        }
    }

    /// The next time [`Compact::tick`] has something to do.
    pub fn deadline(&self) -> Option<Instant> {
        match (self.side.deadline(), self.bar.deadline()) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        }
    }

    /// The clock reached `now`: reveals a part the pointer rested at, hides
    /// one it left. Returns whether something changed.
    pub fn tick(&mut self, now: Instant) -> bool {
        let mut changed = false;
        for part in [Part::Side, Part::Bar] {
            let edge = self.edge_mut(part);
            if !edge.deadline().is_some_and(|due| now >= due) {
                continue;
            }
            edge.revealed = !edge.revealed;
            edge.entered = None;
            edge.left = None;
            changed = true;
            // Revealed under a pointer that has already left: it hides later.
            self.update(part, now);
        }
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    fn compact(mode: Mode) -> Compact {
        let mut compact = Compact::new();
        compact.set_mode(mode);
        compact
    }

    #[test]
    fn resting_at_the_left_edge_reveals_the_sidebar() {
        let t = Instant::now();
        let mut c = compact(Mode::Sidebar);
        c.pointer_moved(500.0, 300.0, t);
        assert_eq!(c.deadline(), None);
        c.pointer_moved(2.0, 300.0, t + ms(10));
        assert_eq!(c.deadline(), Some(t + ms(10) + REVEAL_DELAY));
        c.pointer_moved(0.0, 310.0, t + ms(50));
        assert!(!c.tick(t + ms(100)));
        assert!(c.tick(t + ms(130)));
        assert!(c.revealed(Part::Side));
        assert!(!c.revealed(Part::Bar), "sidebar mode keeps the bar");
        // Over the sidebar it stays; leaving it hides it 400 ms later.
        c.pointer_moved(200.0, 300.0, t + ms(200));
        assert_eq!(c.deadline(), None);
        c.pointer_moved(600.0, 300.0, t + ms(300));
        assert!(!c.tick(t + ms(600)));
        assert!(c.tick(t + ms(700)));
        assert!(!c.revealed(Part::Side));
    }

    #[test]
    fn a_pointer_crossing_the_edge_reveals_nothing() {
        let t = Instant::now();
        let mut c = compact(Mode::All);
        c.pointer_moved(3.0, 300.0, t);
        c.pointer_moved(30.0, 300.0, t + ms(100));
        assert_eq!(c.deadline(), None);
        assert!(!c.tick(t + ms(130)));
        // Out of the window through the edge.
        c.pointer_moved(4.0, 5.0, t + ms(200));
        c.pointer_left(t + ms(260));
        assert!(!c.tick(t + ms(400)));
        assert!(!c.revealed(Part::Side) && !c.revealed(Part::Bar));
    }

    #[test]
    fn coming_back_before_the_delay_keeps_the_part() {
        let t = Instant::now();
        let mut c = compact(Mode::All);
        c.pointer_moved(600.0, 2.0, t);
        assert!(c.tick(t + REVEAL_DELAY));
        assert!(c.revealed(Part::Bar));
        c.pointer_moved(600.0, 300.0, t + ms(200));
        c.pointer_moved(600.0, 20.0, t + ms(400));
        assert!(!c.tick(t + ms(800)));
        assert!(c.revealed(Part::Bar));
    }

    #[test]
    fn a_focused_field_keeps_the_bar() {
        let t = Instant::now();
        let mut c = compact(Mode::All);
        c.pointer_moved(600.0, 300.0, t);
        // Ctrl+L: shown at once, kept while the field has the keyboard.
        assert!(c.reveal(Part::Bar, t));
        c.hold(Part::Bar, true, t);
        assert!(!c.tick(t + ms(2000)));
        assert!(c.revealed(Part::Bar));
        c.hold(Part::Bar, false, t + ms(2000));
        assert!(c.tick(t + ms(2000) + HIDE_DELAY));
        assert!(!c.revealed(Part::Bar));
    }

    #[test]
    fn off_reveals_nothing_and_the_toggle_remembers() {
        let t = Instant::now();
        let mut c = Compact::new();
        c.pointer_moved(1.0, 1.0, t);
        assert_eq!(c.deadline(), None);
        assert!(!c.reveal(Part::Bar, t));
        c.toggle();
        assert_eq!(c.mode(), Mode::All);
        c.set_mode(Mode::Sidebar);
        assert!(!c.reveal(Part::Bar, t), "sidebar mode keeps the bar");
        c.toggle();
        assert_eq!(c.mode(), Mode::Off);
        c.toggle();
        assert_eq!(c.mode(), Mode::Sidebar);
    }

    #[test]
    fn modes_parse_from_their_names_only() {
        let mode = |json: &str| serde_json::from_str::<Mode>(json).ok();
        assert_eq!(mode(r#""off""#), Some(Mode::Off));
        assert_eq!(mode(r#""sidebar""#), Some(Mode::Sidebar));
        assert_eq!(mode(r#""all""#), Some(Mode::All));
        assert_eq!(mode(r#""All""#), None);
        assert_eq!(mode(r#""bar""#), None);
        assert_eq!(mode("1"), None);
    }
}
