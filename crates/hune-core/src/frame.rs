//! The window frame: the regions the chrome page reports (`data-hit`
//! elements), and what lies under each point of the window.
//!
//! The chrome page draws the whole window, including the window buttons. It
//! marks the parts Hune must know about with `data-hit` attributes and
//! pushes their rectangles in CSS pixels over IPC whenever its layout
//! changes (`hit-regions` in [`crate::ipc`], `hune-chrome/ui/window.js`).
//! Points come in physical pixels from the top left of the window.

/// Width of the band along the window edges that resizes the window, in CSS
/// pixels. Not used while the window is maximized.
pub const RESIZE_BORDER: f32 = 6.0;
/// Size of the corner zones that resize in two directions, in CSS pixels.
pub const RESIZE_CORNER: f32 = 16.0;
/// Where the window frame (`hune-chrome/ui/window.html`: `--side`, `--bar`,
/// `--gap`) puts the content card, as left, top, right and bottom distances
/// to the window edges in CSS pixels. Used until the chrome reports its
/// regions, so the first page is laid out at its real size.
pub const FRAME_INSETS: (f32, f32, f32, f32) = (240.0, 48.0, 8.0, 8.0);

/// A rectangle, top left origin, y down.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl Rect {
    pub const fn new(x: f32, y: f32, width: f32, height: f32) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }

    /// Left and top edges inside, right and bottom edges outside.
    pub fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.width && y < self.y + self.height
    }

    fn scaled(&self, scale: f32) -> Self {
        Self::new(
            self.x * scale,
            self.y * scale,
            self.width * scale,
            self.height * scale,
        )
    }
}

/// A rectangle in whole physical pixels, for a webview's size and position.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PixelRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl PixelRect {
    fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.x as f32
            && y >= self.y as f32
            && x < (self.x as f32 + self.width as f32)
            && y < (self.y as f32 + self.height as f32)
    }
}

/// What a `data-hit` element is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Region {
    /// `drag`: moves the window (the empty parts of the title bar and the
    /// sidebar). A double click maximizes or restores it.
    Drag,
    /// `chrome`: an interactive part of the chrome inside a drag region
    /// (tabs, the address field). Goes to the chrome page.
    Chrome,
    /// `content`: where the content webview sits. One per page.
    Content,
    /// `button`: a button of the chrome (back, reload, minimize, close). Goes
    /// to the chrome page, which sends its command over IPC, and leaves the
    /// keyboard focus where it was.
    Button,
    /// `maximize`: a button whose rectangle Hune also needs, because
    /// Windows owns the pointer over it (Snap Layouts).
    Maximize,
}

impl Region {
    pub fn from_name(name: &str) -> Option<Self> {
        Some(match name {
            "drag" => Region::Drag,
            "chrome" => Region::Chrome,
            "content" => Region::Content,
            "button" => Region::Button,
            "maximize" => Region::Maximize,
            _ => return None,
        })
    }
}

/// The regions of the chrome page, in CSS pixels and document order, with
/// the size of the page's viewport when it measured them.
#[derive(Clone, Debug, PartialEq)]
pub struct HitRegions {
    viewport: (f32, f32),
    regions: Vec<(Region, Rect)>,
}

impl HitRegions {
    /// The chrome's regions, measured in a viewport of `viewport` CSS
    /// pixels. `None` if the viewport is empty or a number is not finite;
    /// empty rectangles are dropped.
    pub fn new(viewport: (f32, f32), regions: Vec<(Region, Rect)>) -> Option<Self> {
        let (width, height) = viewport;
        let finite = |rect: &Rect| {
            [rect.x, rect.y, rect.width, rect.height]
                .iter()
                .all(|n| n.is_finite())
        };
        if !(width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0)
            || !regions.iter().all(|(_, rect)| finite(rect))
        {
            return None;
        }
        let regions = regions
            .into_iter()
            .filter(|(_, rect)| rect.width > 0.0 && rect.height > 0.0)
            .collect();
        Some(Self { viewport, regions })
    }

    /// Test shorthand: `"<width> <height>;<name> <x> <y> <width> <height>;…"`.
    #[cfg(test)]
    pub(crate) fn parse(report: &str) -> Option<Self> {
        let numbers = |words: &[&str]| -> Option<Vec<f32>> {
            words.iter().map(|word| word.parse().ok()).collect()
        };
        let mut entries = report.split(';');
        let viewport = numbers(&entries.next()?.split_whitespace().collect::<Vec<_>>())?;
        let regions = entries
            .map(|entry| {
                let words: Vec<&str> = entry.split_whitespace().collect();
                let rect = numbers(&words[1..])?;
                Some((
                    Region::from_name(words[0])?,
                    Rect::new(rect[0], rect[1], rect[2], rect[3]),
                ))
            })
            .collect::<Option<Vec<_>>>()?;
        Self::new((viewport[0], viewport[1]), regions)
    }

