//! The interface pages, embedded in the binary and served under `hune://chrome/`.

/// A file of the interface.
#[derive(Clone, Copy, Debug)]
pub struct Asset {
    pub bytes: &'static [u8],
    pub mime: &'static str,
}

const ASSETS: &[(&str, Asset)] = &[
    (
        "window.html",
        Asset {
            bytes: include_bytes!("../ui/window.html"),
            mime: "text/html; charset=utf-8",
        },
    ),
    (
        "window.js",
        Asset {
            bytes: include_bytes!("../ui/window.js"),
            mime: "text/javascript; charset=utf-8",
        },
    ),
    (
        "spike.html",
        Asset {
            bytes: include_bytes!("../ui/spike.html"),
            mime: "text/html; charset=utf-8",
        },
    ),
    (
        "fonts/RedHatDisplay.ttf",
        Asset {
            bytes: include_bytes!("../ui/fonts/RedHatDisplay.ttf"),
            mime: "font/ttf",
        },
    ),
];

/// Looks up a file by its path under `hune://chrome/` (`/spike.html`).
pub fn get(path: &str) -> Option<Asset> {
    let path = path.strip_prefix('/').unwrap_or(path);
    ASSETS
        .iter()
        .find(|(name, _)| *name == path)
        .map(|(_, asset)| *asset)
}

#[cfg(test)]
mod tests {
    use super::get;

    #[test]
    fn serves_known_files() {
        for path in ["/window.html", "/spike.html"] {
            let page = get(path).unwrap();
            assert!(page.mime.starts_with("text/html"));
            assert!(page.bytes.starts_with(b"<!doctype html>"));
        }
        assert_eq!(get("fonts/RedHatDisplay.ttf").unwrap().mime, "font/ttf");
    }

    #[test]
    fn hit_regions_of_the_window_page_are_known_to_hune() {
        let page = std::str::from_utf8(get("/window.html").unwrap().bytes).unwrap();
        let names: Vec<&str> = page
            .split("data-hit=\"")
            .skip(1)
            .filter_map(|rest| rest.split('"').next())
            .collect();
        assert!(names.len() >= 8, "{names:?}");
        for name in names {
            assert!(
                hune_core::frame::Region::from_name(name).is_some(),
                "unknown data-hit {name:?}"
            );
        }
        for needed in ["content", "drag", "button", "maximize"] {
            assert!(page.contains(&format!("data-hit=\"{needed}\"")));
        }
    }

    #[test]
    fn buttons_send_commands_hune_knows() {
        let page = std::str::from_utf8(get("/window.html").unwrap().bytes).unwrap();
        let commands: Vec<&str> = page
            .split("data-command=\"")
            .skip(1)
            .filter_map(|rest| rest.split('"').next())
            .collect();
        assert_eq!(
            commands,
            [
                // The crashed page's Reload.
                "reload",
                "new-tab",
                "toggle-compact",
                "back",
                "forward",
                "reload",
                "stop",
                "minimize",
                "toggle-maximize",
                "close"
            ]
        );
        for command in commands {
            let parsed = hune_core::ipc::parse("POST", &format!("/v1/{command}"), None);
            assert!(parsed.is_ok(), "{command}: {parsed:?}");
        }
    }

    /// "New tab" heads the sidebar, above the tab list and its "Today"
    /// label.
    #[test]
    fn new_tab_is_the_first_control_of_the_sidebar() {
        let page = std::str::from_utf8(get("/window.html").unwrap().bytes).unwrap();
        let side = &page[page.find("<aside").unwrap()..];
        let first = side.find("<button").unwrap();
        let tag = &side[first..first + side[first..].find('>').unwrap()];
        assert!(tag.contains("data-command=\"new-tab\""), "{tag}");
        assert!(first < side.find("Today").unwrap());
        assert!(first < side.find("id=\"tab-list\"").unwrap());
    }

    /// The chrome's `--bg`, day then night, is the one of `.da/tokens.css`
    /// (the window's colour before the chrome paints follows it too).
    #[test]
    fn background_tokens_match_the_design() {
        let backgrounds = |text: &str| -> Vec<String> {
            text.lines()
                .filter_map(|line| line.trim().strip_prefix("--bg: #"))
                .map(|rest| rest[..6].to_ascii_uppercase())
                .collect()
        };
        let page = std::str::from_utf8(get("/window.html").unwrap().bytes).unwrap();
        let tokens = backgrounds(include_str!("../../../.da/tokens.css"));
        assert_eq!(backgrounds(page), tokens[..2]);
    }

    /// The pages are served with a CSP that refuses inline scripts and
    /// event handler attributes: keep the code in `.js` files.
    #[test]
    fn pages_have_no_inline_script() {
        for path in ["/window.html", "/spike.html"] {
            let page = std::str::from_utf8(get(path).unwrap().bytes)
                .unwrap()
                .to_ascii_lowercase();
            for (i, _) in page.match_indices("<script") {
                let tag = &page[i..i + page[i..].find('>').unwrap()];
                assert!(tag.contains(" src="), "{path}: inline <script>");
            }
            for handler in [" onclick=", " onload=", " onerror=", "javascript:"] {
                assert!(!page.contains(handler), "{path}: {handler}");
            }
        }
    }

    #[test]
    fn unknown_paths_are_not_found() {
        assert!(get("/").is_none());
        assert!(get("/../Cargo.toml").is_none());
        assert!(get("/SPIKE.HTML").is_none());
    }
}
