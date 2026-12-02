//! `HuneSurface`: a Servo rendering context that draws a webview into a
//! texture of the window's GL context, for Hune's compositor to sample.
//!
//! Same shape as Servo's `OffscreenRenderingContext` (a framebuffer with an
//! RGBA colour texture and a depth buffer in the parent's context), plus what
//! that type does not give: the texture name, and a resize that keeps the old
//! frame anchored at the top left instead of the bottom left.

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::Arc;

use dpi::PhysicalSize;
use euclid::default::Size2D as UntypedSize2D;
use gleam::gl::{self, Gl};
use servo::{DeviceIntRect, RefreshDriver, RenderingContext, RgbaImage, WindowRenderingContext};
use surfman::{Connection, Surface, SurfaceTexture};

pub(crate) struct HuneSurface {
    parent: Rc<WindowRenderingContext>,
    size: Cell<PhysicalSize<u32>>,
    target: RefCell<Target>,
}

impl HuneSurface {
    /// Creates the framebuffer in `parent`'s GL context, which must be current.
    pub(crate) fn new(parent: Rc<WindowRenderingContext>, size: PhysicalSize<u32>) -> Self {
        let size = at_least_one_pixel(size);
        let target = Target::new(parent.gleam_gl_api(), size);
        Self {
            parent,
            size: Cell::new(size),
            target: RefCell::new(target),
        }
    }

    /// GL name of the colour texture. Changes after a resize.
    pub(crate) fn texture(&self) -> u32 {
        self.target.borrow().texture
    }
}

fn at_least_one_pixel(size: PhysicalSize<u32>) -> PhysicalSize<u32> {
    PhysicalSize::new(size.width.max(1), size.height.max(1))
}

impl RenderingContext for HuneSurface {
    fn prepare_for_rendering(&self) {
        let target = self.target.borrow();
        target
            .gl
            .bind_framebuffer(gl::FRAMEBUFFER, target.framebuffer);
    }

    fn read_to_image(&self, source_rectangle: DeviceIntRect) -> Option<RgbaImage> {
        self.target.borrow().read(source_rectangle)
    }

    fn size(&self) -> PhysicalSize<u32> {
        self.size.get()
    }

    fn resize(&self, size: PhysicalSize<u32>) {
        let size = at_least_one_pixel(size);
        let old_size = self.size.get();
        if size == old_size {
            return;
        }
        let new = Target::new(self.parent.gleam_gl_api(), size);
        let old = std::mem::replace(&mut *self.target.borrow_mut(), new);
        self.size.set(size);
        self.target.borrow().copy_top_left(&old, old_size, size);
    }

    fn present(&self) {}

    fn make_current(&self) -> Result<(), surfman::Error> {
        self.parent.make_current()
    }

    fn gleam_gl_api(&self) -> Rc<dyn Gl> {
        self.parent.gleam_gl_api()
    }

    fn glow_gl_api(&self) -> Arc<glow::Context> {
        self.parent.glow_gl_api()
    }

    fn create_texture(
        &self,
        surface: Surface,
    ) -> Option<(SurfaceTexture, u32, UntypedSize2D<i32>)> {
        self.parent.create_texture(surface)
    }

    fn destroy_texture(&self, surface_texture: SurfaceTexture) -> Option<Surface> {
        self.parent.destroy_texture(surface_texture)
    }

    fn connection(&self) -> Option<Connection> {
        self.parent.connection()
    }

    fn refresh_driver(&self) -> Option<Rc<dyn RefreshDriver>> {
        self.parent.refresh_driver()
    }
}

/// A framebuffer with an RGBA8 colour texture and a 24-bit depth buffer.
struct Target {
    gl: Rc<dyn Gl>,
    framebuffer: u32,
    texture: u32,
    depth: u32,
}

