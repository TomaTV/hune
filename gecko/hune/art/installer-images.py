#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""Render the Windows installer's two wizard pictures from Hune's mark
(hune/branding/mark-ink.svg) and the colours of `.da/tokens.css`. Original
work, no other asset. Developer tool only; the PNGs it writes are committed.

    python hune/art/installer-images.py
"""

import math
import os
import re

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "installer", "art")
MARK = os.path.join(HERE, "..", "branding", "mark-ink.svg")
MARK_W, MARK_H = 408, 372

# Sizes Inno Setup 6 asks for at 100, 150 and 200 % scaling.
LARGE = [(164, 314), (246, 471), (328, 628)]
SMALL = [(55, 55), (83, 83), (110, 110)]


def paths():
    svg = open(MARK, encoding="utf8").read()
    return re.findall(r'<path[^>]* d="([^"]+)"', svg)


def flatten(d, steps=24):
    """Absolute M/L/C/Z path data to a list of polygons."""
    tok = re.findall(r"[MLCZ]|-?\d+\.?\d*(?:e-?\d+)?", d)
    polys, cur, i, pen = [], [], 0, (0.0, 0.0)
    while i < len(tok):
        c = tok[i]
        i += 1
        if c == "M":
            if cur:
                polys.append(cur)
            pen = (float(tok[i]), float(tok[i + 1]))
            i += 2
            cur = [pen]
        elif c == "L":
            pen = (float(tok[i]), float(tok[i + 1]))
            i += 2
            cur.append(pen)
        elif c == "C":
            p = [pen] + [(float(tok[i + k]), float(tok[i + k + 1])) for k in (0, 2, 4)]
            i += 6
            for s in range(1, steps + 1):
                t = s / steps
                u = 1 - t
                cur.append((
                    u**3 * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t**3 * p[3][0],
                    u**3 * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t**3 * p[3][1],
                ))
            pen = p[3]
        elif c == "Z":
            polys.append(cur)
            cur = []
    if cur:
        polys.append(cur)
    return polys


def mark_layer(width, color, ss=4):
    """The mark alone, `width` px wide, as an RGBA image (supersampled)."""
    h = round(width * MARK_H / MARK_W)
    k = width * ss / MARK_W
    mask = Image.new("L", (width * ss, h * ss), 0)
    dr = ImageDraw.Draw(mask)
    for d in paths():
        for poly in flatten(d):
            dr.polygon([(x * k, y * k) for x, y in poly], fill=255)
    mask = mask.resize((width, h), Image.LANCZOS)
    layer = Image.new("RGBA", (width, h), color)
    layer.putalpha(mask)
    return layer


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def hex_(s):
    return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))


def large(w, h):
    """Sand sky, the mark in ink with room around it, dunes below."""
    sky_top, sky_bot = hex_("#FBF6EE"), hex_("#F4DCCB")
    ss = 2
    img = Image.new("RGB", (w * ss, h * ss))
    px = ImageDraw.Draw(img)
    for y in range(h * ss):
        px.line([(0, y), (w * ss, y)], fill=lerp(sky_top, sky_bot, (y / (h * ss)) ** 1.4))
    for base, c1, c2, amp in ((0.78, "#EFD5B4", "#E6C39A", 0.035), (0.88, "#DDB07F", "#C8955F", 0.03)):
        pts = []
        for x in range(0, w * ss + 1, 2):
            t = x / (w * ss)
            y = h * ss * (base - amp * (1 + math.sin(t * 4.4 + base * 9)) / 2)
            pts.append((x, y))
        poly = pts + [(w * ss, h * ss), (0, h * ss)]
        grad = Image.new("RGB", (w * ss, h * ss))
        gd = ImageDraw.Draw(grad)
        top = int(min(p[1] for p in pts))
        for y in range(top, h * ss):
            gd.line([(0, y), (w * ss, y)], fill=lerp(hex_(c1), hex_(c2), (y - top) / max(1, h * ss - top)))
        m = Image.new("L", (w * ss, h * ss), 0)
        ImageDraw.Draw(m).polygon(poly, fill=255)
        img.paste(grad, (0, 0), m)
    img = img.resize((w, h), Image.LANCZOS).convert("RGBA")
    mw = round(w * 0.42)
    m = mark_layer(mw, hex_("#2B2118") + (255,))
    img.alpha_composite(m, ((w - mw) // 2, round(h * 0.2)))
    return img.convert("RGB")


def small(w, h):
    """Night tile with the mark in sand, a margin all around it."""
    ss = 4
    pad = round(w * 0.1)
    s = w - 2 * pad
    tile = Image.new("RGB", (s * ss, s * ss))
    td = ImageDraw.Draw(tile)
    top, bot = hex_("#2A2433"), hex_("#0E0C11")
    for y in range(s * ss):
        td.line([(0, y), (s * ss, y)], fill=lerp(top, bot, y / (s * ss)))
    m = Image.new("L", (s * ss, s * ss), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, s * ss - 1, s * ss - 1], radius=round(s * ss * 0.23), fill=255)
    tile = tile.resize((s, s), Image.LANCZOS)
    m = m.resize((s, s), Image.LANCZOS)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    img.paste(tile, (pad, pad), m)
    mw = round(s * 0.5)
    mk = mark_layer(mw, hex_("#F3EADF") + (255,))
    img.alpha_composite(mk, (pad + (s - mw) // 2, pad + (s - mk.height) // 2))
    return img


os.makedirs(OUT, exist_ok=True)
for w, h in LARGE:
    large(w, h).save(os.path.join(OUT, f"wizard-{w}x{h}.png"), optimize=True)
for w, h in SMALL:
    small(w, h).save(os.path.join(OUT, f"wizard-small-{w}.png"), optimize=True)
