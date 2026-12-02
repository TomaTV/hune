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

/// The system's caret blink half cycle in milliseconds
/// (`GetCaretBlinkTime`), or `None` when the user turned the blink off
/// (Settings, Accessibility, Text cursor) or the system cannot say.
pub fn caret_blink_ms() -> Option<u32> {
    #[cfg(windows)]
    // SAFETY: GetCaretBlinkTime takes no argument and reads a system setting.
    return blink_from_raw(unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::GetCaretBlinkTime()
    });
    #[cfg(not(windows))]
    None
}

/// `GetCaretBlinkTime`: zero when the call failed, `INFINITE` for no blink.
#[cfg_attr(not(windows), allow(dead_code))]
fn blink_from_raw(raw: u32) -> Option<u32> {
    (raw != 0 && raw != u32::MAX).then_some(raw)
}

/// Gives the folder `path` an access list of its own, inherited by what is
/// created inside: the current user and SYSTEM, nobody else, whatever its
/// parent allows. Reads the list first and writes nothing when it is
/// already so (Hune calls it at every start). Does nothing on other
/// systems.
pub fn restrict_to_user(path: &std::path::Path) -> std::io::Result<()> {
    #[cfg(windows)]
    return acl::restrict_to_user(path);
    #[cfg(not(windows))]
    {
        let _ = path;
        Ok(())
    }
}

#[cfg(windows)]
mod acl {
    use std::ffi::OsStr;
    use std::io;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::ptr::null_mut;

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, LocalFree};
    use windows_sys::Win32::Security::Authorization::{
        ConvertSecurityDescriptorToStringSecurityDescriptorW, ConvertSidToStringSidW,
        ConvertStringSecurityDescriptorToSecurityDescriptorW, GetNamedSecurityInfoW,
        SDDL_REVISION_1, SE_FILE_OBJECT, SetNamedSecurityInfoW,
    };
    use windows_sys::Win32::Security::{
        ACL, DACL_SECURITY_INFORMATION, GetSecurityDescriptorDacl, GetTokenInformation,
        PROTECTED_DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, TOKEN_QUERY, TOKEN_USER,
        TokenUser,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    fn wide(text: &OsStr) -> Vec<u16> {
        text.encode_wide().chain(Some(0)).collect()
    }

    /// The current user's SID as a string (`S-1-5-21-…`).
    fn user_sid() -> io::Result<String> {
        let mut token: HANDLE = null_mut();
        // SAFETY: the pseudo handle of the current process needs no
        // closing; `token` is closed below.
        if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut size = 0u32;
        // SAFETY: a first call with no buffer only reports the size.
        unsafe { GetTokenInformation(token, TokenUser, null_mut(), 0, &mut size) };
        // u64 elements: aligned for TOKEN_USER.
        let mut buffer = vec![0u64; (size as usize).div_ceil(8)];
        // SAFETY: the buffer holds `size` bytes.
        let ok = unsafe {
            GetTokenInformation(
                token,
                TokenUser,
                buffer.as_mut_ptr().cast(),
                size,
                &mut size,
            )
        };
        let error = io::Error::last_os_error();
        // SAFETY: `token` came from OpenProcessToken.
        unsafe { CloseHandle(token) };
        if ok == 0 {
            return Err(error);
        }
        // SAFETY: GetTokenInformation filled a TOKEN_USER at the start of
        // the buffer; its SID points inside the buffer, alive here.
        let sid = unsafe { (*buffer.as_ptr().cast::<TOKEN_USER>()).User.Sid };
        let mut text = null_mut();
        // SAFETY: `sid` is valid; the string is freed by `take_local`.
        if unsafe { ConvertSidToStringSidW(sid, &mut text) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(take_local(text))
    }

    /// Copies a NUL-terminated string Windows allocated, and frees it.
    fn take_local(text: *mut u16) -> String {
        // SAFETY: a NUL-terminated string from a Win32 call.
        let length = (0..).take_while(|&n| unsafe { *text.add(n) } != 0).count();
        // SAFETY: `length` u16s before the NUL.
        let copy = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(text, length) });
        // SAFETY: allocated with LocalAlloc by the call that returned it.
        unsafe { LocalFree(text.cast()) };
        copy
    }

    /// The folder's access list in SDDL (`D:PAI(A;OICI;FA;;;SY)…`).
    fn current_dacl(name: &[u16]) -> io::Result<String> {
        let mut descriptor: PSECURITY_DESCRIPTOR = null_mut();
        // SAFETY: `name` is NUL-terminated; `descriptor` is freed below.
        let error = unsafe {
            GetNamedSecurityInfoW(
                name.as_ptr(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
                &mut descriptor,
            )
        };
        if error != 0 {
            return Err(io::Error::from_raw_os_error(error as i32));
        }
        let mut text = null_mut();
        // SAFETY: `descriptor` is valid; the string is freed by `take_local`.
        let ok = unsafe {
            ConvertSecurityDescriptorToStringSecurityDescriptorW(
                descriptor,
                SDDL_REVISION_1,
                DACL_SECURITY_INFORMATION,
                &mut text,
                null_mut(),
            )
        };
        let result = if ok == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(take_local(text))
        };
        // SAFETY: allocated by GetNamedSecurityInfoW.
        unsafe { LocalFree(descriptor) };
        result
    }

    /// `current` is protected and holds exactly the `wanted` entries.
    fn same_dacl(current: &str, wanted: &[String]) -> bool {
        let Some(rest) = current.strip_prefix("D:") else {
            return false;
        };
        let (flags, entries) = rest.split_at(rest.find('(').unwrap_or(rest.len()));
        let mut entries: Vec<&str> = entries
            .split(')')
            .filter(|e| !e.is_empty())
            .map(|e| e.trim_start_matches('('))
            .collect();
        entries.sort_unstable();
        let mut wanted: Vec<&str> = wanted.iter().map(String::as_str).collect();
        wanted.sort_unstable();
        flags.contains('P') && entries == wanted
    }

    /// A protected list (P): nothing inherited from the parent. Full access
    /// (FA) for SYSTEM and the user, inherited by files (OI) and folders
    /// (CI).
    fn wanted_entries() -> io::Result<[String; 2]> {
        let sid = user_sid()?;
        Ok(["A;OICI;FA;;;SY".to_owned(), format!("A;OICI;FA;;;{sid}")])
    }

    #[cfg(test)]
    pub(crate) fn is_restricted(path: &Path) -> bool {
        let entries = wanted_entries().unwrap();
        current_dacl(&wide(path.as_os_str())).is_ok_and(|current| same_dacl(&current, &entries))
    }

    pub fn restrict_to_user(path: &Path) -> io::Result<()> {
        let entries = wanted_entries()?;
        let name = wide(path.as_os_str());
        // Already so: nothing to write (and nothing to propagate inside).
        if current_dacl(&name).is_ok_and(|current| same_dacl(&current, &entries)) {
            return Ok(());
        }
        let sddl = wide(OsStr::new(&format!("D:P({})({})", entries[0], entries[1])));
        let mut descriptor: PSECURITY_DESCRIPTOR = null_mut();
        // SAFETY: `sddl` is NUL-terminated; `descriptor` is freed below.
        let ok = unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                sddl.as_ptr(),
                SDDL_REVISION_1,
                &mut descriptor,
                null_mut(),
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut present = 0;
        let mut defaulted = 0;
        let mut dacl: *mut ACL = null_mut();
        // SAFETY: `descriptor` is valid; `dacl` points inside it.
        let ok = unsafe {
            GetSecurityDescriptorDacl(descriptor, &mut present, &mut dacl, &mut defaulted)
        };
        let result = if ok == 0 || present == 0 {
            Err(io::Error::last_os_error())
        } else {
            // SAFETY: `name` is NUL-terminated, `dacl` valid until the
            // descriptor is freed.
            let error = unsafe {
                SetNamedSecurityInfoW(
                    name.as_ptr(),
                    SE_FILE_OBJECT,
                    DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                    null_mut(),
                    null_mut(),
                    dacl,
                    null_mut(),
                )
            };
            if error == 0 {
                Ok(())
            } else {
                Err(io::Error::from_raw_os_error(error as i32))
            }
        };
        // SAFETY: allocated by ConvertStringSecurityDescriptorToSecurityDescriptorW.
        unsafe { LocalFree(descriptor) };
        result
    }
}

