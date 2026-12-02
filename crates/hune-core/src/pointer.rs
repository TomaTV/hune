//! Where each pointer event goes: which webview, at which point, and which
//! window action (move, resize, a chrome button) it starts.
//!
//! A press captures the pointer for its webview until the release, so a
//! text selection or a scrollbar drag can leave the webview's rectangle.

use std::time::{Duration, Instant};

use crate::View;
use crate::frame::{Frame, Hit, ResizeEdge, WindowButton};

/// Two presses on a drag region closer than this in time and space are a
/// double click (Windows' default double-click time and size).
pub const DOUBLE_CLICK_TIME: Duration = Duration::from_millis(500);
pub const DOUBLE_CLICK_DISTANCE: f32 = 4.0;

/// A pointer event for one webview, at a point of that webview (physical
/// pixels from its top left).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Delivery {
    pub view: View,
    pub x: f32,
    pub y: f32,
}

/// What the window does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    /// Start a system move (drag region pressed).
    Move,
    /// Start a system resize.
    Resize(ResizeEdge),
    /// Maximize or restore (double click on a drag region).
    ToggleMaximize,
    /// A chrome button was clicked: pressed and released on it.
    Button(WindowButton),
}

/// The outcome of one pointer event.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Route {
    /// The webview that gets the event, if any.
    pub delivery: Option<Delivery>,
    /// A webview the pointer left: it gets a "mouse left" event first.
    pub left: Option<View>,
    /// The webview that now has the keyboard focus, if it changed.
    pub focus: Option<View>,
    pub action: Option<Action>,
}

#[derive(Debug)]
pub struct Pointer {
    /// The webview that got the last move.
    hover: Option<View>,
    /// The webview that got the press, until the release.
    captured: Option<View>,
    /// The chrome button the primary button went down on.
    pressed_button: Option<WindowButton>,
    /// Time and place of the last press on a drag region.
    last_drag_press: Option<(Instant, f32, f32)>,
    focused: View,
}

impl Default for Pointer {
    fn default() -> Self {
        Self::new()
    }
}

impl Pointer {
    /// The content has the keyboard focus at first.
    pub fn new() -> Self {
        Self {
            hover: None,
            captured: None,
            pressed_button: None,
            last_drag_press: None,
            focused: View::Content,
        }
    }

    /// The webview that gets keyboard events.
    pub fn focused(&self) -> View {
        self.focused
    }

    /// Moves the keyboard focus (for example Ctrl+L to the chrome). Returns
    /// the view if the focus changed.
    pub fn focus(&mut self, view: View) -> Option<View> {
        (self.focused != view).then(|| {
            self.focused = view;
            view
        })
    }

    pub fn moved(&mut self, frame: &Frame, x: f32, y: f32) -> Route {
        if let Some(view) = self.captured {
            return Route {
                delivery: Some(deliver_to(frame, view, x, y)),
                ..Route::default()
            };
        }
        let delivery = delivery_for(frame.hit_test(x, y), x, y);
        let view = delivery.map(|delivery| delivery.view);
        let left = self.hover.filter(|hover| Some(*hover) != view);
        self.hover = view;
        Route {
            delivery,
            left,
            ..Route::default()
        }
    }

    /// The pointer left the window.
    pub fn left_window(&mut self) -> Option<View> {
        if self.captured.is_some() {
            return None;
        }
        self.hover.take()
    }

    /// A button went down. `primary` is the left button; the others never
    /// start a window action.
    pub fn pressed(&mut self, frame: &Frame, x: f32, y: f32, primary: bool, now: Instant) -> Route {
        if let Some(view) = self.captured {
            return Route {
                delivery: Some(deliver_to(frame, view, x, y)),
                ..Route::default()
            };
        }
        let hit = frame.hit_test(x, y);
        if primary {
            match hit {
                Hit::Resize(edge) => {
                    return Route {
                        action: Some(Action::Resize(edge)),
                        ..Route::default()
                    };
                }
                Hit::Drag => {
                    let double = self.last_drag_press.is_some_and(|(at, px, py)| {
                        now.duration_since(at) <= DOUBLE_CLICK_TIME
                            && (x - px).abs() <= DOUBLE_CLICK_DISTANCE
                            && (y - py).abs() <= DOUBLE_CLICK_DISTANCE
                    });
                    self.last_drag_press = (!double).then_some((now, x, y));
                    let action = if double {
                        Action::ToggleMaximize
                    } else {
                        Action::Move
                    };
                    return Route {
                        action: Some(action),
                        ..Route::default()
                    };
                }
                Hit::Button(button) => self.pressed_button = Some(button),
                Hit::Chrome | Hit::Content { .. } => {}
            }
        }
        let delivery = delivery_for(hit, x, y);
        self.captured = delivery.map(|delivery| delivery.view);
        self.hover = self.captured;
        // A click on a window button leaves the keyboard where it was.
        let focus = match hit {
            Hit::Chrome => self.focus(View::Chrome),
            Hit::Content { .. } => self.focus(View::Content),
            _ => None,
        };
        Route {
            delivery,
            focus,
            ..Route::default()
        }
    }

