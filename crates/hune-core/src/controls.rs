//! Embedder controls: the dialogs, context menus and `<select>` pickers a
//! page asks for, drawn by the chrome.
//!
//! Each control belongs to a tab. A tab's controls wait in a queue; the
//! chrome shows the front of the active tab's queue only, so a hidden tab's
//! dialog waits until the tab is shown, and the other tabs stay usable.
//! Closing a tab or navigating it away dismisses its controls.
//!
//! **Dialog spam.** From the third dialog in a row of one tab (each opened
//! within [`SPAM_WINDOW`] of the previous one's answer), the dialog offers
//! "Stop dialogs from this page". Once checked, the tab's dialogs are
//! dismissed without being shown (`alert` returns, `confirm` is false,
//! `prompt` is null) until the user navigates the tab. A tab holds at most
//! [`MAX_QUEUED`] controls; more are dismissed.
//!
//! Content is bounded before it reaches the chrome: messages, labels and
//! option counts ([`MAX_MESSAGE`], [`MAX_LABEL`], [`MAX_OPTIONS`]).

use std::collections::{HashMap, VecDeque};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::tabs::TabId;

/// Hune's id for one control, unique in the window.
pub type ControlId = u64;

/// Most characters of a dialog's message shown; the rest is cut.
pub const MAX_MESSAGE: usize = 2000;
/// Most characters of a menu or option label, and of a prompt's default.
pub const MAX_LABEL: usize = 200;
/// Most characters of a prompt's answer (fits the 16 KiB of an IPC command
/// once percent-encoded).
pub const MAX_PROMPT_VALUE: usize = 1000;
/// Most options of a `<select>` sent to the chrome; the others are not
/// listed.
pub const MAX_OPTIONS: usize = 1000;
/// Most items of a context menu.
pub const MAX_MENU_ITEMS: usize = 32;
/// Most controls waiting in one tab.
pub const MAX_QUEUED: usize = 8;
/// Dialogs closer than this to the previous answer count as "in a row".
pub const SPAM_WINDOW: Duration = Duration::from_secs(10);
/// The dialog from which the page can be stopped.
pub const SPAM_THRESHOLD: u32 = 3;
/// How recent a click or key in the page must be for it to open the file
/// dialog.
pub const FILE_PICKER_GESTURE: Duration = Duration::from_secs(2);

/// Whether a page may open the system file dialog: only within
/// [`FILE_PICKER_GESTURE`] of a click or a key Hune sent to it (Servo
/// 0.8.0 opens the picker for a script's `input.click()` without any user
/// activation). The caller consumes the input: one input, one dialog.
pub fn may_pick_files(last_input: Option<Instant>, now: Instant) -> bool {
    last_input.is_some_and(|at| now.saturating_duration_since(at) <= FILE_PICKER_GESTURE)
}

/// What the chrome draws.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Control {
    Alert {
        message: String,
        /// Offer "Stop dialogs from this page".
        offer_block: bool,
    },
    Confirm {
        message: String,
        offer_block: bool,
    },
    Prompt {
        message: String,
        value: String,
        offer_block: bool,
    },
    /// At `point`, device pixels in the content view.
    ContextMenu {
        point: [f32; 2],
        items: Vec<MenuItem>,
    },
    /// Under `rect` (`[x, y, width, height]`, device pixels in the content
    /// view).
    Select {
        rect: [i32; 4],
        multiple: bool,
        options: Vec<SelectOption>,
        selected: Vec<usize>,
        /// Chosen options past [`MAX_OPTIONS`]: not shown, kept chosen by
        /// a multiple select's answer.
        #[serde(skip)]
        unlisted: Vec<usize>,
    },
}

impl Control {
    pub fn alert(message: &str) -> Self {
        Control::Alert {
            message: cut(message, MAX_MESSAGE),
            offer_block: false,
        }
    }

    pub fn confirm(message: &str) -> Self {
        Control::Confirm {
            message: cut(message, MAX_MESSAGE),
            offer_block: false,
        }
    }

    pub fn prompt(message: &str, value: &str) -> Self {
        Control::Prompt {
            message: cut(message, MAX_MESSAGE),
            value: cut(value, MAX_LABEL),
            offer_block: false,
        }
    }

    pub fn context_menu(point: [f32; 2], items: impl IntoIterator<Item = MenuItem>) -> Self {
        Control::ContextMenu {
            point,
            items: items.into_iter().take(MAX_MENU_ITEMS).collect(),
        }
    }

