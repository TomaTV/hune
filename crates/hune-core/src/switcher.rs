//! The Ctrl+Tab switcher: when its overlay shows, what its cards carry, and
//! the tabs' thumbnails.
//!
//! The walk itself is [`crate::tabs::Tabs::cycle`]; this module adds the
//! timing (a quick Ctrl+Tab switches without showing anything, a held one
//! shows the cards) and the in-memory thumbnails. Thumbnails never go to
//! disk: screenshots of pages are sensitive.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::tabs::TabId;

/// How long Ctrl+Tab must be held before the cards show. A press released
/// sooner switches to the previous tab with nothing drawn.
pub const HOLD: Duration = Duration::from_millis(150);
/// Most tabs with a thumbnail: the most recently used ones.
pub const MAX_THUMBNAILS: usize = 12;
/// Most bytes of one encoded thumbnail. A larger one is not kept: the
/// card shows its favicon and title instead.
pub const MAX_THUMBNAIL_BYTES: usize = 14 * 1024;
/// Width and height of a thumbnail in pixels: 1.5 times the card's
/// 160×100 CSS pixels, sharp at 150 % scale.
pub const THUMBNAIL_SIZE: (u32, u32) = (240, 150);
/// Most bytes of the script that opens the switcher.
pub const MAX_EVENT_BYTES: usize = 256 * 1024;

/// What a Ctrl+Tab press or a tick of the clock asks of the window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// Nothing to draw yet (the hold has not lasted [`HOLD`]).
    Wait,
    /// Show the cards.
    Open,
    /// The cards show: move their selection.
    Select,
}

/// The overlay's state while Ctrl is held.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Switcher {
    #[default]
    Closed,
    /// Ctrl+Tab was pressed at this time; the cards show at `+ HOLD`.
    Held(Instant),
    Shown,
}

impl Switcher {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn shown(&self) -> bool {
        *self == Switcher::Shown
    }

    /// When the cards are due, while a press waits for them.
    pub fn deadline(&self) -> Option<Instant> {
        match self {
            Switcher::Held(at) => Some(*at + HOLD),
            _ => None,
        }
    }

    /// Ctrl+Tab or Ctrl+Shift+Tab moved the selection. A second press
    /// before [`HOLD`] shows the cards at once: the user is walking.
    pub fn press(&mut self, now: Instant) -> Step {
        match *self {
            Switcher::Closed => {
                *self = Switcher::Held(now);
                Step::Wait
            }
            Switcher::Held(_) => {
                *self = Switcher::Shown;
                Step::Open
            }
            Switcher::Shown => Step::Select,
        }
    }

    /// The clock reached `now`: whether the cards show now.
    pub fn tick(&mut self, now: Instant) -> bool {
        if self.deadline().is_some_and(|due| now >= due) {
            *self = Switcher::Shown;
            return true;
        }
        false
    }

    /// The cycle ended (Ctrl released, Escape, a click, the window lost
    /// the focus). Returns whether the cards were showing, to close them.
    pub fn close(&mut self) -> bool {
        std::mem::take(self) == Switcher::Shown
    }
}

/// A card of the switcher. The chrome has each tab's title, address and
/// favicon from its `tab` events: the card adds the thumbnail only.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Card {
    pub tab: TabId,
    /// The thumbnail as a `data:image/jpeg` URL.
    pub thumbnail: Option<String>,
}

/// The encoded thumbnails of the most recently used tabs, in memory only.
#[derive(Clone, Debug, Default)]
pub struct Thumbnails {
    images: HashMap<TabId, Vec<u8>>,
}

impl Thumbnails {
    pub fn new() -> Self {
        Self::default()
    }

    /// Keeps `jpeg` as `tab`'s thumbnail, in place of the one before.
    /// Refused (and the old one dropped: it shows another page) if larger
    /// than [`MAX_THUMBNAIL_BYTES`]. `mru` is the tabs' most recent order:
    /// tabs past the first [`MAX_THUMBNAILS`] lose theirs.
    pub fn put(&mut self, tab: TabId, jpeg: Vec<u8>, mru: &[TabId]) -> bool {
        let fits = jpeg.len() <= MAX_THUMBNAIL_BYTES && !jpeg.is_empty();
        if fits {
            self.images.insert(tab, jpeg);
        } else {
            self.images.remove(&tab);
        }
        self.trim(mru);
        fits
    }

    /// Drops the thumbnails of the tabs that are not among the first
    /// [`MAX_THUMBNAILS`] of `mru` (closed tabs included).
    pub fn trim(&mut self, mru: &[TabId]) {
        let keep = &mru[..mru.len().min(MAX_THUMBNAILS)];
        self.images.retain(|tab, _| keep.contains(tab));
    }

