import { Red_Hat_Display, JetBrains_Mono } from 'next/font/google';
import { siteUrl, siteName, tagline, description } from '../content/site';
import './tokens.css';
import './globals.css';

// Self-hosted by next/font: latin subset, font-display swap, preloaded. Red Hat Display is variable (all weights in one file).
const sans = Red_Hat_Display({ subsets: ['latin'], variable: '--nf-sans', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--nf-mono', display: 'swap' });

export const metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: `${siteName} | ${tagline.toLowerCase().replace(/\.$/, '')}`, template: `%s | ${siteName}` },
  description,
  applicationName: siteName,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', siteName, title: `${siteName} | ${tagline}`, description, url: '/', locale: 'en' },
  twitter: { card: 'summary_large_image', title: `${siteName} | ${tagline}`, description },
};

export const viewport = {
  themeColor: '#FBF6EE',
};

// Day by default; a choice made with the toggle is kept across pages and visits (set before first paint, so no flash).
// While html.anim-pending is set (no JS, reduced motion, or any page but the home page: never; only the home page runs Motion.js), sections.css holds the start states of the scroll animations
// until Motion.js has set them itself, so the final content never flashes. A 6 s timer removes it if that never happens.
// Every load starts at the top so the hero intro is always seen: no scroll restoration on reload.
// The hero stays hidden while data-intro="wait" (globals.css) and Hero.js takes over; if its script has not run
// within 12 s (failed or very slow), the hero simply shows, still, and Hero.js then skips the intro.
const theme = `var r = document.documentElement, t; try { t = localStorage.getItem('hune-theme'); } catch (e) {}
r.dataset.theme = t === 'night' ? 'night' : 'day';
r.classList.add('js');
if (location.pathname === '/' && !matchMedia('(prefers-reduced-motion: reduce)').matches) { r.classList.add('anim-pending'); setTimeout(function () { r.classList.remove('anim-pending'); }, 6000); }
r.dataset.intro = 'wait';
setTimeout(function () { if (r.dataset.intro === 'wait') r.dataset.intro = 'off'; }, 12000);
if (!location.hash) { history.scrollRestoration = 'manual'; scrollTo(0, 0); }`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: theme }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