    pub fn viewport(&self) -> (f32, f32) {
        self.viewport
    }

    pub fn regions(&self) -> &[(Region, Rect)] {
        &self.regions
    }
}

/// The edge or corner a resize starts from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ResizeEdge {
    North,
    South,
    East,
    West,
    NorthEast,
    NorthWest,
    SouthEast,
    SouthWest,
}

/// What lies under a point of the window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Hit {
    /// A window edge: starts a system resize.
    Resize(ResizeEdge),
    /// A drag region of the chrome: starts a system move.
    Drag,
    /// A button of the chrome page, at window coordinates.
    Button,
    /// The chrome page, at window coordinates.
    Chrome,
    /// The content webview, at this point of the webview (physical pixels).
    Content { x: f32, y: f32 },
}

/// The window's size, scale and state, and the chrome's regions.
#[derive(Clone, Debug)]
pub struct Frame {
    size: (u32, u32),
    scale: f32,
    maximized: bool,
    regions: Option<HitRegions>,
    /// The content's insets until the chrome reports its regions; none: the
    /// whole window.
    default_insets: Option<(f32, f32, f32, f32)>,
}

impl Frame {
    /// `size` in physical pixels; `scale` is physical pixels per CSS pixel.
    pub fn new(size: (u32, u32), scale: f32) -> Self {
        Self {
            size,
            scale: positive(scale),
            maximized: false,
            regions: None,
            default_insets: None,
        }
    }

    /// Places the content at `insets` (CSS pixels, see [`FRAME_INSETS`])
    /// until the chrome reports its regions.
    pub fn with_default_insets(mut self, insets: (f32, f32, f32, f32)) -> Self {
        self.default_insets = Some(insets);
        self
    }

    pub fn size(&self) -> (u32, u32) {
        self.size
    }

    pub fn scale(&self) -> f32 {
        self.scale
    }

    pub fn maximized(&self) -> bool {
        self.maximized
    }

    pub fn set_size(&mut self, size: (u32, u32)) {
        self.size = size;
    }

    pub fn set_scale(&mut self, scale: f32) {
        self.scale = positive(scale);
    }

    pub fn set_maximized(&mut self, maximized: bool) {
        self.maximized = maximized;
    }

    pub fn set_regions(&mut self, regions: HitRegions) {
        self.regions = Some(regions);
    }

    /// Where the content webview sits, in physical pixels. The chrome's
    /// `content` region is kept as distances to the window edges, so it
    /// follows a resize before the chrome reports again. Until the chrome
    /// reports one, the default insets, or the whole window.
    pub fn content_rect(&self) -> PixelRect {
        let (width, height) = (self.size.0 as i32, self.size.1 as i32);
        let Some((left, top, right, bottom)) = self.content_insets() else {
            return PixelRect {
                x: 0,
                y: 0,
                width: self.size.0.max(1),
                height: self.size.1.max(1),
            };
        };
        let px = |css: f32| (css * self.scale).round() as i32;
        let x = px(left).clamp(0, width);
        let y = px(top).clamp(0, height);
        let right = (width - px(right)).max(x + 1);
        let bottom = (height - px(bottom)).max(y + 1);
        PixelRect {
            x,
            y,
            width: (right - x) as u32,
            height: (bottom - y) as u32,
        }
    }

    /// The rectangle of the maximize button, in physical pixels, if the
    /// chrome has one.
    pub fn maximize_rect(&self) -> Option<Rect> {
        self.regions
            .as_ref()?
            .regions
            .iter()
            .rev()
            .find_map(|(region, rect)| {
                (*region == Region::Maximize).then(|| rect.scaled(self.scale))
            })
    }

    /// What lies under `(x, y)`, in physical pixels: the resize border
    /// first, then the chrome's regions, the last in document order on top.
    /// Outside every region, the chrome page.
    pub fn hit_test(&self, x: f32, y: f32) -> Hit {
        if let Some(edge) = self.resize_edge(x, y) {
            return Hit::Resize(edge);
        }
        let content = self.content_rect();
        let (css_x, css_y) = (x / self.scale, y / self.scale);
        let regions = self.regions.as_ref().map_or(&[][..], |r| &r.regions);
        for (region, rect) in regions.iter().rev() {
            if !rect.contains(css_x, css_y) {
                continue;
            }
            match region {
                Region::Content if content.contains(x, y) => {
                    return Hit::Content {
                        x: x - content.x as f32,
                        y: y - content.y as f32,
                    };
                }
                Region::Content => {}
                Region::Drag => return Hit::Drag,
                Region::Chrome => return Hit::Chrome,
                Region::Button | Region::Maximize => return Hit::Button,
            }
        }
        if self.regions.is_none() && content.contains(x, y) {
            return Hit::Content {
                x: x - content.x as f32,
                y: y - content.y as f32,
            };
        }
        Hit::Chrome
    }

