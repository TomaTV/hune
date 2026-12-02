//! Browser keyboard shortcuts.
//!
//! Some shortcuts belong to the browser and never reach the page (a page
//! cannot keep you from opening or closing a tab). Others are the page's
//! first: they run only if the page did not handle the key (servoshell's
//! split, through `notify_input_event_handled`).

use keyboard_types::{Key, KeyState, KeyboardEvent, Modifiers, NamedKey};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shortcut {
    FocusAddressBar,
    NewTab,
    CloseTab,
    Reload,
    Back,
    Forward,
    /// Stops the page's load (Escape, when the page leaves it alone).
    Stop,
    /// Copies the page's URL without its trackers.
    CopyCleanUrl,
}

/// When a shortcut is looked up.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    /// Before the key goes to any webview.
    BeforePage,
    /// After the focused webview handled the key without consuming it or
    /// preventing its default.
    AfterPage,
}

/// The modifiers shortcuts look at; lock keys and the others are ignored.
const MODIFIERS: Modifiers = Modifiers::CONTROL
    .union(Modifiers::SHIFT)
    .union(Modifiers::ALT)
    .union(Modifiers::META);

/// The key a binding waits for.
#[derive(Clone, Copy, Debug)]
enum Binding {
    Character(char),
    Named(NamedKey),
}

const TABLE: &[(Phase, Modifiers, Binding, Shortcut)] = &[
    (
        Phase::BeforePage,
        Modifiers::CONTROL,
        Binding::Character('l'),
        Shortcut::FocusAddressBar,
    ),
    (
        Phase::BeforePage,
        Modifiers::ALT,
        Binding::Character('d'),
        Shortcut::FocusAddressBar,
    ),
    (
        Phase::BeforePage,
        Modifiers::empty(),
        Binding::Named(NamedKey::F6),
        Shortcut::FocusAddressBar,
    ),
    (
        Phase::BeforePage,
        Modifiers::CONTROL,
        Binding::Character('t'),
        Shortcut::NewTab,
    ),
    (
        Phase::BeforePage,
        Modifiers::CONTROL,
        Binding::Character('w'),
        Shortcut::CloseTab,
    ),
    (
        Phase::BeforePage,
        Modifiers::CONTROL,
        Binding::Named(NamedKey::F4),
        Shortcut::CloseTab,
    ),
    (
        Phase::BeforePage,
        Modifiers::CONTROL.union(Modifiers::SHIFT),
        Binding::Character('c'),
        Shortcut::CopyCleanUrl,
    ),
    (
        Phase::AfterPage,
        Modifiers::empty(),
        Binding::Named(NamedKey::Escape),
        Shortcut::Stop,
    ),
    (
        Phase::AfterPage,
        Modifiers::empty(),
        Binding::Named(NamedKey::F5),
        Shortcut::Reload,
    ),
    (
        Phase::AfterPage,
        Modifiers::CONTROL,
        Binding::Character('r'),
        Shortcut::Reload,
    ),
    (
        Phase::AfterPage,
        Modifiers::ALT,
        Binding::Named(NamedKey::ArrowLeft),
        Shortcut::Back,
    ),
    (
        Phase::AfterPage,
        Modifiers::ALT,
        Binding::Named(NamedKey::ArrowRight),
        Shortcut::Forward,
    ),
];

/// The shortcut `event` triggers in `phase`, if any. Only key presses
/// trigger shortcuts, repeats included.
pub fn shortcut(event: &KeyboardEvent, phase: Phase) -> Option<Shortcut> {
    if event.state != KeyState::Down {
        return None;
    }
    let modifiers = event.modifiers & MODIFIERS;
    TABLE
        .iter()
        .find(|(when, needs, binding, _)| {
            *when == phase && *needs == modifiers && matches(*binding, &event.key)
        })
        .map(|(.., shortcut)| *shortcut)
}

fn matches(binding: Binding, key: &Key) -> bool {
    match (binding, key) {
        (Binding::Named(named), Key::Named(key)) => named == *key,
        (Binding::Character(c), Key::Character(text)) => {
            let mut chars = text.chars();
            match (chars.next(), chars.next()) {
                (Some(first), None) => uncontrolled(first).eq_ignore_ascii_case(&c),
                _ => false,
            }
        }
        _ => false,
    }
}

