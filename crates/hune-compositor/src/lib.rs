//! Draws the surfaces of the window in order: an opaque underlay, then each
//! surface texture (content, then chrome) with alpha blending. GL only, no
//! Servo: the textures may come from any engine sharing the GL context.

// glow's GL calls are foreign functions, all `unsafe`. They stay in this crate.
#![allow(unsafe_code)]

use std::sync::Arc;

use glow::HasContext;

/// `--bg` of `.da/tokens.css` by day (`#FBF6EE`), as the underlay's
/// colour: what shows where no surface has painted yet.
pub const DAY_BG: [f32; 4] = rgb(0xFB, 0xF6, 0xEE);
/// `--bg` of `.da/tokens.css` by night (`#0E0C11`).
pub const NIGHT_BG: [f32; 4] = rgb(0x0E, 0x0C, 0x11);

const fn rgb(r: u8, g: u8, b: u8) -> [f32; 4] {
    [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0, 1.0]
}

/// How the colour channels of a texture relate to its alpha.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Alpha {
    /// Colour already multiplied by alpha (WebRender's output).
    Premultiplied,
    /// Colour independent of alpha.
    Straight,
}

/// A texture to draw, its top-left corner placed at `origin` in window pixels
/// (y down). Drawn at its own size: never stretched.
#[derive(Clone, Copy, Debug)]
pub struct Layer {
    /// GL texture name, in the compositor's GL context.
    pub texture: u32,
    pub size: (u32, u32),
    pub origin: (i32, i32),
    pub alpha: Alpha,
}

pub struct Compositor {
    gl: Arc<glow::Context>,
    program: glow::Program,
    vertex_array: glow::VertexArray,
    rect: Option<glow::UniformLocation>,
    viewport: Option<glow::UniformLocation>,
}

const VERTEX_SHADER: &str = r"#version 300 es
uniform vec4 u_rect;
uniform vec2 u_viewport;
out vec2 v_uv;
void main() {
    vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
    v_uv = corner;
    vec2 position = u_rect.xy + corner * u_rect.zw;
    gl_Position = vec4(position / u_viewport * 2.0 - 1.0, 0.0, 1.0);
}
";

const FRAGMENT_SHADER: &str = r"#version 300 es
precision mediump float;
uniform sampler2D u_texture;
in vec2 v_uv;
out vec4 o_color;
void main() {
    o_color = texture(u_texture, v_uv);
}
";

impl Compositor {
    /// Compiles the compositor's shaders. The GL context must be current.
    pub fn new(gl: Arc<glow::Context>) -> Result<Self, String> {
        unsafe {
            let program = gl.create_program()?;
            let mut shaders = Vec::new();
            for (kind, source) in [
                (glow::VERTEX_SHADER, VERTEX_SHADER),
                (glow::FRAGMENT_SHADER, FRAGMENT_SHADER),
            ] {
                let shader = gl.create_shader(kind)?;
                gl.shader_source(shader, source);
                gl.compile_shader(shader);
                if !gl.get_shader_compile_status(shader) {
                    let log = gl.get_shader_info_log(shader);
                    gl.delete_shader(shader);
                    gl.delete_program(program);
                    return Err(format!("compositor shader: {log}"));
                }
                gl.attach_shader(program, shader);
                shaders.push(shader);
            }
            gl.link_program(program);
            for shader in shaders {
                gl.detach_shader(program, shader);
                gl.delete_shader(shader);
            }
            if !gl.get_program_link_status(program) {
                let log = gl.get_program_info_log(program);
                gl.delete_program(program);
                return Err(format!("compositor program: {log}"));
            }
            let vertex_array = gl.create_vertex_array()?;
            let rect = gl.get_uniform_location(program, "u_rect");
            let viewport = gl.get_uniform_location(program, "u_viewport");
            gl.use_program(Some(program));
            gl.uniform_1_i32(gl.get_uniform_location(program, "u_texture").as_ref(), 0);
            gl.use_program(None);
            Ok(Self {
                gl,
                program,
                vertex_array,
                rect,
                viewport,
            })
        }
    }

