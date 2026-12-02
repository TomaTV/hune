//! The tabs of a window: their order in the sidebar, the active one, the
//! most-recently-used order for Ctrl+Tab, and the closed tabs Ctrl+Shift+T
//! reopens. Ids come from the engine (it creates a webview for each tab,
//! sometimes on a page's request): this model only orders them.

use std::time::{Duration, Instant};

use serde::Serialize;

/// A tab, for the life of the window. Never reused.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(transparent)]
pub struct TabId(pub u64);

/// Most closed tabs kept for Ctrl+Shift+T.
pub const MAX_CLOSED: usize = 25;
/// Most tabs in a window. A guard against a page opening tabs in a loop.
pub const MAX_TABS: usize = 500;
/// Most tabs a Ctrl+Tab cycle walks, the most recent ones: as many as the
/// switcher shows. Ctrl+PageDown and the sidebar reach the others.
pub const MAX_CYCLE: usize = 20;

/// Where a new tab goes in the list.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place {
    /// At the end of the list (Ctrl+T, the new tab button).
    End,
    /// Right after `opener` and the tabs it already opened, so a run of
    /// links opened from one page keeps its order (`target=_blank`,
    /// `window.open`, a middle click).
    After(TabId),
    /// At this index (a reopened tab goes back where it was).
    At(usize),
}

/// A closed tab, enough to open it again.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ClosedTab {
    pub url: String,
    pub title: String,
    /// Its index in the list when it closed.
    pub index: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Tab {
    id: TabId,
    /// The tab that opened it, while that tab has not been switched away
    /// from: links opened from one page line up after it.
    opener: Option<TabId>,
    /// Reserved: pinned tabs arrive with storage (phase 2).
    pinned: bool,
}

/// The state of a Ctrl+Tab cycle while Ctrl is held: the MRU order when
/// it started, and how far along it the selection is.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Cycle {
    order: Vec<TabId>,
    at: usize,
}

#[derive(Clone, Debug, Default)]
pub struct Tabs {
    list: Vec<Tab>,
    active: Option<TabId>,
    /// Most recently used first; the active tab is first.
    mru: Vec<TabId>,
    closed: Vec<ClosedTab>,
    cycle: Option<Cycle>,
}

impl Tabs {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn len(&self) -> usize {
        self.list.len()
    }

    pub fn is_empty(&self) -> bool {
        self.list.is_empty()
    }

    pub fn active(&self) -> Option<TabId> {
        self.active
    }

    /// The tabs in sidebar order.
    pub fn order(&self) -> Vec<TabId> {
        self.list.iter().map(|tab| tab.id).collect()
    }

    /// Most recently used first.
    pub fn mru(&self) -> &[TabId] {
        &self.mru
    }

    pub fn contains(&self, id: TabId) -> bool {
        self.index(id).is_some()
    }

    pub fn index(&self, id: TabId) -> Option<usize> {
        self.list.iter().position(|tab| tab.id == id)
    }

    pub fn pinned(&self, id: TabId) -> bool {
        self.list.iter().any(|tab| tab.id == id && tab.pinned)
    }

    /// Whether another tab fits ([`MAX_TABS`]).
    pub fn has_room(&self) -> bool {
        self.list.len() < MAX_TABS
    }

    /// Adds `id` at `place`, in the background. Returns its index, or `None`
    /// if `id` is already there or the window is full.
    pub fn insert(&mut self, id: TabId, place: Place) -> Option<usize> {
        if self.contains(id) || !self.has_room() {
            return None;
        }
        let (index, opener) = match place {
            Place::End => (self.list.len(), None),
            Place::At(index) => (index.min(self.list.len()), None),
            Place::After(opener) => match self.index(opener) {
                Some(at) => {
                    let mut index = at + 1;
                    while self
                        .list
                        .get(index)
                        .is_some_and(|tab| tab.opener == Some(opener))
                    {
                        index += 1;
                    }
                    (index, Some(opener))
                }
                None => (self.list.len(), None),
            },
        };
        self.list.insert(
            index,
            Tab {
                id,
                opener,
                pinned: false,
            },
        );
        // A background tab is the least recently used until it is shown.
        self.mru.push(id);
        if self.active.is_none() {
            self.activate(id);
        }
        Some(index)
    }

