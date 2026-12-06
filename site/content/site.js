import { repo } from '../components/links';

// Public URL of the site, used for canonical links, Open Graph, the sitemap and robots.txt.
// SITE_URL overrides it, for a preview deploy.
export const siteUrl = process.env.SITE_URL || 'https://hunebrowser.app';

export const siteName = 'Hune';
export const tagline = 'A browser as light as the wind.';
export const description =
  'Hune is an open-source desktop browser built on Gecko, the engine behind Firefox, with an interface of its own. Designed to be light on memory and private by default. Pre-alpha, built in the open.';

// The download call to action, rendered by components/Download.js wherever it appears (nav, hero, end of the page).
// One flag switches all of them:
//   'live'      a Download button to the releases page
//   'waitlist'  a sign-up button; `waitlist.href` is its target (until a real waitlist exists, it falls back to "Follow on GitHub")
//   'disabled'  the button stays visible but greyed out, with `disabled.label`
export const download = {
  // Switch to 'live' on the day v1 is published.
  state: 'waitlist',
  live: { label: 'Download for Windows', href: `${repo}/releases` },
  waitlist: { label: 'Join the waitlist', href: null },
  disabled: { label: 'Not available yet' },
};

// Who makes it, and the line every page carries about Mozilla's trademark
export const maker = { name: 'Flukx Studio', href: 'https://flukxstudio.fr' };
export const notAffiliated = 'Firefox is a trademark of the Mozilla Foundation. Hune is not affiliated with or endorsed by Mozilla.';