impl Target {
    /// Creates the framebuffer, cleared to transparent, and leaves it bound.
    fn new(gl: Rc<dyn Gl>, size: PhysicalSize<u32>) -> Self {
        let (width, height) = (size.width as i32, size.height as i32);
        let framebuffer = gl.gen_framebuffers(1)[0];
        gl.bind_framebuffer(gl::FRAMEBUFFER, framebuffer);

        let texture = gl.gen_textures(1)[0];
        gl.bind_texture(gl::TEXTURE_2D, texture);
        gl.tex_image_2d(
            gl::TEXTURE_2D,
            0,
            gl::RGBA8 as i32,
            width,
            height,
            0,
            gl::RGBA,
            gl::UNSIGNED_BYTE,
            None,
        );
        // Drawn pixel for pixel: no filtering, no wrapping.
        for (name, value) in [
            (gl::TEXTURE_MIN_FILTER, gl::NEAREST),
            (gl::TEXTURE_MAG_FILTER, gl::NEAREST),
            (gl::TEXTURE_WRAP_S, gl::CLAMP_TO_EDGE),
            (gl::TEXTURE_WRAP_T, gl::CLAMP_TO_EDGE),
        ] {
            gl.tex_parameter_i(gl::TEXTURE_2D, name, value as i32);
        }
        gl.framebuffer_texture_2d(
            gl::FRAMEBUFFER,
            gl::COLOR_ATTACHMENT0,
            gl::TEXTURE_2D,
            texture,
            0,
        );
        gl.bind_texture(gl::TEXTURE_2D, 0);

        let depth = gl.gen_renderbuffers(1)[0];
        gl.bind_renderbuffer(gl::RENDERBUFFER, depth);
        gl.renderbuffer_storage(gl::RENDERBUFFER, gl::DEPTH_COMPONENT24, width, height);
        gl.framebuffer_renderbuffer(
            gl::FRAMEBUFFER,
            gl::DEPTH_ATTACHMENT,
            gl::RENDERBUFFER,
            depth,
        );
        gl.bind_renderbuffer(gl::RENDERBUFFER, 0);

        // An incomplete framebuffer (out of memory, a size past the GPU's
        // limits) draws nothing: the webview stays blank, Hune keeps running.
        let status = gl.check_frame_buffer_status(gl::FRAMEBUFFER);
        if status != gl::FRAMEBUFFER_COMPLETE {
            eprintln!(
                "hune: the surface's framebuffer ({width}x{height}) is incomplete: status {status:#x}"
            );
        }

        // A new texture holds undefined pixels: never show them.
        gl.disable(gl::SCISSOR_TEST);
        gl.clear_color(0.0, 0.0, 0.0, 0.0);
        gl.clear(gl::COLOR_BUFFER_BIT | gl::DEPTH_BUFFER_BIT);

        Self {
            gl,
            framebuffer,
            texture,
            depth,
        }
    }

    /// Copies the top-left corner of `old` into this target, so the last frame
    /// stays in place until Servo paints one at the new size. Rows go bottom
    /// up in GL, hence the offsets.
    fn copy_top_left(&self, old: &Target, old_size: PhysicalSize<u32>, size: PhysicalSize<u32>) {
        let width = old_size.width.min(size.width) as i32;
        let height = old_size.height.min(size.height) as i32;
        let source_y = old_size.height as i32 - height;
        let target_y = size.height as i32 - height;
        let gl = &self.gl;
        gl.bind_framebuffer(gl::READ_FRAMEBUFFER, old.framebuffer);
        gl.bind_framebuffer(gl::DRAW_FRAMEBUFFER, self.framebuffer);
        gl.blit_framebuffer(
            0,
            source_y,
            width,
            source_y + height,
            0,
            target_y,
            width,
            target_y + height,
            gl::COLOR_BUFFER_BIT,
            gl::NEAREST,
        );
        gl.bind_framebuffer(gl::FRAMEBUFFER, self.framebuffer);
    }

    /// Reads `rect` (GL coordinates, origin bottom left) into an image with
    /// its first row at the top.
    fn read(&self, rect: DeviceIntRect) -> Option<RgbaImage> {
        let gl = &self.gl;
        gl.bind_framebuffer(gl::FRAMEBUFFER, self.framebuffer);
        gl.bind_vertex_array(0);
        let (width, height) = (rect.width(), rect.height());
        let mut pixels = gl.read_pixels(
            rect.min.x,
            rect.min.y,
            width,
            height,
            gl::RGBA,
            gl::UNSIGNED_BYTE,
        );
        if gl.get_error() != gl::NO_ERROR {
            return None;
        }
        let stride = width as usize * 4;
        let rows = height as usize;
        for y in 0..rows / 2 {
            let (top, bottom) = pixels.split_at_mut((rows - y - 1) * stride);
            top[y * stride..(y + 1) * stride].swap_with_slice(&mut bottom[..stride]);
        }
        RgbaImage::from_raw(width as u32, height as u32, pixels)
    }
}

impl Drop for Target {
    fn drop(&mut self) {
        self.gl.bind_framebuffer(gl::FRAMEBUFFER, 0);
        self.gl.delete_textures(&[self.texture]);
        self.gl.delete_renderbuffers(&[self.depth]);
        self.gl.delete_framebuffers(&[self.framebuffer]);
    }
}