    pub fn remove(&mut self, tab: TabId) {
        self.images.remove(&tab);
    }

    pub fn get(&self, tab: TabId) -> Option<&[u8]> {
        self.images.get(&tab).map(Vec::as_slice)
    }

    pub fn len(&self) -> usize {
        self.images.len()
    }

    pub fn is_empty(&self) -> bool {
        self.images.is_empty()
    }

    /// Bytes held by the images.
    pub fn bytes(&self) -> usize {
        self.images.values().map(Vec::len).sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ipc::{Event, dispatch_script};

    #[test]
    fn a_quick_press_shows_nothing() {
        let start = Instant::now();
        let mut switcher = Switcher::new();
        assert_eq!(switcher.press(start), Step::Wait);
        assert_eq!(switcher.deadline(), Some(start + HOLD));
        assert!(!switcher.tick(start + Duration::from_millis(149)));
        // Ctrl released at 149 ms: no cards were shown, none to close.
        assert!(!switcher.close());
        assert!(!switcher.tick(start + Duration::from_millis(400)));
        assert_eq!(switcher.deadline(), None);
    }

    #[test]
    fn a_held_press_shows_the_cards_once() {
        let start = Instant::now();
        let mut switcher = Switcher::new();
        switcher.press(start);
        assert!(switcher.tick(start + HOLD));
        assert!(switcher.shown());
        assert!(!switcher.tick(start + HOLD * 2), "already shown");
        assert_eq!(switcher.press(start + HOLD * 3), Step::Select);
        assert!(switcher.close());
        assert!(!switcher.shown());
    }

    #[test]
    fn a_second_press_shows_the_cards_at_once() {
        let start = Instant::now();
        let mut switcher = Switcher::new();
        switcher.press(start);
        assert_eq!(
            switcher.press(start + Duration::from_millis(60)),
            Step::Open
        );
        assert!(switcher.shown());
    }

    fn mru(n: u64) -> Vec<TabId> {
        (1..=n).map(TabId).collect()
    }

    #[test]
    fn thumbnails_are_kept_for_the_most_recent_tabs_only() {
        let mut thumbnails = Thumbnails::new();
        let order = mru(20);
        for tab in &order {
            assert!(thumbnails.put(*tab, vec![1; MAX_THUMBNAIL_BYTES], &order));
        }
        assert_eq!(thumbnails.len(), MAX_THUMBNAILS);
        assert!(thumbnails.get(TabId(12)).is_some());
        assert!(thumbnails.get(TabId(13)).is_none());
        assert!(thumbnails.bytes() <= MAX_THUMBNAILS * MAX_THUMBNAIL_BYTES);
        assert!(thumbnails.bytes() <= 200 * 1024, "the plan's budget");
        // Closing tabs frees theirs.
        let open: Vec<TabId> = order.iter().copied().filter(|t| t.0 > 6).collect();
        thumbnails.trim(&open);
        assert_eq!(thumbnails.len(), 6);
        thumbnails.remove(TabId(7));
        assert_eq!(thumbnails.len(), 5);
    }

    #[test]
    fn an_oversized_thumbnail_replaces_none() {
        let mut thumbnails = Thumbnails::new();
        let order = mru(3);
        thumbnails.put(TabId(1), vec![1; 100], &order);
        assert!(!thumbnails.put(TabId(1), vec![1; MAX_THUMBNAIL_BYTES + 1], &order));
        assert!(thumbnails.get(TabId(1)).is_none(), "the old page is gone");
        assert!(!thumbnails.put(TabId(2), Vec::new(), &order));
        assert!(thumbnails.is_empty());
    }

    #[test]
    fn the_switcher_event_stays_small_with_twenty_tabs() {
        // Twenty tabs, the most recent twelve with a full-size thumbnail.
        let base64 = MAX_THUMBNAIL_BYTES.div_ceil(3) * 4;
        let cards: Vec<Card> = (1..=20)
            .map(|n| Card {
                tab: TabId(n),
                thumbnail: (n <= MAX_THUMBNAILS as u64)
                    .then(|| format!("data:image/jpeg;base64,{}", "B".repeat(base64))),
            })
            .collect();
        let event = Event::Switcher {
            cards,
            selected: TabId(2),
        };
        let script = dispatch_script(&[event]);
        assert!(script.starts_with(r#"window.hune?.dispatch([{"type":"switcher","cards":[{"tab":1,"thumbnail":"data:image/jpeg"#));
        assert_eq!(script.matches("data:image/jpeg").count(), MAX_THUMBNAILS);
        assert_eq!(script.matches(r#""tab":"#).count(), 20);
        assert!(script.len() <= MAX_EVENT_BYTES, "{}", script.len());
    }
}
