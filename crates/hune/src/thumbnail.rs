//! Encodes the switcher's thumbnails: RGBA from the GPU to a small JPEG,
//! and to the `data:` URL the chrome shows. In memory only.

use base64::Engine as _;
use hune_core::switcher::MAX_THUMBNAIL_BYTES;
use image::ExtendedColorType;
use image::codecs::jpeg::JpegEncoder;

/// JPEG qualities tried in turn until the image fits
/// [`MAX_THUMBNAIL_BYTES`].
const QUALITIES: [u8; 3] = [72, 55, 40];

/// `rgba` (premultiplied, as WebRender draws it) over white, as a JPEG of
/// at most [`MAX_THUMBNAIL_BYTES`]. `None` if it does not fit.
pub fn encode(rgba: &[u8], width: u32, height: u32) -> Option<Vec<u8>> {
    let rgb: Vec<u8> = rgba
        .as_chunks::<4>()
        .0
        .iter()
        .flat_map(|pixel| {
            // Premultiplied over white: c + (1 - a).
            let under = 255 - pixel[3];
            [
                pixel[0].saturating_add(under),
                pixel[1].saturating_add(under),
                pixel[2].saturating_add(under),
            ]
        })
        .collect();
    QUALITIES.into_iter().find_map(|quality| {
        let mut jpeg = Vec::with_capacity(MAX_THUMBNAIL_BYTES);
        JpegEncoder::new_with_quality(&mut jpeg, quality)
            .encode(&rgb, width, height, ExtendedColorType::Rgb8)
            .ok()?;
        (jpeg.len() <= MAX_THUMBNAIL_BYTES).then_some(jpeg)
    })
}

/// `data:image/jpeg;base64,…`.
pub fn data_url(jpeg: &[u8]) -> String {
    format!(
        "data:image/jpeg;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(jpeg)
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use hune_core::switcher::THUMBNAIL_SIZE;

    /// Random grey levels where `ink(x, y)`, white elsewhere, opaque.
    fn image(ink: impl Fn(u32, u32) -> bool) -> Vec<u8> {
        let (width, height) = THUMBNAIL_SIZE;
        let mut seed = 0x2545_f491_u32;
        let mut rgba = Vec::new();
        for y in 0..height {
            for x in 0..width {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                let level = if ink(x, y) { (seed >> 24) as u8 } else { 255 };
                rgba.extend([level, level, level, 255]);
            }
        }
        rgba
    }

    #[test]
    fn a_busy_thumbnail_fits_the_budget() {
        let (width, height) = THUMBNAIL_SIZE;
        // A dense page: a line of random "text" every other pair of rows.
        let page = image(|_, y| y % 4 < 2);
        let jpeg = encode(&page, width, height).expect("a dense page fits");
        assert!(jpeg.len() <= MAX_THUMBNAIL_BYTES, "{}", jpeg.len());
        // Pure noise, harder than any page, does not fit: no thumbnail
        // rather than one over the budget.
        assert_eq!(encode(&image(|_, _| true), width, height), None);
        // A plain page is small.
        let white = vec![255u8; (width * height * 4) as usize];
        let jpeg = encode(&white, width, height).unwrap();
        assert!(jpeg.len() < 4 * 1024, "{}", jpeg.len());
        assert!(data_url(&jpeg).starts_with("data:image/jpeg;base64,/9j/"));
    }

    #[test]
    fn transparent_pixels_are_white() {
        let jpeg = encode(&[0, 0, 0, 0].repeat(64), 8, 8).unwrap();
        let image = image::load_from_memory(&jpeg).unwrap().to_rgb8();
        assert!(image.pixels().all(|p| p.0.iter().all(|c| *c > 245)));
    }
}
