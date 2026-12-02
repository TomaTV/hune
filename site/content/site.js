// Public URL of the site, used for canonical links, Open Graph, the sitemap and robots.txt.
// Set SITE_URL at deploy time once the domain is chosen.
export const siteUrl = process.env.SITE_URL || 'http://localhost:4317';

export const siteName = 'Hune';
export const tagline = 'A browser as light as the wind.';
export const description =
  'Hune is an open-source desktop browser written in Rust, built on the Servo engine. Designed to be light on memory and private by default. Pre-alpha, built in the open.';
