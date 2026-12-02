//! Windows features winit does not offer.
//!
//! **Snap Layouts.** On Windows 11, hovering a window's maximize button shows
//! the snap layouts flyout, but only if the window answers `WM_NCHITTEST`
//! with `HTMAXBUTTON` over it
//! (<https://learn.microsoft.com/windows/apps/desktop/modernize/ui/apply-snap-layout-menu>).
//! Hune draws its maximize button in HTML, so [`SnapLayouts`] subclasses the
//! window procedure and answers `HTMAXBUTTON` over that rectangle. The
//! pointer there is then outside the client area: the chrome page no longer
//! sees it, so hover, press and click come back to Hune as
//! [`MaximizeButtonEvent`]s.
//!
//! On other systems [`SnapLayouts::install`] returns `None`.

#![cfg_attr(windows, allow(unsafe_code))]

use std::marker::PhantomData;

/// What the pointer does over the maximize button.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MaximizeButtonEvent {
    /// The pointer entered (`true`) or left (`false`) the button.
    Hover(bool),
    /// The left button went down on it.
    Pressed,
    /// The left button went down and up on it: maximize or restore.
    Clicked,
}

/// A rectangle in the window's client area, physical pixels, right and
/// bottom edges outside.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClientRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl ClientRect {
    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }
}

/// The window procedure hook. One window per thread; dropping it restores
/// the original procedure.
pub struct SnapLayouts {
    /// Bound to the thread that owns the window.
    _not_send: PhantomData<*const ()>,
}

impl SnapLayouts {
    /// Subclasses the window whose `HWND` is `hwnd`. `on_event` runs inside
    /// the window procedure, on the window's thread: it must return quickly
    /// and must not call back into this hook. `None` if a window of this
    /// thread is already hooked, or on other systems.
    pub fn install(hwnd: isize, on_event: impl Fn(MaximizeButtonEvent) + 'static) -> Option<Self> {
        imp::install(hwnd, Box::new(on_event)).then_some(Self {
            _not_send: PhantomData,
        })
    }

    /// Where the chrome draws its maximize button, or `None` while it has
    /// none (the hook then answers nothing).
    pub fn set_maximize_button(&self, rect: Option<ClientRect>) {
        imp::set_rect(rect);
    }
}

impl Drop for SnapLayouts {
    fn drop(&mut self) {
        imp::uninstall();
    }
}

#[cfg(not(windows))]
mod imp {
    use super::{ClientRect, MaximizeButtonEvent};

    pub(super) fn install(_hwnd: isize, _on_event: Box<dyn Fn(MaximizeButtonEvent)>) -> bool {
        false
    }

    pub(super) fn set_rect(_rect: Option<ClientRect>) {}

    pub(super) fn uninstall() {}
}

