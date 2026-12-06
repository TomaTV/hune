import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { ImageResponse } from 'next/og';

// The share card: the day dune, the wordmark in the sky, the line under it. Rendered once at build time.
export const dynamic = 'force-static';
export const alt = 'Hune, a browser as light as the wind';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const root = process.cwd();
const font = (w) => fs.readFile(path.join(root, `node_modules/@fontsource/red-hat-display/files/red-hat-display-latin-${w}-normal.woff`));

export default async function Image() {
  const photo = await sharp(path.join(root, 'public/hero/day.webp')).resize(1200, 630, { fit: 'cover', position: 'bottom' }).png().toBuffer();
  const [regular, medium] = await Promise.all([font(400), font(500)]);

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', fontFamily: 'Red Hat Display', color: '#2B2118' }}>
        <img src={`data:image/png;base64,${photo.toString('base64')}`} width={1200} height={630} style={{ position: 'absolute', inset: 0 }} alt="" />
        <div style={{ position: 'absolute', left: 0, right: 0, top: 92, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ fontSize: 210, fontWeight: 500, letterSpacing: '-0.05em', lineHeight: 1 }}>Hune</div>
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 70, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
          <div style={{ fontSize: 46, fontWeight: 500, letterSpacing: '-0.02em' }}>A browser as light as the wind.</div>
          <div style={{ display: 'flex', fontSize: 24, fontWeight: 400, color: '#3A2C20', padding: '8px 20px', borderRadius: 999, border: '1.5px solid rgba(43,33,24,.35)' }}>
            Open source · Gecko
          </div>
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: 'Red Hat Display', data: regular, weight: 400 }, { name: 'Red Hat Display', data: medium, weight: 500 }] },
  );
}