    /// Left, top, right, bottom distances of the content region to the
    /// edges of the viewport it was measured in, in CSS pixels.
    fn content_insets(&self) -> Option<(f32, f32, f32, f32)> {
        let Some(regions) = self.regions.as_ref() else {
            return self.default_insets;
        };
        let (_, rect) = regions
            .regions
            .iter()
            .rev()
            .find(|(region, _)| *region == Region::Content)?;
        let (width, height) = regions.viewport;
        Some((
            rect.x.max(0.0),
            rect.y.max(0.0),
            (width - rect.x - rect.width).max(0.0),
            (height - rect.y - rect.height).max(0.0),
        ))
    }

    fn resize_edge(&self, x: f32, y: f32) -> Option<ResizeEdge> {
        if self.maximized {
            return None;
        }
        let (width, height) = (self.size.0 as f32, self.size.1 as f32);
        if x < 0.0 || y < 0.0 || x >= width || y >= height {
            return None;
        }
        let border = RESIZE_BORDER * self.scale;
        let corner = RESIZE_CORNER * self.scale;
        let (left, right) = (x < border, x >= width - border);
        let (top, bottom) = (y < border, y >= height - border);
        if !(left || right || top || bottom) {
            return None;
        }
        let (near_left, near_right) = (x < corner, x >= width - corner);
        let (near_top, near_bottom) = (y < corner, y >= height - corner);
        Some(if (top && near_left) || (left && near_top) {
            ResizeEdge::NorthWest
        } else if (top && near_right) || (right && near_top) {
            ResizeEdge::NorthEast
        } else if (bottom && near_left) || (left && near_bottom) {
            ResizeEdge::SouthWest
        } else if (bottom && near_right) || (right && near_bottom) {
            ResizeEdge::SouthEast
        } else if top {
            ResizeEdge::North
        } else if bottom {
            ResizeEdge::South
        } else if left {
            ResizeEdge::West
        } else {
            ResizeEdge::East
        })
    }
}

