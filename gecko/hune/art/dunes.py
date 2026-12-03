#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""Render Hune's new tab backgrounds: a field of dunes at dusk (day) and
under the stars (night).

The pictures are original work, computed from nothing but this file: a
height field of wind-shaped dunes (gentle windward slopes, steep lee
faces, ripples close by), lit by a low sun or the moon, with soft
shadows, haze and a sky in the colours of `.da/tokens.css`. No photo,
no network.

Needs Python 3 with numpy and Pillow (developer tools only, not shipped):
the browser ships the WebP files this writes.

    python3 hune/art/dunes.py                # both, 2560x1440
    python3 hune/art/dunes.py --size 1280x720 --only day --out /tmp
"""

import argparse
import math
import os

import numpy as np
from PIL import Image

# ---------------------------------------------------------------- noise

_RNG = np.random.default_rng(7)
_PERM = np.concatenate([_RNG.permutation(256)] * 2).astype(np.int32)
_GRAD = np.stack([np.cos(a := _RNG.uniform(0, 2 * np.pi, 256)), np.sin(a)], 1)


def noise(x, y):
    """Gradient noise in [-1, 1], smooth, on any array shape."""
    xi = np.floor(x).astype(np.int32)
    yi = np.floor(y).astype(np.int32)
    xf = x - xi
    yf = y - yi
    xi &= 255
    yi &= 255

    def dot(ix, iy, dx, dy):
        g = _GRAD[_PERM[_PERM[ix] + iy] & 255]
        return g[..., 0] * dx + g[..., 1] * dy

    u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
    v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
    n00 = dot(xi, yi, xf, yf)
    n10 = dot((xi + 1) & 255, yi, xf - 1, yf)
    n01 = dot(xi, (yi + 1) & 255, xf, yf - 1)
    n11 = dot((xi + 1) & 255, (yi + 1) & 255, xf - 1, yf - 1)
    a = n00 + u * (n10 - n00)
    b = n01 + u * (n11 - n01)
    return (a + v * (b - a)) * 1.41


def fbm(x, y, octaves=4):
    total = np.zeros_like(x)
    amp, freq = 0.5, 1.0
    for i in range(octaves):
        total += amp * noise(x * freq + i * 17.3, y * freq - i * 9.1)
        amp *= 0.5
        freq *= 2.03
    return total


# ---------------------------------------------------------------- terrain

def profile(p, lee=0.22):
    """One dune across the wind: a long windward rise and a short steep lee
    face, rounded at the foot, sharp at the crest."""
    p = p - np.floor(p)
    up = p / (1 - lee)
    down = (1 - p) / lee
    h = np.where(p < 1 - lee, up, down)
    return h * h * (3 - 2 * h) * 0.65 + h * 0.35


def dunes(x, z):
    """Height in metres of the large forms (dunes and swells)."""
    wx = x + 90 * fbm(x / 700, z / 700, 3)
    wz = z + 60 * fbm(x / 520 + 40, z / 520, 3)
    # Main ridges run across the view (the wind blows toward the camera's
    # left-forward), slightly curved by the warp.
    a = math.radians(14)
    u = (wz * math.cos(a) + wx * math.sin(a)) / 210
    amp = 42 * (0.55 + 0.45 * fbm(x / 900, z / 900 + 7, 2))
    h = amp * profile(u + 0.25 * fbm(x / 400, z / 400, 2))
    # Smaller dunes riding over them, at an angle.
    b = math.radians(-38)
    u2 = (wz * math.cos(b) + wx * math.sin(b)) / 75
    h += 6 * (0.5 + 0.5 * fbm(x / 300 + 3, z / 300, 2)) * profile(u2, 0.3)
    # Broad swell.
    h += 18 * fbm(x / 1800, z / 1800, 2)
    return h


def ripples(x, z):
    """Wind ripples, a few centimetres high, only seen close by."""
    w = 4.0 * fbm(x / 6, z / 6, 2)
    return 0.025 * np.sin((z * 0.95 + x * 0.3) * (2 * np.pi / 0.55) + w)


# ---------------------------------------------------------------- render


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def srgb_to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0, None)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


SCENES = {
    # Dusk: a low sun on the left, warm light, rose shadows, pale sky.
    "day": dict(
        sun_az=-70, sun_el=7.0,
        sun=(1.00, 0.78, 0.55), sun_power=3.2,
        sky_amb=(0.62, 0.56, 0.70), amb_power=0.30,
        albedo="#E4B888",
        shadow_tint=(1.0, 0.80, 0.82),
        haze="#F3D9C4", haze_dist=2600,
        sky_top="#C9CCD6", sky_mid="#EBD8CC", sky_low="#F7DCC2",
        glow=(1.0, 0.72, 0.45), glow_power=0.55,
        stars=False, exposure=1.0,
    ),
    # Night: moonlight from the right, violet shade, stars.
    "night": dict(
        sun_az=86, sun_el=9.0,
        sun=(0.62, 0.68, 1.0), sun_power=0.42,
        sky_amb=(0.30, 0.22, 0.55), amb_power=0.035,
        albedo="#A89AAE",
        shadow_tint=(0.75, 0.70, 1.0),
        haze="#1D1928", haze_dist=2200,
        sky_top="#040409", sky_mid="#0B0A15", sky_low="#231D33",
        glow=(0.55, 0.45, 0.85), glow_power=0.12,
        stars=True, exposure=1.0,
    ),
}


def render(kind, width, height, seed_shift=0.0):
    s = SCENES[kind]
    focal = width * 0.62
    horizon = height * 0.60  # row of the horizon, from the top
    pitch = math.atan((horizon - height / 2) / focal)  # looking slightly down

    cam_x, cam_z = 410.0 + seed_shift, -260.0
    ground = float(dunes(np.array([cam_x]), np.array([cam_z]))[0])
    cam_y = ground + 26.0

    sun_az = math.radians(s["sun_az"])
    sun_el = math.radians(s["sun_el"])
    sun_dir = np.array([math.sin(sun_az) * math.cos(sun_el),
                        math.sin(sun_el),
                        math.cos(sun_az) * math.cos(sun_el)])

    # ---- shadow map: large forms on a grid, scanned along the sun's
    # direction in a rotated frame (one running maximum per row).
    extent = 7000.0
    n = 2600
    cell = extent / n
    # Grid axes: a runs toward the sun (horizontal), b across it.
    ha = math.atan2(sun_dir[0], sun_dir[2])
    ca, sa = math.cos(ha), math.sin(ha)
    a = (np.arange(n) - n / 2) * cell
    b = (np.arange(n) - n / 2) * cell
    A, B = np.meshgrid(a, b)  # rows: b, cols: a
    centre_x, centre_z = cam_x + 2600 * math.sin(0), cam_z + 2600
    gx = centre_x + A * sa + B * ca
    gz = centre_z + A * ca - B * sa
    H = dunes(gx, gz).astype(np.float32)
    slope = math.tan(sun_el)
    # Light travels toward -a: scan from high a to low a.
    lit = np.ones_like(H)
    run = np.full(n, -1e9, dtype=np.float32)
    soft = 2.2  # metres of penumbra
    for j in range(n - 1, -1, -1):
        run = np.maximum(run - cell * slope, H[:, j])
        lit[:, j] = smoothstep(soft, 0.0, run - H[:, j])
    del H

    def shadow_at(x, z):
        dx, dz = x - centre_x, z - centre_z
        aa = dx * sa + dz * ca
        bb = dx * ca - dz * sa
        fj = np.clip(aa / cell + n / 2, 0, n - 1.001)
        fi = np.clip(bb / cell + n / 2, 0, n - 1.001)
        j0 = fj.astype(np.int32)
        i0 = fi.astype(np.int32)
        tj, ti = fj - j0, fi - i0
        v = (lit[i0, j0] * (1 - tj) + lit[i0, j0 + 1] * tj) * (1 - ti) + \
            (lit[i0 + 1, j0] * (1 - tj) + lit[i0 + 1, j0 + 1] * tj) * ti
        inside = (np.abs(aa) < extent / 2 - cell) & (np.abs(bb) < extent / 2 - cell)
        return np.where(inside, v, 1.0)

    # ---- columns: march depth, keep the projected row of each sample.
    cols = (np.arange(width) + 0.5 - width / 2) / focal
    nd = 2400
    near, far = 6.0, 9000.0
    depths = near * (far / near) ** (np.arange(nd) / (nd - 1))
    cp, sp = math.cos(pitch), math.sin(pitch)

    rows = np.empty((nd, width), np.float32)
    shade = np.empty((nd, width, 3), np.float32)
    dist = np.empty((nd, width), np.float32)
    albedo = srgb_to_lin(hexrgb(s["albedo"]))
    sun_rgb = np.array(s["sun"]) * s["sun_power"]
    amb_rgb = np.array(s["sky_amb"]) * s["amb_power"]
    tint = np.array(s["shadow_tint"])
    eps = 0.35
    ripple_end = 0.55 * focal / 7
    for k, d in enumerate(depths):
        # A horizontal ray at depth d (camera frame, before pitch).
        x = cam_x + cols * d
        z = np.full_like(cols, cam_z + d)
        h0 = dunes(x, z)
        hx = dunes(x + eps, z)
        hz = dunes(x, z + eps)
        h = h0
        rx = rz = 0.0
        if d < ripple_end:
            # Ripples close by: their height and their slope, fading out
            # before they get smaller than a few pixels (no moire).
            fade = 1 - smoothstep(ripple_end * 0.3, ripple_end, d)
            r0 = ripples(x, z)
            h = h0 + r0 * fade
            rx = (ripples(x + 0.05, z) - r0) / 0.05 * fade
            rz = (ripples(x, z + 0.05) - r0) / 0.05 * fade
        nx = -((hx - h0) / eps + rx)
        nz = -((hz - h0) / eps + rz)
        ny = np.ones_like(nx)
        inv = 1 / np.sqrt(nx * nx + ny * ny + nz * nz)
        nx, ny, nz = nx * inv, ny * inv, nz * inv
        lam = np.clip(nx * sun_dir[0] + ny * sun_dir[1] + nz * sun_dir[2], 0, 1)
        sh = shadow_at(x, z)
        direct = lam * sh
        # Sky light: brighter on faces turned up; the shade keeps a tint.
        sky = 0.55 + 0.45 * ny
        # Sand is not one colour: darker and lighter drifts.
        grain_tone = 1 + 0.07 * fbm(x / 35, z / 35, 3) + 0.04 * fbm(x / 4, z / 4, 2)
        col = (albedo * grain_tone[:, None]) * (direct[:, None] * sun_rgb +
                        sky[:, None] * amb_rgb * tint)
        shade[k] = col
        # Screen row of this point.
        dy = h - cam_y
        y_cam = dy * cp + d * sp  # rotate by pitch
        z_cam = d * cp - dy * sp
        rows[k] = height / 2 - y_cam / z_cam * focal
        dist[k] = d

    # Each pixel row takes the first sample (front to back) whose running
    # minimum row reaches it, interpolated between two samples.
    runmin = np.minimum.accumulate(rows, axis=0)
    img = np.zeros((height, width, 3), np.float32)
    pix_dist = np.full((height, width), np.inf, np.float32)
    ys = np.arange(height, dtype=np.float32) + 0.5
    for c in range(width):
        rm = runmin[:, c]
        # rm is non-increasing; flip for searchsorted.
        rev = rm[::-1]
        idx_rev = np.searchsorted(rev, ys, side="left")
        k = nd - idx_rev  # first index with rm <= y
        hit = (k < nd) & (ys >= rm[-1])
        k = np.clip(k, 1, nd - 1)
        r1, r0 = rm[k], rm[k - 1]
        t = np.clip((r0 - ys) / np.maximum(r0 - r1, 1e-4), 0, 1)
        col = shade[k - 1, c] * (1 - t)[:, None] + shade[k, c] * t[:, None]
        dd = dist[k - 1, c] * (1 - t) + dist[k, c] * t
        first = ys >= rm[0]
        col = np.where(first[:, None], shade[0, c], col)
        dd = np.where(first, dist[0, c], dd)
        img[:, c] = np.where(hit[:, None], col, 0)
        pix_dist[:, c] = np.where(hit, dd, np.inf)

    # ---- sky
    yy = (np.arange(height)[:, None] + 0.5) * np.ones((1, width))
    xx = (np.arange(width)[None, :] + 0.5) * np.ones((height, 1))
    top = srgb_to_lin(hexrgb(s["sky_top"]))
    mid = srgb_to_lin(hexrgb(s["sky_mid"]))
    low = srgb_to_lin(hexrgb(s["sky_low"]))
    t = np.clip(yy / horizon, 0, 1)
    sky = np.where((t < 0.55)[..., None],
                   top + (mid - top) * smoothstep(0, 0.55, t)[..., None],
                   mid + (low - mid) * smoothstep(0.55, 1.0, t)[..., None])
    # Glow around the sun (or the moon), even when it is out of frame.
    sx = width / 2 + math.tan(sun_az) * focal
    sy = horizon - math.tan(sun_el) * focal
    r = np.hypot((xx - sx) / width, (yy - sy) / width)
    glow = np.exp(-r * 3.2) * s["glow_power"]
    if math.cos(sun_az) <= 0:  # behind the camera: an even glow low down
        glow = smoothstep(horizon * 0.3, horizon, yy) * s["glow_power"] * 0.5
    sky = sky + glow[..., None] * np.array(s["glow"]) * 0.6
    if s["stars"]:
        rng = np.random.default_rng(11)
        count = int(width * height / 1400)
        px = rng.uniform(0, width, count)
        py = rng.uniform(0, horizon * 0.97, count) ** 1.0
        mag = rng.power(6, count)
        bright = (mag ** 14) * 1.8 + 0.025
        fadeh = smoothstep(horizon * 0.98, horizon * 0.55, py)
        star = np.zeros((height, width), np.float32)
        ix = px.astype(int).clip(0, width - 1)
        iy = py.astype(int).clip(0, height - 1)
        np.add.at(star, (iy, ix), bright * fadeh)
        # A faint band of the Milky Way, slanted.
        band = np.exp(-((yy - (horizon * 0.15 + (xx / width) * horizon * 0.7)) /
                        (height * 0.09)) ** 2)
        band *= 0.5 + 0.5 * fbm(xx / 140, yy / 140, 4)
        sky = sky + band[..., None] * np.array([0.020, 0.017, 0.030])
        # Soften stars into a tiny disc.
        from PIL import ImageFilter
        st = Image.fromarray(np.clip(star * 255, 0, 255).astype(np.uint8))
        st = np.asarray(st.filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255
        tints = np.array([0.95, 0.93, 1.0])
        sky = sky + (star * 0.35 + st * 1.2)[..., None] * tints

    # ---- haze over the ground, then sky where nothing was hit
    haze = srgb_to_lin(hexrgb(s["haze"]))
    f = 1 - np.exp(-np.nan_to_num(pix_dist, posinf=1e9) / s["haze_dist"])
    f = f ** 1.15
    ground = img * (1 - f)[..., None] + haze * f[..., None]
    out = np.where(np.isfinite(pix_dist)[..., None], ground, sky)

    # Soft vignette, a touch of grain so gradients do not band.
    v = np.hypot((xx - width / 2) / width, (yy - height * 0.55) / height)
    out = out * (1 - 0.18 * smoothstep(0.35, 0.85, v))[..., None]
    out = out * s["exposure"]
    # Filmic shoulder.
    out = out / (1 + out * 0.18)
    srgb = lin_to_srgb(out)
    grain = np.random.default_rng(3).normal(0, 1.2 / 255, srgb.shape[:2])
    srgb = srgb + grain[..., None]
    return Image.fromarray((np.clip(srgb, 0, 1) * 255 + 0.5).astype(np.uint8))


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", default="2560x1440")
    ap.add_argument("--only", choices=list(SCENES))
    ap.add_argument("--out", default=os.path.join(here, "..", "chrome", "pages", "backgrounds"))
    ap.add_argument("--quality", type=int, default=80)
    args = ap.parse_args()
    w, h = (int(v) for v in args.size.split("x"))
    os.makedirs(args.out, exist_ok=True)
    for kind in [args.only] if args.only else list(SCENES):
        img = render(kind, w, h)
        path = os.path.join(args.out, f"dunes-{kind}.webp")
        img.save(path, "WEBP", quality=args.quality, method=6)
        print(path, os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main()