    /// `options` in document order; `selected` holds their ids.
    pub fn select(
        rect: [i32; 4],
        multiple: bool,
        options: impl IntoIterator<Item = SelectOption>,
        selected: &[usize],
    ) -> Self {
        let options: Vec<_> = options.into_iter().take(MAX_OPTIONS).collect();
        let (selected, unlisted) = selected
            .iter()
            .copied()
            .partition(|id| options.iter().any(|option| option.id == *id));
        Control::Select {
            rect,
            multiple,
            options,
            selected,
            unlisted,
        }
    }

    fn is_dialog(&self) -> bool {
        matches!(
            self,
            Control::Alert { .. } | Control::Confirm { .. } | Control::Prompt { .. }
        )
    }

    fn set_offer_block(&mut self, on: bool) {
        if let Control::Alert { offer_block, .. }
        | Control::Confirm { offer_block, .. }
        | Control::Prompt { offer_block, .. } = self
        {
            *offer_block = on;
        }
    }
}

/// A context menu row: an action Servo offers, or a separator.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct MenuItem {
    pub label: String,
    pub enabled: bool,
    pub separator: bool,
}

impl MenuItem {
    pub fn item(label: &str, enabled: bool) -> Self {
        MenuItem {
            label: cut(label, MAX_LABEL),
            enabled,
            separator: false,
        }
    }

    pub fn separator() -> Self {
        MenuItem {
            label: String::new(),
            enabled: false,
            separator: true,
        }
    }
}

/// An `<option>`, with the label of its `<optgroup>` if any.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SelectOption {
    pub id: usize,
    pub label: String,
    pub disabled: bool,
    pub group: Option<String>,
}

impl SelectOption {
    pub fn new(id: usize, label: &str, disabled: bool, group: Option<&str>) -> Self {
        SelectOption {
            id,
            label: cut(label, MAX_LABEL),
            disabled,
            group: group.map(|group| cut(group, MAX_LABEL)),
        }
    }
}

/// The chrome's answer to a control.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub enum Answer {
    /// Escape, a click outside, Cancel.
    Dismiss,
    /// OK on a dialog, with the prompt's text; `block` is the "Stop dialogs
    /// from this page" box.
    Accept {
        #[serde(default)]
        value: Option<String>,
        #[serde(default)]
        block: bool,
    },
    /// The index of a context menu row.
    Item(usize),
    /// The ids of the chosen `<select>` options.
    Select(Vec<usize>),
}

/// What the engine does with a control once answered.
#[derive(Clone, Debug, PartialEq)]
pub enum Resolution {
    Dismiss,
    /// OK on an alert or confirm, or a prompt's text.
    Accept(Option<String>),
    Item(usize),
    Select(Vec<usize>),
}

/// Why an answer was refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refused {
    /// Not the control the tab shows (already gone, or another tab's).
    NotShown,
    /// An answer of the wrong kind, or out of range.
    Invalid,
}

#[derive(Default)]
struct TabControls {
    queue: VecDeque<(ControlId, Control)>,
    in_row: u32,
    last_answer: Option<Instant>,
    blocked: bool,
}

/// The controls of every tab.
#[derive(Default)]
pub struct Controls {
    tabs: HashMap<TabId, TabControls>,
}

impl Controls {
    pub fn new() -> Self {
        Self::default()
    }

    /// A page asks for `control`. Returns the controls to dismiss now: this
    /// one if refused (blocked dialogs, a full queue), or a menu or picker
    /// it replaces.
    pub fn push(
        &mut self,
        tab: TabId,
        id: ControlId,
        mut control: Control,
        now: Instant,
    ) -> Vec<ControlId> {
        let state = self.tabs.entry(tab).or_default();
        let mut dismissed = Vec::new();
        if control.is_dialog() {
            if state.blocked {
                return vec![id];
            }
            let in_row = state
                .last_answer
                .is_some_and(|at| now.saturating_duration_since(at) <= SPAM_WINDOW);
            state.in_row = if in_row { state.in_row + 1 } else { 1 };
            control.set_offer_block(state.in_row >= SPAM_THRESHOLD);
        } else {
            // One menu or picker at a time.
            state.queue.retain(|(queued, control)| {
                let keep = control.is_dialog();
                if !keep {
                    dismissed.push(*queued);
                }
                keep
            });
        }
        if state.queue.len() >= MAX_QUEUED {
            dismissed.push(id);
            return dismissed;
        }
        state.queue.push_back((id, control));
        dismissed
    }