    /// Draws into the currently bound framebuffer of `size` pixels: clears it
    /// to `underlay` (opaque, straight RGBA), then draws `layers` in order.
    /// The GL state it changes is restored before it returns.
    pub fn draw(&self, size: (u32, u32), underlay: [f32; 4], layers: &[Layer]) {
        let gl = &self.gl;
        let saved = SavedState::save(gl);
        unsafe {
            gl.viewport(0, 0, size.0 as i32, size.1 as i32);
            gl.disable(glow::SCISSOR_TEST);
            gl.disable(glow::DEPTH_TEST);
            gl.disable(glow::STENCIL_TEST);
            gl.disable(glow::CULL_FACE);
            gl.color_mask(true, true, true, true);
            gl.clear_color(underlay[0], underlay[1], underlay[2], underlay[3]);
            gl.clear(glow::COLOR_BUFFER_BIT);

            gl.use_program(Some(self.program));
            gl.bind_vertex_array(Some(self.vertex_array));
            gl.uniform_2_f32(self.viewport.as_ref(), size.0 as f32, size.1 as f32);
            gl.active_texture(glow::TEXTURE0);
            gl.enable(glow::BLEND);
            gl.blend_equation(glow::FUNC_ADD);
            for layer in layers {
                let Some(texture) = std::num::NonZeroU32::new(layer.texture) else {
                    continue;
                };
                let (source, destination) = blend_factors(layer.alpha);
                // Colour as given; alpha accumulates as "over" so the result stays opaque.
                gl.blend_func_separate(source, destination, glow::ONE, glow::ONE_MINUS_SRC_ALPHA);
                let [x, y, w, h] = gl_rect(size.1, layer);
                gl.uniform_4_f32(self.rect.as_ref(), x, y, w, h);
                gl.bind_texture(glow::TEXTURE_2D, Some(glow::NativeTexture(texture)));
                gl.draw_arrays(glow::TRIANGLE_STRIP, 0, 4);
            }
        }
        saved.restore(gl);
    }

    /// A small copy of `texture` (`size` pixels, rows bottom up), for the
    /// tab switcher: the top of the image the page last painted (`painted`
    /// pixels at the texture's top left: smaller than `size` just after a
    /// resize), cropped to the aspect ratio of `out` and scaled down to it
    /// on the GPU (linear blits, halving the size until twice `out`, so
    /// every source pixel counts), then read back. Returns RGBA rows, top
    /// first; `None` if GL failed. The GL state it changes is restored.
    pub fn thumbnail(
        &self,
        texture: u32,
        size: (u32, u32),
        painted: (u32, u32),
        out: (u32, u32),
    ) -> Option<Vec<u8>> {
        let texture = std::num::NonZeroU32::new(texture).map(glow::NativeTexture)?;
        let painted = (painted.0.min(size.0), painted.1.min(size.1));
        let mut passes = downscale_passes(painted, out)?;
        // The painted image sits at the top of the texture.
        passes[0].0.1 += size.1 - painted.1;
        let gl = &self.gl;
        unsafe {
            let read = gl.get_parameter_framebuffer(glow::READ_FRAMEBUFFER_BINDING);
            let draw = gl.get_parameter_framebuffer(glow::DRAW_FRAMEBUFFER_BINDING);
            let active_texture = gl.get_parameter_i32(glow::ACTIVE_TEXTURE) as u32;
            gl.active_texture(glow::TEXTURE0);
            let bound = gl.get_parameter_texture(glow::TEXTURE_BINDING_2D);
            let scissor = gl.is_enabled(glow::SCISSOR_TEST);
            let restore = || {
                gl.bind_framebuffer(glow::READ_FRAMEBUFFER, read);
                gl.bind_framebuffer(glow::DRAW_FRAMEBUFFER, draw);
                gl.bind_texture(glow::TEXTURE_2D, bound);
                gl.active_texture(active_texture);
                if scissor {
                    gl.enable(glow::SCISSOR_TEST);
                }
            };
            gl.disable(glow::SCISSOR_TEST);
            while gl.get_error() != glow::NO_ERROR {}

            let Ok(source) = gl.create_framebuffer() else {
                restore();
                return None;
            };
            gl.bind_framebuffer(glow::READ_FRAMEBUFFER, Some(source));
            gl.framebuffer_texture_2d(
                glow::READ_FRAMEBUFFER,
                glow::COLOR_ATTACHMENT0,
                glow::TEXTURE_2D,
                Some(texture),
                0,
            );
            let mut targets = Vec::new();
            let mut from = passes[0].0;
            for &(_, to) in &passes {
                let Some(target) = Target::new(gl, to.2 as i32, to.3 as i32) else {
                    break;
                };
                gl.bind_framebuffer(glow::DRAW_FRAMEBUFFER, Some(target.framebuffer));
                gl.blit_framebuffer(
                    from.0 as i32,
                    from.1 as i32,
                    (from.0 + from.2) as i32,
                    (from.1 + from.3) as i32,
                    0,
                    0,
                    to.2 as i32,
                    to.3 as i32,
                    glow::COLOR_BUFFER_BIT,
                    glow::LINEAR,
                );
                gl.bind_framebuffer(glow::READ_FRAMEBUFFER, Some(target.framebuffer));
                from = to;
                targets.push(target);
            }
            let mut pixels = vec![0u8; out.0 as usize * out.1 as usize * 4];
            let complete = targets.len() == passes.len();
            if complete {
                gl.read_pixels(
                    0,
                    0,
                    out.0 as i32,
                    out.1 as i32,
                    glow::RGBA,
                    glow::UNSIGNED_BYTE,
                    glow::PixelPackData::Slice(Some(&mut pixels)),
                );
            }
            let ok = complete && gl.get_error() == glow::NO_ERROR;

            for target in targets {
                target.delete(gl);
            }
            gl.delete_framebuffer(source);
            restore();
            if !ok {
                return None;
            }
            flip_rows(&mut pixels, out.0 as usize * 4);
            Some(pixels)
        }
    }

