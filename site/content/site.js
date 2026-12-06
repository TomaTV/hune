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
//   'early'     a Download button, like 'live', that points at the repository until v1 ships; the end of the page says the build is coming
//   'live'      a Download button to the latest release
//   'waitlist'  a sign-up button to `waitlist.href`
//   'disabled'  the button stays visible but greyed out, with `disabled.label`
export const download = {
  // On the day v1 is published, switch to 'live'.
  state: 'early',
  early: { label: 'Download', href: repo },
  live: { label: 'Download', href: `${repo}/releases/latest` },
  waitlist: { label: 'Join the waitlist', href: null },
  disabled: { label: 'Not available yet' },
};

// Who makes it
export const maker = { name: 'Flukx Studio', href: 'https://flukxstudio.fr' };