    /// Makes `id` the active tab. Returns false if there is no such tab.
    pub fn activate(&mut self, id: TabId) -> bool {
        if !self.contains(id) {
            return false;
        }
        self.cancel_cycle();
        self.set_active(id);
        true
    }

    fn set_active(&mut self, id: TabId) {
        if let Some(previous) = self.active
            && previous != id
        {
            // Leaving a tab ends the run of tabs opened from it (unless the
            // user goes to one of them), and its own tie to its opener.
            for tab in &mut self.list {
                if (tab.opener == Some(previous) && tab.id != id) || tab.id == previous {
                    tab.opener = None;
                }
            }
        }
        self.active = Some(id);
        self.mru.retain(|tab| *tab != id);
        self.mru.insert(0, id);
    }

    /// Closes `id`, keeping `url` and `title` for Ctrl+Shift+T (nothing is
    /// kept for a tab that never left its empty state: `url` empty).
    /// Returns the new active tab, if `id` was active and another tab
    /// remains.
    ///
    /// The tab that takes the focus: the one that opened it if it is still
    /// open and the closed tab was opened from it without a switch since
    /// (back where the user came from), else the next one below, else the
    /// one above.
    pub fn close(&mut self, id: TabId, url: &str, title: &str) -> Option<TabId> {
        let index = self.index(id)?;
        self.cancel_cycle();
        let tab = self.list.remove(index);
        self.mru.retain(|tab| *tab != id);
        if !url.is_empty() {
            self.closed.push(ClosedTab {
                url: url.to_owned(),
                title: title.to_owned(),
                index,
            });
            if self.closed.len() > MAX_CLOSED {
                self.closed.remove(0);
            }
        }
        for other in &mut self.list {
            if other.opener == Some(id) {
                other.opener = None;
            }
        }
        if self.active != Some(id) {
            return None;
        }
        self.active = None;
        let next = tab
            .opener
            .filter(|opener| self.contains(*opener))
            .or_else(|| self.list.get(index).map(|tab| tab.id))
            .or_else(|| index.checked_sub(1).map(|i| self.list[i].id))?;
        self.set_active(next);
        Some(next)
    }

    /// The last closed tab, taken off the stack (Ctrl+Shift+T).
    pub fn reopen(&mut self) -> Option<ClosedTab> {
        self.closed.pop()
    }

    pub fn closed(&self) -> &[ClosedTab] {
        &self.closed
    }

    /// Moves `id` to `index` (drag to reorder). Returns false if there is
    /// no such tab.
    pub fn move_to(&mut self, id: TabId, index: usize) -> bool {
        let Some(from) = self.index(id) else {
            return false;
        };
        let mut tab = self.list.remove(from);
        tab.opener = None;
        self.list.insert(index.min(self.list.len()), tab);
        true
    }

    /// The tab Alt+`n` selects: the `n`th (1 to 8), or the last one for 9.
    pub fn nth(&self, n: u8) -> Option<TabId> {
        match n {
            1..=8 => self.list.get(usize::from(n) - 1).map(|tab| tab.id),
            9 => self.list.last().map(|tab| tab.id),
            _ => None,
        }
    }

    /// Moves the Ctrl+Tab selection to the next tab in most-recently-used
    /// order, or the previous one (Ctrl+Shift+Tab), and returns it. The
    /// active tab does not change: while Ctrl stays down, each press goes
    /// one step further along the order the cycle started with (at most
    /// [`MAX_CYCLE`] tabs); [`Tabs::end_cycle`] (Ctrl released) shows the
    /// selection, [`Tabs::cancel_cycle`] (Escape) forgets it.
    pub fn cycle(&mut self, backward: bool) -> Option<TabId> {
        if self.mru.len() < 2 {
            return None;
        }
        let mut cycle = self.cycle.take().unwrap_or_else(|| Cycle {
            order: self.mru.iter().copied().take(MAX_CYCLE).collect(),
            at: 0,
        });
        let selected = cycle.order.get(cycle.at).copied();
        cycle
            .order
            .retain(|id| self.list.iter().any(|tab| tab.id == *id));
        let len = cycle.order.len();
        if len < 2 {
            return None;
        }
        // A closed tab leaves the order: the selection stays on its tab.
        let at = selected
            .and_then(|id| cycle.order.iter().position(|tab| *tab == id))
            .unwrap_or(0);
        cycle.at = if backward {
            (at + len - 1) % len
        } else {
            (at + 1) % len
        };
        let id = cycle.order[cycle.at];
        self.cycle = Some(cycle);
        Some(id)
    }