    /// Waits until the GPU has finished every command sent so far. For
    /// measurements only.
    pub fn finish(&self) {
        unsafe { self.gl.finish() }
    }
}

/// The GL state [`Compositor::draw`] changes. The context is shared with
/// Servo's painters and WebGL: WebRender resets most of its state at the start
/// of each frame, but nothing guarantees every user of the context does, so
/// the compositor leaves the context as it found it. A dozen `glGet` calls,
/// answered from ANGLE's client-side state.
struct SavedState {
    viewport: [i32; 4],
    program: Option<glow::Program>,
    vertex_array: Option<glow::VertexArray>,
    active_texture: u32,
    texture_unit_0: Option<glow::Texture>,
    capabilities: [(u32, bool); 5],
    blend_func: [u32; 4],
    blend_equation: [u32; 2],
    color_mask: [i32; 4],
    clear_color: [f32; 4],
}

const CAPABILITIES: [u32; 5] = [
    glow::SCISSOR_TEST,
    glow::DEPTH_TEST,
    glow::STENCIL_TEST,
    glow::CULL_FACE,
    glow::BLEND,
];

impl SavedState {
    fn save(gl: &glow::Context) -> Self {
        unsafe {
            let mut viewport = [0; 4];
            gl.get_parameter_i32_slice(glow::VIEWPORT, &mut viewport);
            let mut color_mask = [1; 4];
            gl.get_parameter_i32_slice(glow::COLOR_WRITEMASK, &mut color_mask);
            let mut clear_color = [0.0; 4];
            gl.get_parameter_f32_slice(glow::COLOR_CLEAR_VALUE, &mut clear_color);
            let active_texture = gl.get_parameter_i32(glow::ACTIVE_TEXTURE) as u32;
            gl.active_texture(glow::TEXTURE0);
            let texture_unit_0 = gl.get_parameter_texture(glow::TEXTURE_BINDING_2D);
            let parameter = |name| gl.get_parameter_i32(name) as u32;
            Self {
                viewport,
                program: gl.get_parameter_program(glow::CURRENT_PROGRAM),
                vertex_array: gl.get_parameter_vertex_array(glow::VERTEX_ARRAY_BINDING),
                active_texture,
                texture_unit_0,
                capabilities: CAPABILITIES
                    .map(|capability| (capability, gl.is_enabled(capability))),
                blend_func: [
                    parameter(glow::BLEND_SRC_RGB),
                    parameter(glow::BLEND_DST_RGB),
                    parameter(glow::BLEND_SRC_ALPHA),
                    parameter(glow::BLEND_DST_ALPHA),
                ],
                blend_equation: [
                    parameter(glow::BLEND_EQUATION_RGB),
                    parameter(glow::BLEND_EQUATION_ALPHA),
                ],
                color_mask,
                clear_color,
            }
        }
    }