fn positive(scale: f32) -> f32 {
    if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A 1000 × 600 CSS px window: a title bar that drags, with back, the
    /// address field and three window buttons (maximize has its own
    /// region); a sidebar that drags, with a tab in it; the content card at
    /// (248, 48) to (992, 592).
    const REPORT: &str = "1000 600;\
        drag 0 0 1000 48;\
        button 8 8 32 32;\
        chrome 300 8 400 32;\
        button 872 8 40 32;\
        maximize 912 8 40 32;\
        button 952 8 40 32;\
        drag 0 48 240 552;\
        chrome 8 56 224 36;\
        content 248 48 744 544";

    fn frame(scale: f32) -> Frame {
        let size = ((1000.0 * scale) as u32, (600.0 * scale) as u32);
        let mut frame = Frame::new(size, scale);
        frame.set_regions(HitRegions::parse(REPORT).unwrap());
        frame
    }

    #[test]
    fn regions_need_a_viewport_and_finite_numbers() {
        let drag = |rect| (Region::Drag, rect);
        let regions = HitRegions::new(
            (800.0, 600.0),
            vec![
                drag(Rect::new(0.0, 0.0, 800.0, 40.0)),
                drag(Rect::new(1.0, 2.0, 0.0, 4.0)),
            ],
        )
        .unwrap();
        assert_eq!(regions.viewport(), (800.0, 600.0));
        assert_eq!(regions.regions(), &[drag(Rect::new(0.0, 0.0, 800.0, 40.0))]);
        assert!(HitRegions::new((0.0, 600.0), vec![]).is_none());
        assert!(HitRegions::new((f32::NAN, 600.0), vec![]).is_none());
        let infinite = drag(Rect::new(0.0, f32::INFINITY, 1.0, 1.0));
        assert!(HitRegions::new((800.0, 600.0), vec![infinite]).is_none());
    }

    #[test]
    fn later_regions_sit_on_top() {
        let frame = frame(1.0);
        assert_eq!(frame.hit_test(750.0, 30.0), Hit::Drag);
        assert_eq!(frame.hit_test(20.0, 20.0), Hit::Button);
        assert_eq!(frame.hit_test(400.0, 20.0), Hit::Chrome);
        assert_eq!(frame.hit_test(930.0, 20.0), Hit::Button);
        assert_eq!(frame.hit_test(100.0, 300.0), Hit::Drag);
        assert_eq!(frame.hit_test(100.0, 70.0), Hit::Chrome);
    }

    #[test]
    fn content_points_are_translated_into_the_webview() {
        let frame = frame(1.0);
        assert_eq!(
            frame.content_rect(),
            PixelRect {
                x: 248,
                y: 48,
                width: 744,
                height: 544
            }
        );
        assert_eq!(frame.hit_test(248.0, 48.0), Hit::Content { x: 0.0, y: 0.0 });
        assert_eq!(
            frame.hit_test(600.5, 300.0),
            Hit::Content { x: 352.5, y: 252.0 }
        );
        // The gutter between the card and the window edge is chrome.
        assert_eq!(frame.hit_test(993.0, 300.0), Hit::Chrome);
    }

    #[test]
    fn scale_converts_css_regions_to_physical_pixels() {
        let frame = frame(1.5);
        assert_eq!(
            frame.content_rect(),
            PixelRect {
                x: 372,
                y: 72,
                width: 1116,
                height: 816
            }
        );
        assert_eq!(
            frame.hit_test(372.0 + 10.0, 72.0 + 20.0),
            Hit::Content { x: 10.0, y: 20.0 }
        );
        assert_eq!(
            frame.maximize_rect(),
            Some(Rect::new(1368.0, 12.0, 60.0, 48.0))
        );
        assert_eq!(frame.hit_test(1430.0, 30.0), Hit::Button);
    }

    #[test]
    fn the_content_follows_a_resize_before_the_chrome_reports_again() {
        let mut frame = frame(1.0);
        frame.set_size((1200, 700));
        assert_eq!(
            frame.content_rect(),
            PixelRect {
                x: 248,
                y: 48,
                width: 944,
                height: 644
            }
        );
    }

    #[test]
    fn edges_resize_unless_maximized() {
        let mut frame = frame(1.0);
        assert_eq!(frame.hit_test(500.0, 2.0), Hit::Resize(ResizeEdge::North));
        assert_eq!(frame.hit_test(500.0, 598.0), Hit::Resize(ResizeEdge::South));
        assert_eq!(frame.hit_test(1.0, 300.0), Hit::Resize(ResizeEdge::West));
        assert_eq!(frame.hit_test(999.0, 300.0), Hit::Resize(ResizeEdge::East));
        assert_eq!(
            frame.hit_test(2.0, 10.0),
            Hit::Resize(ResizeEdge::NorthWest)
        );
        assert_eq!(
            frame.hit_test(990.0, 3.0),
            Hit::Resize(ResizeEdge::NorthEast)
        );
        assert_eq!(
            frame.hit_test(5.0, 590.0),
            Hit::Resize(ResizeEdge::SouthWest)
        );
        assert_eq!(
            frame.hit_test(999.0, 599.0),
            Hit::Resize(ResizeEdge::SouthEast)
        );
        frame.set_maximized(true);
        assert_eq!(frame.hit_test(500.0, 2.0), Hit::Drag);
        assert_eq!(
            frame.hit_test(999.0, 1.0),
            Hit::Drag,
            "past the close button's right edge"
        );
        assert_eq!(frame.hit_test(960.0, 9.0), Hit::Button);
    }

    #[test]
    fn without_a_report_the_content_fills_the_window() {
        let frame = Frame::new((800, 600), 1.0);
        assert_eq!(
            frame.content_rect(),
            PixelRect {
                x: 0,
                y: 0,
                width: 800,
                height: 600
            }
        );
        assert_eq!(
            frame.hit_test(400.0, 300.0),
            Hit::Content { x: 400.0, y: 300.0 }
        );
        assert_eq!(frame.maximize_rect(), None);
    }

    #[test]
    fn until_the_report_the_content_sits_in_the_default_card() {
        let frame = Frame::new((2000, 1200), 2.0).with_default_insets(FRAME_INSETS);
        assert_eq!(
            frame.content_rect(),
            PixelRect {
                x: 480,
                y: 96,
                width: 1504,
                height: 1088
            }
        );
        assert_eq!(
            frame.hit_test(500.0, 100.0),
            Hit::Content { x: 20.0, y: 4.0 }
        );
        assert_eq!(frame.hit_test(100.0, 100.0), Hit::Chrome);
    }

    #[test]
    fn a_content_region_larger_than_the_window_is_clamped() {
        let mut frame = Frame::new((100, 100), 1.0);
        frame.set_regions(HitRegions::parse("100 100;content -10 -10 300 300").unwrap());
        assert_eq!(
            frame.content_rect(),
            PixelRect {
                x: 0,
                y: 0,
                width: 100,
                height: 100
            }
        );
        frame.set_size((10, 10));
        let rect = frame.content_rect();
        assert!(rect.width >= 1 && rect.height >= 1);
    }
}