    /// Whether a Ctrl+Tab cycle is going on.
    pub fn cycling(&self) -> bool {
        self.cycle.is_some()
    }

    /// The tab a Ctrl+Tab cycle selects, if one is going on.
    pub fn selected(&self) -> Option<TabId> {
        let cycle = self.cycle.as_ref()?;
        cycle.order.get(cycle.at).copied()
    }

    /// The order a Ctrl+Tab cycle walks (the switcher's cards), if one is
    /// going on.
    pub fn cycle_order(&self) -> Option<&[TabId]> {
        self.cycle.as_ref().map(|cycle| cycle.order.as_slice())
    }

    /// Ctrl was released: the selected tab becomes the active and most
    /// recent one, and the next Ctrl+Tab starts from the new order. Returns
    /// it, if a cycle was going on.
    pub fn end_cycle(&mut self) -> Option<TabId> {
        let id = self.selected()?;
        self.cycle = None;
        if !self.contains(id) {
            return None;
        }
        self.set_active(id);
        Some(id)
    }

    /// Escape: the cycle ends where it started, the order untouched.
    pub fn cancel_cycle(&mut self) {
        self.cycle = None;
    }

    /// The next tab in sidebar order (Ctrl+PageDown), or the previous one,
    /// wrapping around.
    pub fn step(&self, backward: bool) -> Option<TabId> {
        let len = self.list.len();
        let index = self.index(self.active?)?;
        let next = if backward {
            (index + len - 1) % len
        } else {
            (index + 1) % len
        };
        Some(self.list[next].id)
    }
}

/// How long after the user's last click or key in a page that page may
/// open a tab (`window.open`, `target=_blank`): Chrome's transient
/// activation lasts as long. Servo 0.8.0 has no popup blocker and does not
/// tell the embedder whether the page had a user gesture.
pub const USER_ACTIVATION: Duration = Duration::from_secs(5);

