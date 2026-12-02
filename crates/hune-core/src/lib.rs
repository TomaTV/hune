//! Browser state with no engine and no GL.

pub mod compact;
pub mod controls;
pub mod frame;
pub mod ipc;
pub mod nav;
pub mod omnibox;
pub mod pointer;
pub mod shortcuts;
pub mod startup;
pub mod stats;
pub mod switcher;
pub mod tabs;

/// A webview of the window.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum View {
    /// The web page.
    Content,
    /// Hune's interface, drawn over the content with transparency.
    Chrome,
}

/// Mouse cursor shapes, as CSS names them. A webview asks for one; the
/// window shows the cursor of the webview under the pointer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Cursor {
    None,
    #[default]
    Default,
    Pointer,
    ContextMenu,
    Help,
    Progress,
    Wait,
    Cell,
    Crosshair,
    Text,
    VerticalText,
    Alias,
    Copy,
    Move,
    NoDrop,
    NotAllowed,
    Grab,
    Grabbing,
    EResize,
    NResize,
    NeResize,
    NwResize,
    SResize,
    SeResize,
    SwResize,
    WResize,
    EwResize,
    NsResize,
    NeswResize,
    NwseResize,
    ColResize,
    RowResize,
    AllScroll,
    ZoomIn,
    ZoomOut,
}