    fn restore(&self, gl: &glow::Context) {
        unsafe {
            let [x, y, width, height] = self.viewport;
            gl.viewport(x, y, width, height);
            gl.use_program(self.program);
            gl.bind_vertex_array(self.vertex_array);
            gl.active_texture(glow::TEXTURE0);
            gl.bind_texture(glow::TEXTURE_2D, self.texture_unit_0);
            gl.active_texture(self.active_texture);
            for (capability, enabled) in self.capabilities {
                if enabled {
                    gl.enable(capability);
                } else {
                    gl.disable(capability);
                }
            }
            let [src_rgb, dst_rgb, src_alpha, dst_alpha] = self.blend_func;
            gl.blend_func_separate(src_rgb, dst_rgb, src_alpha, dst_alpha);
            let [rgb, alpha] = self.blend_equation;
            gl.blend_equation_separate(rgb, alpha);
            let [r, g, b, a] = self.color_mask.map(|channel| channel != 0);
            gl.color_mask(r, g, b, a);
            let [r, g, b, a] = self.clear_color;
            gl.clear_color(r, g, b, a);
        }
    }
}

impl Drop for Compositor {
    fn drop(&mut self) {
        unsafe {
            self.gl.delete_vertex_array(self.vertex_array);
            self.gl.delete_program(self.program);
        }
    }
}

/// A colour texture and its framebuffer, for one pass of
/// [`Compositor::thumbnail`].
struct Target {
    framebuffer: glow::Framebuffer,
    texture: glow::Texture,
}

impl Target {
    /// Leaves the new framebuffer bound for drawing.
    unsafe fn new(gl: &glow::Context, width: i32, height: i32) -> Option<Self> {
        unsafe {
            let texture = gl.create_texture().ok()?;
            gl.bind_texture(glow::TEXTURE_2D, Some(texture));
            gl.tex_storage_2d(glow::TEXTURE_2D, 1, glow::RGBA8, width, height);
            let Ok(framebuffer) = gl.create_framebuffer() else {
                gl.delete_texture(texture);
                return None;
            };
            gl.bind_framebuffer(glow::DRAW_FRAMEBUFFER, Some(framebuffer));
            gl.framebuffer_texture_2d(
                glow::DRAW_FRAMEBUFFER,
                glow::COLOR_ATTACHMENT0,
                glow::TEXTURE_2D,
                Some(texture),
                0,
            );
            Some(Self {
                framebuffer,
                texture,
            })
        }
    }

    unsafe fn delete(self, gl: &glow::Context) {
        unsafe {
            gl.delete_framebuffer(self.framebuffer);
            gl.delete_texture(self.texture);
        }
    }
}

/// A rectangle in GL pixels: x, y (from the bottom), width, height.
type Pixels = (u32, u32, u32, u32);

/// The blits of a thumbnail of a `size` image at `out`: each pass's source
/// and target rectangles. The first source is the top of the image,
/// centred, at the aspect ratio of `out`. Each pass halves the size until
/// it is at most twice `out`; the last one lands on `out`. `None` for an
/// empty size.
fn downscale_passes(size: (u32, u32), out: (u32, u32)) -> Option<Vec<(Pixels, Pixels)>> {
    let (width, height) = size;
    let (out_width, out_height) = out;
    if width == 0 || height == 0 || out_width == 0 || out_height == 0 {
        return None;
    }
    let wide = u64::from(width) * u64::from(out_height) > u64::from(height) * u64::from(out_width);
    let (crop_width, crop_height) = if wide {
        let w = u64::from(height) * u64::from(out_width) / u64::from(out_height);
        (w.max(1) as u32, height)
    } else {
        let h = u64::from(width) * u64::from(out_height) / u64::from(out_width);
        (width, h.max(1) as u32)
    };
    // Rows go bottom up: the top of the image is at the highest y.
    let mut from = (
        (width - crop_width) / 2,
        height - crop_height,
        crop_width,
        crop_height,
    );
    let mut passes = Vec::new();
    loop {
        let to = if from.2 > out_width * 2 && from.3 > out_height * 2 {
            (0, 0, from.2 / 2, from.3 / 2)
        } else {
            (0, 0, out_width, out_height)
        };
        passes.push((from, to));
        if (to.2, to.3) == out {
            return Some(passes);
        }
        from = to;
    }
}

/// Reverses the order of the rows of `pixels` (GL reads bottom up).
fn flip_rows(pixels: &mut [u8], stride: usize) {
    let rows = pixels.len() / stride;
    for y in 0..rows / 2 {
        let (top, bottom) = pixels.split_at_mut((rows - y - 1) * stride);
        top[y * stride..(y + 1) * stride].swap_with_slice(&mut bottom[..stride]);
    }
}

/// `GL_RENDERER` of the current context: which GPU (and, through ANGLE, which
/// Direct3D adapter) renders.
pub fn renderer(gl: &glow::Context) -> String {
    unsafe { gl.get_parameter_string(glow::RENDERER) }
}