    /// A button went up. The release goes to the webview that got the press.
    pub fn released(&mut self, frame: &Frame, x: f32, y: f32, primary: bool) -> Route {
        let delivery = self
            .captured
            .take()
            .map(|view| deliver_to(frame, view, x, y));
        let mut action = None;
        if primary
            && let Some(button) = self.pressed_button.take()
            && frame.hit_test(x, y) == Hit::Button(button)
        {
            action = Some(Action::Button(button));
        }
        Route {
            delivery,
            action,
            ..Route::default()
        }
    }

    /// A wheel event goes to the webview under the pointer (or the one that
    /// has the pointer captured).
    pub fn wheel(&self, frame: &Frame, x: f32, y: f32) -> Option<Delivery> {
        match self.captured {
            Some(view) => Some(deliver_to(frame, view, x, y)),
            None => delivery_for(frame.hit_test(x, y), x, y),
        }
    }
}

/// The webview a hit sends events to: none for the resize border and the
/// drag regions (the system handles those), the chrome for its buttons.
fn delivery_for(hit: Hit, x: f32, y: f32) -> Option<Delivery> {
    match hit {
        Hit::Resize(_) => None,
        Hit::Drag | Hit::Button(_) | Hit::Chrome => Some(Delivery {
            view: View::Chrome,
            x,
            y,
        }),
        Hit::Content { x, y } => Some(Delivery {
            view: View::Content,
            x,
            y,
        }),
    }
}