/// Whether a page whose last user input was at `last_input` may open a tab
/// at `now`. A page the user never touched opens none.
pub fn may_open_tab(last_input: Option<Instant>, now: Instant) -> bool {
    last_input.is_some_and(|at| now.saturating_duration_since(at) <= USER_ACTIVATION)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_open_tabs_only_just_after_a_user_input() {
        let now = Instant::now();
        assert!(!may_open_tab(None, now));
        assert!(may_open_tab(Some(now), now));
        assert!(may_open_tab(Some(now), now + Duration::from_secs(5)));
        assert!(!may_open_tab(Some(now), now + Duration::from_millis(5001)));
        // An input "after" now (clocks read in another order) is recent.
        assert!(may_open_tab(Some(now + Duration::from_secs(1)), now));
    }

    fn ids(ids: &[u64]) -> Vec<TabId> {
        ids.iter().copied().map(TabId).collect()
    }

    fn with(n: u64) -> Tabs {
        let mut tabs = Tabs::new();
        for id in 1..=n {
            tabs.insert(TabId(id), Place::End);
        }
        tabs
    }

    #[test]
    fn the_first_tab_becomes_active_and_others_open_in_the_background() {
        let mut tabs = with(3);
        assert_eq!(tabs.active(), Some(TabId(1)));
        assert_eq!(tabs.order(), ids(&[1, 2, 3]));
        assert_eq!(tabs.mru(), ids(&[1, 2, 3]));
        assert_eq!(tabs.insert(TabId(2), Place::End), None, "no duplicates");
    }

    #[test]
    fn tabs_opened_from_a_page_line_up_after_it() {
        let mut tabs = with(3);
        tabs.insert(TabId(10), Place::After(TabId(1)));
        tabs.insert(TabId(11), Place::After(TabId(1)));
        assert_eq!(tabs.order(), ids(&[1, 10, 11, 2, 3]));
        // Switching away ends the run: the next one goes right after again.
        tabs.activate(TabId(2));
        tabs.activate(TabId(1));
        tabs.insert(TabId(12), Place::After(TabId(1)));
        assert_eq!(tabs.order(), ids(&[1, 12, 10, 11, 2, 3]));
        // An unknown opener puts the tab at the end.
        tabs.insert(TabId(13), Place::After(TabId(99)));
        assert_eq!(tabs.order().last(), Some(&TabId(13)));
    }

    #[test]
    fn closing_the_active_tab_focuses_its_opener_else_below_else_above() {
        let mut tabs = with(3);
        tabs.insert(TabId(10), Place::After(TabId(1)));
        tabs.activate(TabId(10));
        // 10 came from 1 and the user went straight to it: back to 1.
        assert_eq!(tabs.close(TabId(10), "https://a/", "A"), Some(TabId(1)));

        let mut tabs = with(3);
        tabs.activate(TabId(2));
        assert_eq!(tabs.close(TabId(2), "https://b/", "B"), Some(TabId(3)));
        assert_eq!(tabs.close(TabId(3), "https://c/", "C"), Some(TabId(1)));
        assert_eq!(tabs.close(TabId(1), "https://a/", "A"), None);
        assert!(tabs.is_empty());
        assert_eq!(tabs.active(), None);
    }

    #[test]
    fn closing_a_background_tab_keeps_the_active_one() {
        let mut tabs = with(3);
        assert_eq!(tabs.close(TabId(3), "https://c/", "C"), None);
        assert_eq!(tabs.active(), Some(TabId(1)));
        assert_eq!(tabs.mru(), ids(&[1, 2]));
    }

    #[test]
    fn closed_tabs_reopen_last_first_where_they_were() {
        let mut tabs = with(4);
        tabs.close(TabId(2), "https://b/", "B");
        tabs.close(TabId(4), "https://d/", "D");
        tabs.close(TabId(3), "", "New tab");
        let last = tabs.reopen().unwrap();
        assert_eq!((last.url.as_str(), last.index), ("https://d/", 2));
        let first = tabs.reopen().unwrap();
        assert_eq!((first.title.as_str(), first.index), ("B", 1));
        assert_eq!(tabs.reopen(), None, "empty tabs are not kept");
        tabs.insert(TabId(5), Place::At(first.index));
        assert_eq!(tabs.order(), ids(&[1, 5]));
    }

    #[test]
    fn the_closed_stack_is_bounded() {
        let mut tabs = Tabs::new();
        for id in 0..(MAX_CLOSED as u64 + 5) {
            tabs.insert(TabId(id), Place::End);
            tabs.close(TabId(id), &format!("https://{id}.test/"), "");
        }
        assert_eq!(tabs.closed().len(), MAX_CLOSED);
        assert_eq!(tabs.reopen().unwrap().url, "https://29.test/");
    }

    #[test]
    fn ctrl_tab_walks_the_most_recent_order_while_ctrl_is_held() {
        let mut tabs = with(4);
        tabs.activate(TabId(3));
        tabs.activate(TabId(2));
        // MRU: 2, 3, 1, 4.
        assert_eq!(tabs.cycle(false), Some(TabId(3)));
        assert_eq!(tabs.cycle(false), Some(TabId(1)), "Ctrl still held");
        assert_eq!(tabs.cycle(true), Some(TabId(3)));
        assert_eq!(tabs.active(), Some(TabId(2)), "shown on release only");
        assert_eq!(tabs.end_cycle(), Some(TabId(3)));
        // Released on 3: MRU is now 3, 2, 1, 4 and Ctrl+Tab goes back to 2.
        assert_eq!(tabs.mru(), ids(&[3, 2, 1, 4]));
        assert_eq!(tabs.active(), Some(TabId(3)));
        assert_eq!(tabs.cycle(false), Some(TabId(2)));
        tabs.end_cycle();
        assert_eq!(tabs.cycle(true), Some(TabId(4)), "backward wraps");
        assert_eq!(tabs.end_cycle(), Some(TabId(4)));
        assert_eq!(tabs.end_cycle(), None, "no cycle");
    }

    #[test]
    fn switcher_walk() {
        let mut tabs = with(5);
        for id in [5, 4, 3, 2, 1] {
            tabs.activate(TabId(id));
        }
        // MRU: 1, 2, 3, 4, 5. Three presses: the third most recent after
        // the current one.
        tabs.cycle(false);
        tabs.cycle(false);
        assert_eq!(tabs.cycle(false), Some(TabId(4)));
        assert_eq!(tabs.cycle_order(), Some(&ids(&[1, 2, 3, 4, 5])[..]));
        assert_eq!(tabs.end_cycle(), Some(TabId(4)));
        assert_eq!(tabs.active(), Some(TabId(4)));
        assert_eq!(tabs.mru(), ids(&[4, 1, 2, 3, 5]));
    }

    #[test]
    fn escape_keeps_the_tab_and_the_order() {
        let mut tabs = with(5);
        tabs.activate(TabId(3));
        let before = tabs.mru().to_vec();
        tabs.cycle(false);
        tabs.cycle(false);
        tabs.cancel_cycle();
        assert!(!tabs.cycling());
        assert_eq!(tabs.active(), Some(TabId(3)));
        assert_eq!(tabs.mru(), before);
        assert_eq!(tabs.end_cycle(), None);
    }

    #[test]
    fn a_click_or_a_close_during_a_cycle_ends_it() {
        let mut tabs = with(4);
        tabs.cycle(false);
        tabs.activate(TabId(4));
        assert!(!tabs.cycling());
        assert_eq!(tabs.mru()[0], TabId(4));
        tabs.cycle(false);
        tabs.close(TabId(2), "https://b/", "B");
        assert!(!tabs.cycling());
    }

    #[test]
    fn a_cycle_walks_the_most_recent_tabs_only() {
        let mut tabs = with(30);
        tabs.cycle(false);
        assert_eq!(tabs.cycle_order().map(<[TabId]>::len), Some(MAX_CYCLE));
        for _ in 0..MAX_CYCLE {
            tabs.cycle(false);
        }
        assert_eq!(tabs.selected(), Some(TabId(2)), "wrapped within 20");
    }

    #[test]
    fn ctrl_tab_needs_two_tabs() {
        let mut tabs = with(1);
        assert_eq!(tabs.cycle(false), None);
        assert_eq!(Tabs::new().cycle(false), None);
    }

    #[test]
    fn alt_digits_pick_a_tab_and_nine_the_last() {
        let tabs = with(10);
        assert_eq!(tabs.nth(1), Some(TabId(1)));
        assert_eq!(tabs.nth(8), Some(TabId(8)));
        assert_eq!(tabs.nth(9), Some(TabId(10)));
        assert_eq!(tabs.nth(0), None);
        let tabs = with(2);
        assert_eq!(tabs.nth(3), None);
        assert_eq!(tabs.nth(9), Some(TabId(2)));
        assert_eq!(Tabs::new().nth(9), None);
    }

    #[test]
    fn tabs_move_and_step_in_list_order() {
        let mut tabs = with(4);
        assert!(tabs.move_to(TabId(1), 2));
        assert_eq!(tabs.order(), ids(&[2, 3, 1, 4]));
        assert!(tabs.move_to(TabId(4), 0));
        assert_eq!(tabs.order(), ids(&[4, 2, 3, 1]));
        assert!(tabs.move_to(TabId(4), 99));
        assert_eq!(tabs.order(), ids(&[2, 3, 1, 4]));
        assert!(!tabs.move_to(TabId(9), 0));
        assert_eq!(tabs.step(false), Some(TabId(4)));
        assert_eq!(tabs.step(true), Some(TabId(3)));
        tabs.activate(TabId(4));
        assert_eq!(tabs.step(false), Some(TabId(2)), "wraps");
    }

    #[test]
    fn the_window_has_a_tab_limit() {
        let mut tabs = Tabs::new();
        for id in 0..MAX_TABS as u64 {
            assert!(tabs.insert(TabId(id), Place::End).is_some());
        }
        assert!(!tabs.has_room());
        assert_eq!(tabs.insert(TabId(u64::MAX), Place::End), None);
        assert!(!tabs.pinned(TabId(0)));
    }
}