    /// The control `tab` shows: the front of its queue.
    pub fn front(&self, tab: TabId) -> Option<(ControlId, &Control)> {
        let (id, control) = self.tabs.get(&tab)?.queue.front()?;
        Some((*id, control))
    }

    /// The chrome answered control `id` of `tab`.
    pub fn answer(
        &mut self,
        tab: TabId,
        id: ControlId,
        answer: Answer,
        now: Instant,
    ) -> Result<Resolution, Refused> {
        let state = self.tabs.get_mut(&tab).ok_or(Refused::NotShown)?;
        let Some((front, control)) = state.queue.front() else {
            return Err(Refused::NotShown);
        };
        if *front != id {
            return Err(Refused::NotShown);
        }
        let (resolution, block) = resolve(control, answer)?;
        if control.is_dialog() {
            state.last_answer = Some(now);
            state.blocked |= block;
        }
        state.queue.pop_front();
        Ok(resolution)
    }

    /// Servo withdrew control `id` (`hide_embedder_control`).
    pub fn remove(&mut self, tab: TabId, id: ControlId) {
        if let Some(state) = self.tabs.get_mut(&tab) {
            state.queue.retain(|(queued, _)| *queued != id);
        }
    }

    /// The tab closed: its controls, to dismiss.
    pub fn close_tab(&mut self, tab: TabId) -> Vec<ControlId> {
        self.tabs
            .remove(&tab)
            .map(|state| state.queue.into_iter().map(|(id, _)| id).collect())
            .unwrap_or_default()
    }

    /// The user navigated the tab: its controls, to dismiss. The page may
    /// show dialogs again.
    pub fn navigated(&mut self, tab: TabId) -> Vec<ControlId> {
        self.close_tab(tab)
    }

    /// Whether the tab's dialogs are stopped.
    pub fn blocked(&self, tab: TabId) -> bool {
        self.tabs.get(&tab).is_some_and(|state| state.blocked)
    }
}

fn resolve(control: &Control, answer: Answer) -> Result<(Resolution, bool), Refused> {
    Ok(match (control, answer) {
        (_, Answer::Dismiss) => (Resolution::Dismiss, false),
        (
            Control::Alert { .. } | Control::Confirm { .. },
            Answer::Accept { value: None, block },
        ) => (Resolution::Accept(None), block),
        (Control::Prompt { .. }, Answer::Accept { value, block }) => {
            let value = value.unwrap_or_default();
            if value.chars().count() > MAX_PROMPT_VALUE {
                return Err(Refused::Invalid);
            }
            (Resolution::Accept(Some(value)), block)
        }
        (Control::ContextMenu { items, .. }, Answer::Item(index)) => {
            let usable = items
                .get(index)
                .is_some_and(|item| item.enabled && !item.separator);
            if !usable {
                return Err(Refused::Invalid);
            }
            (Resolution::Item(index), false)
        }
        (
            Control::Select {
                multiple,
                options,
                selected,
                unlisted,
                ..
            },
            Answer::Select(ids),
        ) => {
            // A disabled option may stay chosen if the page chose it.
            let valid = (*multiple || ids.len() <= 1)
                && ids.len() <= options.len()
                && ids.iter().all(|id| {
                    options.iter().any(|option| {
                        option.id == *id && (!option.disabled || selected.contains(id))
                    })
                });
            if !valid {
                return Err(Refused::Invalid);
            }
            let mut ids = ids;
            // Options past the listed ones keep their state.
            if *multiple {
                ids.extend(unlisted);
            }
            ids.sort_unstable();
            ids.dedup();
            (Resolution::Select(ids), false)
        }
        _ => return Err(Refused::Invalid),
    })
}