/// `(x, y)` in window pixels, translated into `view`, even outside it.
fn deliver_to(frame: &Frame, view: View, x: f32, y: f32) -> Delivery {
    match view {
        View::Chrome => Delivery { view, x, y },
        View::Content => {
            let rect = frame.content_rect();
            Delivery {
                view,
                x: x - rect.x as f32,
                y: y - rect.y as f32,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::HitRegions;

    const REPORT: &str = "1000 600;drag 0 0 1000 48;back 8 8 32 32;close 952 8 40 32;\
        drag 0 48 240 552;chrome 8 56 224 36;content 248 48 744 544";

    fn frame() -> Frame {
        let mut frame = Frame::new((1000, 600), 1.0);
        frame.set_regions(HitRegions::parse(REPORT).unwrap());
        frame
    }

    fn at(view: View, x: f32, y: f32) -> Option<Delivery> {
        Some(Delivery { view, x, y })
    }

    #[test]
    fn moves_go_to_the_webview_under_the_pointer() {
        let frame = frame();
        let mut pointer = Pointer::new();
        let route = pointer.moved(&frame, 300.0, 100.0);
        assert_eq!(route.delivery, at(View::Content, 52.0, 52.0));
        assert_eq!(route.left, None);
        let route = pointer.moved(&frame, 100.0, 70.0);
        assert_eq!(route.delivery, at(View::Chrome, 100.0, 70.0));
        assert_eq!(route.left, Some(View::Content));
        // The resize border belongs to no webview.
        let route = pointer.moved(&frame, 999.0, 300.0);
        assert_eq!(route.delivery, None);
        assert_eq!(route.left, Some(View::Chrome));
        assert_eq!(pointer.left_window(), None);
    }

    #[test]
    fn a_press_captures_the_pointer_until_the_release() {
        let frame = frame();
        let mut pointer = Pointer::new();
        let now = Instant::now();
        let route = pointer.pressed(&frame, 300.0, 100.0, true, now);
        assert_eq!(route.delivery, at(View::Content, 52.0, 52.0));
        // Selecting text past the card's left edge, over the sidebar.
        let route = pointer.moved(&frame, 100.0, 100.0);
        assert_eq!(route.delivery, at(View::Content, -148.0, 52.0));
        assert_eq!(
            pointer.wheel(&frame, 100.0, 100.0),
            at(View::Content, -148.0, 52.0)
        );
        let route = pointer.released(&frame, 100.0, 100.0, true);
        assert_eq!(route.delivery, at(View::Content, -148.0, 52.0));
        assert_eq!(route.action, None);
        let route = pointer.moved(&frame, 100.0, 100.0);
        assert_eq!(route.delivery, at(View::Chrome, 100.0, 100.0));
        assert_eq!(route.left, Some(View::Content));
    }

    #[test]
    fn clicks_move_the_keyboard_focus() {
        let frame = frame();
        let mut pointer = Pointer::new();
        let now = Instant::now();
        assert_eq!(pointer.focused(), View::Content);
        let route = pointer.pressed(&frame, 100.0, 70.0, true, now);
        assert_eq!(route.focus, Some(View::Chrome));
        pointer.released(&frame, 100.0, 70.0, true);
        assert_eq!(pointer.focused(), View::Chrome);
        // A window button keeps the focus where it was.
        let route = pointer.pressed(&frame, 20.0, 20.0, true, now);
        assert_eq!(route.focus, None);
        pointer.released(&frame, 20.0, 20.0, true);
        let route = pointer.pressed(&frame, 500.0, 300.0, false, now);
        assert_eq!(route.focus, Some(View::Content));
        assert_eq!(pointer.focus(View::Content), None);
        assert_eq!(pointer.focus(View::Chrome), Some(View::Chrome));
    }

    #[test]
    fn buttons_act_on_release_over_the_same_button() {
        let frame = frame();
        let mut pointer = Pointer::new();
        let now = Instant::now();
        let route = pointer.pressed(&frame, 960.0, 20.0, true, now);
        assert_eq!(route.delivery, at(View::Chrome, 960.0, 20.0));
        assert_eq!(route.action, None);
        let route = pointer.released(&frame, 961.0, 21.0, true);
        assert_eq!(route.action, Some(Action::Button(WindowButton::Close)));
        assert_eq!(route.delivery, at(View::Chrome, 961.0, 21.0));
        // Pressed on close, released elsewhere: nothing.
        pointer.pressed(&frame, 960.0, 20.0, true, now);
        let route = pointer.released(&frame, 500.0, 20.0, true);
        assert_eq!(route.action, None);
        // Pressed on back, released on close: nothing either.
        pointer.pressed(&frame, 20.0, 20.0, true, now);
        assert_eq!(pointer.released(&frame, 960.0, 20.0, true).action, None);
        // The right button never clicks a window button.
        pointer.pressed(&frame, 960.0, 20.0, false, now);
        assert_eq!(pointer.released(&frame, 960.0, 20.0, false).action, None);
    }

    #[test]
    fn drag_regions_move_and_double_clicks_maximize() {
        let frame = frame();
        let mut pointer = Pointer::new();
        let now = Instant::now();
        let route = pointer.pressed(&frame, 500.0, 20.0, true, now);
        assert_eq!(route.action, Some(Action::Move));
        assert_eq!(route.delivery, None);
        let later = now + Duration::from_millis(200);
        let route = pointer.pressed(&frame, 502.0, 21.0, true, later);
        assert_eq!(route.action, Some(Action::ToggleMaximize));
        // A third press starts over.
        let route = pointer.pressed(&frame, 502.0, 21.0, true, later);
        assert_eq!(route.action, Some(Action::Move));
        // Too slow, or too far: two moves.
        let route = pointer.pressed(&frame, 502.0, 21.0, true, later + Duration::from_secs(1));
        assert_eq!(route.action, Some(Action::Move));
        let much_later = later + Duration::from_millis(1100);
        assert_eq!(
            pointer
                .pressed(&frame, 530.0, 21.0, true, much_later)
                .action,
            Some(Action::Move)
        );
        // The right button on a drag region goes to the chrome.
        let route = pointer.pressed(&frame, 500.0, 20.0, false, now);
        assert_eq!(route.action, None);
        assert_eq!(route.delivery, at(View::Chrome, 500.0, 20.0));
    }

    #[test]
    fn edges_start_a_resize() {
        let frame = frame();
        let mut pointer = Pointer::new();
        let route = pointer.pressed(&frame, 999.0, 599.0, true, Instant::now());
        assert_eq!(route.action, Some(Action::Resize(ResizeEdge::SouthEast)));
        assert_eq!(route.delivery, None);
    }
}