#[cfg(windows)]
mod imp {
    use std::cell::RefCell;
    use std::rc::Rc;

    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::ScreenToClient;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT, TrackMouseEvent,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallWindowProcW, DefWindowProcW, GWLP_WNDPROC, HTMAXBUTTON, SetWindowLongPtrW,
        WM_NCDESTROY, WM_NCHITTEST, WM_NCLBUTTONDBLCLK, WM_NCLBUTTONDOWN, WM_NCLBUTTONUP,
        WM_NCMOUSELEAVE, WM_NCMOUSEMOVE, WNDPROC,
    };

    use super::{ClientRect, MaximizeButtonEvent};

    struct Hook {
        hwnd: HWND,
        /// The procedure that was there before (winit's).
        previous: isize,
        rect: Option<ClientRect>,
        hovering: bool,
        pressed: bool,
        on_event: Rc<dyn Fn(MaximizeButtonEvent)>,
    }

    thread_local! {
        static HOOK: RefCell<Option<Hook>> = const { RefCell::new(None) };
    }

    pub(super) fn install(hwnd: isize, on_event: Box<dyn Fn(MaximizeButtonEvent)>) -> bool {
        let hwnd = hwnd as HWND;
        let fresh = HOOK.with_borrow_mut(|hook| {
            if hook.is_some() || hwnd.is_null() {
                return false;
            }
            *hook = Some(Hook {
                hwnd,
                previous: 0,
                rect: None,
                hovering: false,
                pressed: false,
                on_event: Rc::from(on_event),
            });
            true
        });
        if !fresh {
            return false;
        }
        // The hook is in place before the procedure, which may run at once.
        let procedure: unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT =
            window_procedure;
        let previous =
            unsafe { SetWindowLongPtrW(hwnd, GWLP_WNDPROC, procedure as usize as isize) };
        HOOK.with_borrow_mut(|hook| {
            if previous == 0 {
                *hook = None;
            } else if let Some(hook) = hook {
                hook.previous = previous;
            }
        });
        previous != 0
    }

    pub(super) fn set_rect(rect: Option<ClientRect>) {
        HOOK.with_borrow_mut(|hook| {
            if let Some(hook) = hook {
                hook.rect = rect;
            }
        });
    }

    pub(super) fn uninstall() {
        if let Some(hook) = HOOK.take()
            && hook.previous != 0
        {
            unsafe { SetWindowLongPtrW(hook.hwnd, GWLP_WNDPROC, hook.previous) };
        }
    }

    /// The hook's state for one message, copied out so no borrow is held
    /// while winit's procedure (and through it, Hune) runs.
    struct Snapshot {
        previous: isize,
        rect: Option<ClientRect>,
        hovering: bool,
        pressed: bool,
        on_event: Rc<dyn Fn(MaximizeButtonEvent)>,
    }

    fn snapshot(hwnd: HWND) -> Option<Snapshot> {
        HOOK.with_borrow(|hook| {
            let hook = hook.as_ref().filter(|hook| hook.hwnd == hwnd)?;
            Some(Snapshot {
                previous: hook.previous,
                rect: hook.rect,
                hovering: hook.hovering,
                pressed: hook.pressed,
                on_event: hook.on_event.clone(),
            })
        })
    }

    fn update(change: impl FnOnce(&mut Hook)) {
        HOOK.with_borrow_mut(|hook| {
            if let Some(hook) = hook {
                change(hook);
            }
        });
    }

    unsafe extern "system" fn window_procedure(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let Some(state) = snapshot(hwnd) else {
            return unsafe { DefWindowProcW(hwnd, message, wparam, lparam) };
        };
        let on_button = wparam == HTMAXBUTTON as WPARAM;
        match message {
            WM_NCHITTEST => {
                if let Some(rect) = state.rect {
                    let mut point = POINT {
                        x: i32::from((lparam & 0xffff) as u16 as i16),
                        y: i32::from(((lparam >> 16) & 0xffff) as u16 as i16),
                    };
                    if unsafe { ScreenToClient(hwnd, &mut point) } != 0
                        && rect.contains(point.x, point.y)
                    {
                        return HTMAXBUTTON as LRESULT;
                    }
                }
            }
            WM_NCMOUSEMOVE if on_button => {
                if !state.hovering {
                    update(|hook| hook.hovering = true);
                    let mut track = TRACKMOUSEEVENT {
                        cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                        dwFlags: TME_LEAVE | TME_NONCLIENT,
                        hwndTrack: hwnd,
                        dwHoverTime: 0,
                    };
                    unsafe { TrackMouseEvent(&mut track) };
                    (state.on_event)(MaximizeButtonEvent::Hover(true));
                }
                // On to the default procedure: its hover tracking of the
                // maximize button is what opens the Snap Layouts flyout.
            }
            WM_NCMOUSEMOVE | WM_NCMOUSELEAVE if state.hovering => {
                update(|hook| {
                    hook.hovering = false;
                    hook.pressed = false;
                });
                (state.on_event)(MaximizeButtonEvent::Hover(false));
            }
            WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK if on_button => {
                update(|hook| hook.pressed = true);
                (state.on_event)(MaximizeButtonEvent::Pressed);
                // The default procedure would run its own modal button loop.
                return 0;
            }
            WM_NCLBUTTONUP if on_button => {
                update(|hook| hook.pressed = false);
                if state.pressed {
                    (state.on_event)(MaximizeButtonEvent::Clicked);
                }
                return 0;
            }
            WM_NCDESTROY => {
                if let Some(hook) = HOOK.take() {
                    unsafe { SetWindowLongPtrW(hwnd, GWLP_WNDPROC, hook.previous) };
                }
            }
            _ => {}
        }
        forward(state.previous, hwnd, message, wparam, lparam)
    }

    fn forward(
        previous: isize,
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if previous == 0 {
            return unsafe { DefWindowProcW(hwnd, message, wparam, lparam) };
        }
        // A WNDPROC is a nullable function pointer: `previous` came from
        // `SetWindowLongPtrW(GWLP_WNDPROC)`, so it is one.
        let previous: WNDPROC = unsafe { std::mem::transmute::<isize, WNDPROC>(previous) };
        unsafe { CallWindowProcW(previous, hwnd, message, wparam, lparam) }
    }
}

/// Detaches the process's standard output: writes to it then go nowhere.
/// Servo 0.8.0 prints every `alert()` message there (`ALERT: …`, a hook for
/// its test runner), which would copy page text into whatever captures
/// Hune's output. Hune itself logs to stderr only. Rust's standard output
/// looks the handle up on each write and treats a missing one as a sink.
///
/// Does nothing on other systems (Hune builds only for Windows today): the
/// `ALERT:` lines would reach stdout there.
pub fn detach_stdout() {
    #[cfg(windows)]
    // SAFETY: SetStdHandle only swaps the process's handle slot; a null
    // handle is valid there (the state of a process without a console).
    unsafe {
        use windows_sys::Win32::System::Console::{STD_OUTPUT_HANDLE, SetStdHandle};
        SetStdHandle(STD_OUTPUT_HANDLE, std::ptr::null_mut());
    }
}

#[cfg(test)]
mod tests {
    use super::ClientRect;

    #[test]
    fn rectangles_exclude_their_right_and_bottom_edges() {
        let rect = ClientRect {
            left: 10,
            top: 20,
            right: 30,
            bottom: 40,
        };
        assert!(rect.contains(10, 20));
        assert!(rect.contains(29, 39));
        assert!(!rect.contains(30, 20));
        assert!(!rect.contains(10, 40));
        assert!(!rect.contains(9, 25));
    }
}
