// Builds the README banners (day and night): the wordmark behind the dune crest, like the landing hero.
// Usage: node scripts/banner.mjs <day.png> <night.png>
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import opentype from 'opentype.js';
import { ridge } from '../components/ridge.js';

const [dayPng, nightPng] = process.argv.slice(2);
if (!dayPng || !nightPng) throw new Error('usage: node scripts/banner.mjs <day.png> <night.png>');

const site = path.dirname(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')));
const outDir = path.join(site, '..', '.github', 'assets');
fs.mkdirSync(outDir, { recursive: true });

const logo = fs.readFileSync(path.join(site, 'components/Logo.js'), 'utf8');
const [right, left] = [...logo.matchAll(/'(M[^']+)'/g)].map((m) => m[1]);

const font = (file) => opentype.parse(fs.readFileSync(path.join(site, 'node_modules/@fontsource', file)).buffer);
const grotesk = font('space-grotesk/files/space-grotesk-latin-500-normal.woff');
const mono = font('jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff');

const W = 1600;
const H = 640;
const PHOTO = { w: 1672, h: 941, top: 76 };
const s = W / PHOTO.w;
const crest = { x: 0.505 * W, y: (0.5222 * PHOTO.h - PHOTO.top) * s };

// Text as outlines, with tracking, centred on x
function text(f, str, size, tracking, cx, baseline) {
  const glyphs = f.stringToGlyphs(str);
  const scale = size / f.unitsPerEm;
  const advances = glyphs.map((g, i) => g.advanceWidth * scale + (i < glyphs.length - 1 ? f.getKerningValue(g, glyphs[i + 1]) * scale + tracking * size : 0));
  const width = advances.reduce((a, b) => a + b, 0);
  let x = cx - width / 2;
  const d = glyphs.map((g, i) => {
    const d = g.getPath(x, baseline, size).toPathData(2);
    x += advances[i];
    return d;
  }).join(' ');
  return { d, width };
}

const sky = ridge.replace(/(\d\.\d+) (\d\.\d+)/g, (_, x, y) => `${(x * W).toFixed(1)} ${((y * PHOTO.h - PHOTO.top) * s).toFixed(1)}`)
  .replace('M0 0', `M0 ${-PHOTO.top * s}`).replace('L1 0 Z', `L${W} ${-PHOTO.top * s} Z`);

const size = 330;
const word = text(grotesk, 'Hune', size, -0.06, crest.x, crest.y + size * 0.13).d;
const line = text(mono, 'A BROWSER AS LIGHT AS THE WIND  ·  RUST  ·  SERVO', 19, 0.12, W / 2 + 20, 572);
const markX = W / 2 + 20 - line.width / 2 - 40;

for (const [name, src, ink] of [['day', dayPng, '#2B2118'], ['night', nightPng, '#F3EADF']]) {
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><clipPath id="sky"><path d="${sky}"/></clipPath></defs>
  <path d="${word}" fill="${ink}" clip-path="url(#sky)"/>
  <g fill="${ink}" opacity=".82">
    <path d="${line.d}"/>
    <g transform="translate(${markX} 553) scale(0.062)"><path d="${left}"/><path d="${right}"/></g>
  </g>
</svg>`;
  const corners = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" rx="28"/></svg>`);
  await sharp(src)
    .extract({ left: 0, top: PHOTO.top, width: PHOTO.w, height: Math.round(H / s) })
    .resize(W, H)
    .composite([{ input: Buffer.from(overlay) }, { input: corners, blend: 'dest-in' }])
    .webp({ quality: 90, alphaQuality: 100, smartSubsample: true })
    .toFile(path.join(outDir, `banner-${name}.webp`));
}

console.log('banners written to', outDir);
