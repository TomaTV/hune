//! The interface pages, embedded in the binary and served under `hune://chrome/`.

/// A file of the interface.
#[derive(Clone, Copy, Debug)]
pub struct Asset {
    pub bytes: &'static [u8],
    pub mime: &'static str,
}

const ASSETS: &[(&str, Asset)] = &[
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
        let page = get("/spike.html").unwrap();
        assert!(page.mime.starts_with("text/html"));
        assert!(page.bytes.starts_with(b"<!doctype html>"));
        assert_eq!(get("fonts/RedHatDisplay.ttf").unwrap().mime, "font/ttf");
    }

    #[test]
    fn unknown_paths_are_not_found() {
        assert!(get("/").is_none());
        assert!(get("/../Cargo.toml").is_none());
        assert!(get("/SPIKE.HTML").is_none());
    }
}