/// `text` cut to `max` characters, with an ellipsis when cut.
fn cut(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: TabId = TabId(1);
    const B: TabId = TabId(2);

    fn accept() -> Answer {
        Answer::Accept {
            value: None,
            block: false,
        }
    }

    #[test]
    fn dialogs_queue_per_tab_and_wait_for_their_tab() {
        let mut controls = Controls::new();
        let now = Instant::now();
        assert!(controls.push(A, 1, Control::alert("one"), now).is_empty());
        assert!(controls.push(A, 2, Control::confirm("two"), now).is_empty());
        assert!(controls.push(B, 3, Control::alert("b"), now).is_empty());
        assert_eq!(controls.front(A).map(|(id, _)| id), Some(1));
        assert_eq!(controls.front(B).map(|(id, _)| id), Some(3));
        // Only the front answers, and only in its own tab.
        assert_eq!(controls.answer(A, 2, accept(), now), Err(Refused::NotShown));
        assert_eq!(controls.answer(B, 1, accept(), now), Err(Refused::NotShown));
        assert_eq!(
            controls.answer(A, 1, accept(), now),
            Ok(Resolution::Accept(None))
        );
        assert_eq!(controls.front(A).map(|(id, _)| id), Some(2));
        assert_eq!(
            controls.answer(A, 2, Answer::Dismiss, now),
            Ok(Resolution::Dismiss)
        );
        assert_eq!(controls.front(A), None);
        assert_eq!(controls.front(B).map(|(id, _)| id), Some(3));
    }

    #[test]
    fn closing_or_navigating_a_tab_dismisses_its_controls() {
        let mut controls = Controls::new();
        let now = Instant::now();
        controls.push(A, 1, Control::alert("one"), now);
        controls.push(A, 2, Control::prompt("two", "x"), now);
        controls.push(B, 3, Control::alert("b"), now);
        assert_eq!(controls.close_tab(A), vec![1, 2]);
        assert_eq!(controls.front(A), None);
        assert_eq!(controls.navigated(B), vec![3]);
        assert!(controls.close_tab(B).is_empty());
        controls.push(A, 4, Control::alert("one"), now);
        controls.remove(A, 4);
        assert_eq!(controls.front(A), None);
    }

    #[test]
    fn the_third_dialog_in_a_row_can_stop_the_page() {
        let mut controls = Controls::new();
        let mut now = Instant::now();
        for id in 1..=3 {
            controls.push(A, id, Control::alert("spam"), now);
            let offer = matches!(
                controls.front(A),
                Some((_, Control::Alert { offer_block, .. })) if *offer_block
            );
            assert_eq!(offer, id >= 3, "dialog {id}");
            let block = id == 3;
            controls
                .answer(A, id, Answer::Accept { value: None, block }, now)
                .unwrap();
            now += Duration::from_secs(1);
        }
        assert!(controls.blocked(A));
        assert_eq!(controls.push(A, 4, Control::confirm("more"), now), vec![4]);
        assert_eq!(controls.front(A), None);
        // Other tabs are not stopped; navigating starts over.
        assert!(controls.push(B, 5, Control::alert("b"), now).is_empty());
        controls.navigated(A);
        assert!(controls.push(A, 6, Control::alert("again"), now).is_empty());
    }

    #[test]
    fn dialogs_far_apart_are_not_in_a_row() {
        let mut controls = Controls::new();
        let mut now = Instant::now();
        for id in 1..=5 {
            controls.push(A, id, Control::alert("slow"), now);
            assert!(matches!(
                controls.front(A),
                Some((
                    _,
                    Control::Alert {
                        offer_block: false,
                        ..
                    }
                ))
            ));
            controls.answer(A, id, accept(), now).unwrap();
            now += SPAM_WINDOW + Duration::from_secs(1);
        }
    }

    #[test]
    fn a_tab_queues_a_bounded_number_of_controls() {
        let mut controls = Controls::new();
        let now = Instant::now();
        for id in 0..MAX_QUEUED as u64 {
            assert!(controls.push(A, id, Control::alert("q"), now).is_empty());
        }
        assert_eq!(controls.push(A, 99, Control::alert("q"), now), vec![99]);
    }

    #[test]
    fn the_file_dialog_needs_a_recent_input() {
        let now = Instant::now();
        assert!(!may_pick_files(None, now));
        assert!(may_pick_files(Some(now), now));
        assert!(may_pick_files(Some(now), now + FILE_PICKER_GESTURE));
        assert!(!may_pick_files(
            Some(now),
            now + FILE_PICKER_GESTURE + Duration::from_millis(1)
        ));
    }

    #[test]
    fn long_texts_are_cut() {
        let long = "é".repeat(MAX_MESSAGE + 50);
        let Control::Alert { message, .. } = Control::alert(&long) else {
            unreachable!()
        };
        assert_eq!(message.chars().count(), MAX_MESSAGE + 1);
        assert!(message.ends_with('…'));
        let Control::Prompt { value, .. } = Control::prompt("m", &"x".repeat(5000)) else {
            unreachable!()
        };
        assert_eq!(value.chars().count(), MAX_LABEL + 1);
        let mut controls = Controls::new();
        let now = Instant::now();
        controls.push(A, 1, Control::prompt("m", ""), now);
        let too_long = Answer::Accept {
            value: Some("x".repeat(MAX_PROMPT_VALUE + 1)),
            block: false,
        };
        assert_eq!(controls.answer(A, 1, too_long, now), Err(Refused::Invalid));
        let fine = Answer::Accept {
            value: Some("dune".to_owned()),
            block: false,
        };
        assert_eq!(
            controls.answer(A, 1, fine, now),
            Ok(Resolution::Accept(Some("dune".to_owned())))
        );
    }

    #[test]
    fn context_menus_answer_with_an_enabled_row() {
        let menu = || {
            Control::context_menu(
                [10.0, 20.0],
                [
                    MenuItem::item("Back", false),
                    MenuItem::item("Reload", true),
                    MenuItem::separator(),
                    MenuItem::item("Copy", true),
                ],
            )
        };
        let mut controls = Controls::new();
        let now = Instant::now();
        controls.push(A, 1, menu(), now);
        for refused in [Answer::Item(0), Answer::Item(2), Answer::Item(9), accept()] {
            assert_eq!(
                controls.answer(A, 1, refused.clone(), now),
                Err(Refused::Invalid),
                "{refused:?}"
            );
        }
        assert_eq!(
            controls.answer(A, 1, Answer::Item(3), now),
            Ok(Resolution::Item(3))
        );
        // A new menu replaces the one shown; dialogs stay.
        controls.push(A, 2, Control::alert("a"), now);
        controls.push(A, 3, menu(), now);
        assert_eq!(controls.push(A, 4, menu(), now), vec![3]);
        let many = (0..100).map(|_| MenuItem::item("x", true));
        let Control::ContextMenu { items, .. } = Control::context_menu([0.0, 0.0], many) else {
            unreachable!()
        };
        assert_eq!(items.len(), MAX_MENU_ITEMS);
    }

    #[test]
    fn selects_answer_with_enabled_options() {
        let options = || {
            vec![
                SelectOption::new(0, "Sand", false, None),
                SelectOption::new(1, "Rose", true, Some("Dunes")),
                SelectOption::new(2, "Sage", false, Some("Dunes")),
            ]
        };
        let mut controls = Controls::new();
        let now = Instant::now();
        controls.push(
            A,
            1,
            Control::select([0, 0, 10, 10], false, options(), &[0, 7]),
            now,
        );
        let Some((_, Control::Select { selected, .. })) = controls.front(A) else {
            unreachable!()
        };
        assert_eq!(selected, &vec![0]);
        for refused in [
            Answer::Select(vec![1]),
            Answer::Select(vec![5]),
            Answer::Select(vec![0, 2]),
            Answer::Item(0),
        ] {
            assert_eq!(
                controls.answer(A, 1, refused.clone(), now),
                Err(Refused::Invalid),
                "{refused:?}"
            );
        }
        assert_eq!(
            controls.answer(A, 1, Answer::Select(vec![2]), now),
            Ok(Resolution::Select(vec![2]))
        );
        controls.push(
            A,
            2,
            Control::select([0, 0, 10, 10], true, options(), &[]),
            now,
        );
        assert_eq!(
            controls.answer(A, 2, Answer::Select(vec![2, 0, 2]), now),
            Ok(Resolution::Select(vec![0, 2]))
        );
        // A disabled option the page chose may stay chosen, not be added.
        controls.push(A, 3, Control::select([0; 4], true, options(), &[1]), now);
        assert_eq!(
            controls.answer(A, 3, Answer::Select(vec![1, 2]), now),
            Ok(Resolution::Select(vec![1, 2]))
        );
        controls.push(A, 4, Control::select([0; 4], true, options(), &[]), now);
        assert_eq!(
            controls.answer(A, 4, Answer::Select(vec![1]), now),
            Err(Refused::Invalid)
        );
        // Chosen options past the listed ones stay chosen.
        let many = || (0..1500).map(|id| SelectOption::new(id, "o", false, None));
        controls.push(A, 5, Control::select([0; 4], true, many(), &[3, 1200]), now);
        assert_eq!(
            controls.answer(A, 5, Answer::Select(vec![4]), now),
            Ok(Resolution::Select(vec![4, 1200]))
        );
        controls.push(A, 6, Control::select([0; 4], false, many(), &[1200]), now);
        assert_eq!(
            controls.answer(A, 6, Answer::Select(vec![4]), now),
            Ok(Resolution::Select(vec![4]))
        );
        let many = (0..5000).map(|id| SelectOption::new(id, "o", false, None));
        let Control::Select { options, .. } = Control::select([0; 4], false, many, &[4999]) else {
            unreachable!()
        };
        assert_eq!(options.len(), MAX_OPTIONS);
    }
}
