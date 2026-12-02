import { ridge } from './ridge';

// The sky above the dune as a CSS mask. A mask image is composited with the layer it masks, so the wordmark
// stays behind the crest on every frame, even while the scene moves or fades in (an SVG clip-path url() did not).
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none"><path d="${ridge}" transform="translate(0 .0014)"/></svg>`;

export const ridgeMask = { '--ridge': `url("data:image/svg+xml,${encodeURIComponent(svg)}")` };