#[cfg(test)]
mod tests {
    use super::ClientRect;

    #[test]
    fn the_caret_blinks_unless_the_system_says_otherwise() {
        assert_eq!(super::blink_from_raw(530), Some(530));
        assert_eq!(super::blink_from_raw(0), None);
        assert_eq!(super::blink_from_raw(u32::MAX), None);
    }

    #[cfg(windows)]
    #[test]
    fn a_restricted_folder_lists_the_user_and_system_only() {
        let dir = std::env::temp_dir().join(format!("hune-acl-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir(&dir).unwrap();
        super::restrict_to_user(&dir).unwrap();
        std::fs::write(dir.join("file"), "x").unwrap();
        // icacls lists one line per entry; well-known names are localized,
        // so count entries rather than read them.
        let listing = |path: &std::path::Path| {
            let out = std::process::Command::new("icacls")
                .arg(path)
                .output()
                .unwrap();
            String::from_utf8_lossy(&out.stdout).into_owned()
        };
        let folder = listing(&dir);
        let entries = folder.lines().filter(|l| l.contains(":(")).count();
        assert_eq!(entries, 2, "{folder}");
        assert!(!folder.contains("(I)"), "nothing inherited: {folder}");
        let file = listing(&dir.join("file"));
        assert_eq!(
            file.lines().filter(|l| l.contains(":(")).count(),
            2,
            "{file}"
        );
        // Again: seen as already done.
        assert!(super::acl::is_restricted(&dir));
        super::restrict_to_user(&dir).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
    }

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
