//! Site compatibility on top of Servo's defaults: the user agent, the web
//! platform features Hune turns on, and what content tabs get injected
//! (docs/research/15-site-compatibility.md and 16-servo-everywhere.md).

use std::rc::Rc;

use servo::user_contents::UserStyleSheet;
use servo::{Preferences, Servo, UserContentManager, UserScript};
use url::Url;

/// The Firefox version Servo 0.8.0 claims in its own user agent
/// (`servo-config` `prefs.rs`, `UserAgentPlatform::to_user_agent_string`):
/// the SpiderMonkey version it embeds. A test checks it on each upgrade.
const FIREFOX_VERSION: &str = "153.0";

/// A Firefox user agent for Windows with Hune's own product token at the
/// end. Servo's (`… x86_64; rv:153.0) Servo/0.8.0 Firefox/153.0`) lacks
/// `Gecko/20100101` and says `x86_64` where Firefox says `x64`, which naive
/// sniffers reject (docs/research/16-servo-everywhere.md, 4.2).
pub(crate) fn user_agent() -> String {
    format!(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:{FIREFOX_VERSION}) Gecko/20100101 Firefox/{FIREFOX_VERSION} Hune/{}",
        env!("CARGO_PKG_VERSION")
    )
}

/// Turns on the web platform features servoshell turns on with
/// `--enable-experimental-web-platform-features` in Servo 0.8.0
/// (`ports/servoshell/prefs.rs`, `EXPERIMENTAL_PREFS`), minus those that need
/// a permission prompt Hune does not have yet or are not built in:
/// - `dom_async_clipboard_enabled`: `navigator.clipboard.readText()` has no
///   permission check in 0.8.0, so any page could read the clipboard;
/// - `dom_notification_enabled`, `dom_navigator_protocol_handlers_enabled`:
///   need a prompt;
/// - `dom_webgpu_enabled`: Hune does not build Servo's `webgpu` feature.
///
/// Plus `dom_adoptedstylesheet_enabled`, which servoshell leaves off: GitHub's
/// web components (its file list) need `adoptedStyleSheets`.
///
/// Without them, sites that call `IntersectionObserver`, `indexedDB` or
/// `document.fonts` without a feature check break (GitHub's file list,
/// Notion, Figma, Spotify's catalogue).
pub(crate) fn enable_web_platform_features(preferences: &mut Preferences) {
    preferences.dom_adoptedstylesheet_enabled = true;
    preferences.dom_exec_command_enabled = true;
    preferences.dom_fontface_enabled = true;
    preferences.dom_indexeddb_enabled = true;
    preferences.dom_intersection_observer_enabled = true;
    preferences.dom_offscreen_canvas_enabled = true;
    // Queries only: requests without a delegate answer are denied.
    preferences.dom_permissions_enabled = true;
    preferences.dom_sanitizer_enabled = true;
    // `navigator.storage.persist()` asks for a permission: denied.
    preferences.dom_storage_manager_api_enabled = true;
    preferences.dom_webgl2_enabled = true;
    preferences.layout_css_backdrop_filter_enabled = true;
    preferences.layout_css_columns_enabled = true;
    preferences.layout_css_container_queries_enabled = true;
    preferences.layout_css_ellipse_corners_enabled = true;
    preferences.layout_css_font_variations_enabled = true;
}

/// Pages that declare no `color-scheme` stay light, as in Chrome and Firefox.
/// Servo resolves `normal` to the preferred scheme, so at night such pages
/// got light text on Hune's white underlay. A user-origin rule loses to any
/// `color-scheme` the page sets, so sites with a dark mode still go dark.
const COLOR_SCHEME_CSS: &str = ":root { color-scheme: light }";

/// Copies the computed colour onto inline `<svg>` icons (`svg-color.js`).
const SVG_COLOR_JS: &str = include_str!("svg-color.js");

/// The stylesheet and scripts every content tab gets; never the chrome.
pub(crate) fn content_manager(servo: &Servo, svg_color: bool) -> Rc<UserContentManager> {
    let manager = UserContentManager::new(servo);
    let url = Url::parse("hune://compat/color-scheme.css").expect("a valid URL");
    manager.add_stylesheet(Rc::new(UserStyleSheet::new(COLOR_SCHEME_CSS.into(), url)));
    if svg_color {
        manager.add_script(Rc::new(UserScript::new(SVG_COLOR_JS.into(), None)));
    }
    Rc::new(manager)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_user_agent_follows_servos_firefox_version() {
        let servo = servo::UserAgentPlatform::Desktop.to_user_agent_string();
        assert!(servo.contains(&format!("rv:{FIREFOX_VERSION})")), "{servo}");
        assert!(
            servo.ends_with(&format!("Firefox/{FIREFOX_VERSION}")),
            "{servo}"
        );
        let ua = user_agent();
        assert!(ua.starts_with("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:"));
        assert!(ua.contains(" Gecko/20100101 Firefox/"));
        assert!(ua.ends_with(&format!(" Hune/{}", env!("CARGO_PKG_VERSION"))));
    }
}