fn blend_factors(alpha: Alpha) -> (u32, u32) {
    match alpha {
        Alpha::Premultiplied => (glow::ONE, glow::ONE_MINUS_SRC_ALPHA),
        Alpha::Straight => (glow::SRC_ALPHA, glow::ONE_MINUS_SRC_ALPHA),
    }
}

/// The layer's rectangle in GL window coordinates (origin bottom left, y up):
/// `[x, y, width, height]`. Texture row 0 is the bottom row of the image, as
/// WebRender draws it, so the texture maps onto it without a flip.
fn gl_rect(framebuffer_height: u32, layer: &Layer) -> [f32; 4] {
    let (width, height) = (layer.size.0 as f32, layer.size.1 as f32);
    let x = layer.origin.0 as f32;
    let y = framebuffer_height as f32 - layer.origin.1 as f32 - height;
    [x, y, width, height]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layer(origin: (i32, i32), size: (u32, u32)) -> Layer {
        Layer {
            texture: 1,
            size,
            origin,
            alpha: Alpha::Premultiplied,
        }
    }

    #[test]
    fn layers_are_anchored_top_left_at_their_own_size() {
        assert_eq!(
            gl_rect(800, &layer((0, 0), (1280, 800))),
            [0.0, 0.0, 1280.0, 800.0]
        );
        // A texture smaller than the window (just after a resize) stays at the top.
        assert_eq!(
            gl_rect(900, &layer((0, 0), (1280, 800))),
            [0.0, 100.0, 1280.0, 800.0]
        );
        assert_eq!(
            gl_rect(800, &layer((264, 56), (100, 50))),
            [264.0, 694.0, 100.0, 50.0]
        );
    }

    /// The `--bg` values of the day block and the night block.
    fn token_backgrounds() -> Vec<[f32; 4]> {
        let tokens = include_str!("../../../.da/tokens.css");
        tokens
            .lines()
            .filter_map(|line| line.trim().strip_prefix("--bg: #")?.strip_suffix(';'))
            .map(|hex| {
                let byte = |at: usize| u8::from_str_radix(&hex[at..at + 2], 16).unwrap();
                rgb(byte(0), byte(2), byte(4))
            })
            .collect()
    }

    #[test]
    fn theme_constants_match_tokens() {
        let backgrounds = token_backgrounds();
        assert_eq!(backgrounds.first(), Some(&DAY_BG));
        assert!(backgrounds.len() >= 2);
        assert!(backgrounds[1..].iter().all(|bg| *bg == NIGHT_BG));
    }

    #[test]
    fn thumbnails_keep_the_top_of_the_page_and_halve_down() {
        // 1032x744 is taller than 240x150: full width, the top 645 rows.
        let passes = downscale_passes((1032, 744), (240, 150)).unwrap();
        assert_eq!(passes[0], ((0, 99, 1032, 645), (0, 0, 516, 322)));
        assert_eq!(passes[1], ((0, 0, 516, 322), (0, 0, 258, 161)));
        assert_eq!(passes[2], ((0, 0, 258, 161), (0, 0, 240, 150)));
        assert_eq!(passes.len(), 3);
        // A wide 4K page: centred, halved twice, then the last pass.
        let passes = downscale_passes((3840, 1200), (240, 150)).unwrap();
        assert_eq!(passes[0].0, (960, 0, 1920, 1200));
        assert_eq!(passes.len(), 3);
        // Already small: one pass.
        assert_eq!(
            downscale_passes((200, 100), (240, 150)).unwrap(),
            vec![((20, 0, 160, 100), (0, 0, 240, 150))]
        );
        assert_eq!(downscale_passes((0, 10), (240, 150)), None);
    }

    #[test]
    fn rows_flip() {
        let mut pixels = vec![1, 1, 2, 2, 3, 3];
        flip_rows(&mut pixels, 2);
        assert_eq!(pixels, vec![3, 3, 2, 2, 1, 1]);
    }

    #[test]
    fn premultiplied_textures_are_not_multiplied_again() {
        assert_eq!(
            blend_factors(Alpha::Premultiplied),
            (glow::ONE, glow::ONE_MINUS_SRC_ALPHA)
        );
        assert_eq!(
            blend_factors(Alpha::Straight),
            (glow::SRC_ALPHA, glow::ONE_MINUS_SRC_ALPHA)
        );
    }
}
