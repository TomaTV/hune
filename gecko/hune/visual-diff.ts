// SPDX-License-Identifier: MPL-2.0
//
// Pixel comparison of two screenshots for hune/visual.ts --baseline. No
// dependency: a PNG reader and writer for the 8-bit, non-interlaced images
// Marionette produces (DecompressionStream / CompressionStream do the zlib
// part).

export interface Image {
  width: number;
  height: number;
  /** RGBA, 4 bytes a pixel. */
  data: Uint8Array;
}

export interface Diff {
  /** Pixels that differ by more than the tolerance (all of them when the sizes differ). */
  changed: number;
  total: number;
  ratio: number;
  sizeDiffers: boolean;
  /** Box around the changed pixels, null when nothing changed. */
  box: { x: number; y: number; width: number; height: number } | null;
  /** The second image dimmed, changed pixels in red. */
  image: Image;
}

async function zlib(
  bytes: Uint8Array,
  stream: DecompressionStream | CompressionStream,
): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function u32(b: Uint8Array, i: number): number {
  return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
}

export async function decodePng(png: Uint8Array): Promise<Image> {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 8 || sig.some((v, i) => png[i] !== v)) {
    throw new Error("not a PNG");
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Uint8Array[] = [];
  while (pos + 8 <= png.length) {
    const len = u32(png, pos);
    const type = String.fromCharCode(...png.subarray(pos + 4, pos + 8));
    const body = png.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = u32(body, 0);
      height = u32(body, 4);
      const depth = body[8];
      const color = body[9];
      if (depth !== 8 || (color !== 2 && color !== 6) || body[12] !== 0) {
        throw new Error(
          `unsupported PNG (depth ${depth}, colour ${color}, interlace ${
            body[12]
          })`,
        );
      }
      channels = color === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") break;
    pos += 12 + len;
  }
  if (!width || !height) throw new Error("PNG without a header");
  const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of idat) {
    joined.set(c, o);
    o += c.length;
  }
  const raw = await zlib(joined, new DecompressionStream("deflate"));
  const stride = width * channels;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = rows.subarray(y * stride, (y + 1) * stride);
    const prev = y ? rows.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      let v = src[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw new Error(`bad PNG filter ${filter}`);
      cur[x] = v & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rows[i * channels];
    data[i * 4 + 1] = rows[i * channels + 1];
    data[i * 4 + 2] = rows[i * channels + 2];
    data[i * 4 + 3] = channels === 4 ? rows[i * channels + 3] : 255;
  }
  return { width, height, data };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

export async function encodePng(img: Image): Promise<Uint8Array> {
  const stride = img.width * 4;
  const raw = new Uint8Array((stride + 1) * img.height);
  for (let y = 0; y < img.height; y++) {
    raw.set(
      img.data.subarray(y * stride, (y + 1) * stride),
      y * (stride + 1) + 1,
    );
  }
  const head = new Uint8Array(13);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, img.width);
  hv.setUint32(4, img.height);
  head[8] = 8;
  head[9] = 6;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", await zlib(raw, new CompressionStream("deflate"))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/**
 * Compares two images. A pixel counts as changed when one of its channels
 * moves by more than `tolerance` (anti-aliasing and compression noise stay
 * under it).
 */
export function diffImages(a: Image, b: Image, tolerance = 8): Diff {
  const out = new Uint8Array(b.width * b.height * 4);
  const sizeDiffers = a.width !== b.width || a.height !== b.height;
  let changed = 0;
  let x0 = b.width, y0 = b.height, x1 = -1, y1 = -1;
  for (let y = 0; y < b.height; y++) {
    for (let x = 0; x < b.width; x++) {
      const i = (y * b.width + x) * 4;
      let differs = sizeDiffers;
      if (!sizeDiffers) {
        for (let c = 0; c < 3; c++) {
          if (Math.abs(a.data[i + c] - b.data[i + c]) > tolerance) {
            differs = true;
            break;
          }
        }
      }
      if (differs) {
        changed++;
        out[i] = 230;
        out[i + 1] = 30;
        out[i + 2] = 30;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      } else {
        for (let c = 0; c < 3; c++) {
          out[i + c] = 255 - Math.round((255 - b.data[i + c]) * 0.35);
        }
      }
      out[i + 3] = 255;
    }
  }
  const total = b.width * b.height;
  return {
    changed,
    total,
    ratio: total ? changed / total : 0,
    sizeDiffers,
    box: x1 < 0
      ? null
      : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 },
    image: { width: b.width, height: b.height, data: out },
  };
}

/**
 * A screen counts as changed above this many changed pixels: a small icon
 * or a border colour moves more than that, anti-aliasing noise (already
 * tolerated per pixel) does not.
 */
export const MIN_CHANGED_PIXELS = 16;

export async function diffPngs(
  before: Uint8Array,
  after: Uint8Array,
): Promise<Diff> {
  return diffImages(await decodePng(before), await decodePng(after));
}