/// With Control held, some keyboard layers report the control character
/// (U+000C for Ctrl+L) instead of the letter: map it back.
fn uncontrolled(c: char) -> char {
    match c {
        '\u{1}'..='\u{1a}' => char::from(c as u8 + b'a' - 1),
        _ => c,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn press(key: Key, modifiers: Modifiers) -> KeyboardEvent {
        KeyboardEvent {
            state: KeyState::Down,
            key,
            modifiers,
            ..KeyboardEvent::default()
        }
    }

    fn char_key(text: &str) -> Key {
        Key::Character(text.to_owned())
    }

    #[test]
    fn browser_shortcuts_come_before_the_page() {
        for (text, shortcut) in [
            ("l", Shortcut::FocusAddressBar),
            ("L", Shortcut::FocusAddressBar),
            ("t", Shortcut::NewTab),
            ("w", Shortcut::CloseTab),
        ] {
            let event = press(char_key(text), Modifiers::CONTROL);
            assert_eq!(
                super::shortcut(&event, Phase::BeforePage),
                Some(shortcut),
                "Ctrl+{text}"
            );
            assert_eq!(super::shortcut(&event, Phase::AfterPage), None);
        }
        assert_eq!(
            super::shortcut(&press(char_key("d"), Modifiers::ALT), Phase::BeforePage),
            Some(Shortcut::FocusAddressBar)
        );
        assert_eq!(
            super::shortcut(
                &press(Key::Named(NamedKey::F4), Modifiers::CONTROL),
                Phase::BeforePage
            ),
            Some(Shortcut::CloseTab)
        );
    }

    #[test]
    fn page_first_shortcuts_come_after_the_page() {
        let f5 = press(Key::Named(NamedKey::F5), Modifiers::empty());
        assert_eq!(shortcut(&f5, Phase::BeforePage), None);
        assert_eq!(shortcut(&f5, Phase::AfterPage), Some(Shortcut::Reload));
        let back = press(Key::Named(NamedKey::ArrowLeft), Modifiers::ALT);
        assert_eq!(shortcut(&back, Phase::AfterPage), Some(Shortcut::Back));
        let ctrl_r = press(char_key("r"), Modifiers::CONTROL);
        assert_eq!(shortcut(&ctrl_r, Phase::AfterPage), Some(Shortcut::Reload));
        let escape = press(Key::Named(NamedKey::Escape), Modifiers::empty());
        assert_eq!(shortcut(&escape, Phase::BeforePage), None);
        assert_eq!(shortcut(&escape, Phase::AfterPage), Some(Shortcut::Stop));
    }

    #[test]
    fn copy_clean_url_needs_control_and_shift() {
        let both = Modifiers::CONTROL | Modifiers::SHIFT;
        assert_eq!(
            shortcut(&press(char_key("C"), both), Phase::BeforePage),
            Some(Shortcut::CopyCleanUrl)
        );
        assert_eq!(
            shortcut(&press(char_key("c"), Modifiers::CONTROL), Phase::BeforePage),
            None
        );
    }

    #[test]
    fn modifiers_must_match_exactly_except_lock_keys() {
        assert_eq!(
            shortcut(&press(char_key("l"), Modifiers::empty()), Phase::BeforePage),
            None,
            "a plain l types an l"
        );
        assert_eq!(
            shortcut(
                &press(char_key("t"), Modifiers::CONTROL | Modifiers::SHIFT),
                Phase::BeforePage
            ),
            None,
            "Ctrl+Shift+T is another shortcut"
        );
        assert_eq!(
            shortcut(
                &press(char_key("w"), Modifiers::CONTROL | Modifiers::ALT),
                Phase::BeforePage
            ),
            None,
            "AltGr is Ctrl+Alt on Windows"
        );
        assert_eq!(
            shortcut(
                &press(
                    char_key("l"),
                    Modifiers::CONTROL | Modifiers::CAPS_LOCK | Modifiers::NUM_LOCK
                ),
                Phase::BeforePage
            ),
            Some(Shortcut::FocusAddressBar)
        );
    }

    #[test]
    fn control_characters_map_back_to_letters() {
        let event = press(char_key("\u{c}"), Modifiers::CONTROL);
        assert_eq!(
            shortcut(&event, Phase::BeforePage),
            Some(Shortcut::FocusAddressBar)
        );
        let event = press(char_key("\u{17}"), Modifiers::CONTROL);
        assert_eq!(
            shortcut(&event, Phase::BeforePage),
            Some(Shortcut::CloseTab)
        );
    }

    #[test]
    fn releases_and_other_keys_do_nothing() {
        let mut release = press(char_key("w"), Modifiers::CONTROL);
        release.state = KeyState::Up;
        assert_eq!(shortcut(&release, Phase::BeforePage), None);
        assert_eq!(
            shortcut(
                &press(char_key("wl"), Modifiers::CONTROL),
                Phase::BeforePage
            ),
            None
        );
        assert_eq!(
            shortcut(
                &press(Key::Named(NamedKey::Enter), Modifiers::CONTROL),
                Phase::BeforePage
            ),
            None
        );
    }
}
