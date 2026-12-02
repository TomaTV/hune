export const repo = 'https://github.com/TomaTV/hune';

// The one call to action, repeated word for word wherever it appears
export const follow = { label: 'Follow on GitHub', href: `${repo}/subscription` };

const all = {
  why: ['Why Hune', '#why'],
  engines: ['Two engines', '#engines'],
  roadmap: ['Roadmap', '/roadmap'],
  changelog: ['Changelog', '/changelog'],
  github: ['GitHub', repo],
};

// Section anchors point back to the home page from any other page
const resolve = (keys, home) => keys.map((k) => all[k]).map(([label, href]) => [label, !home && href.startsWith('#') ? `/${href}` : href]);

// The nav keeps the main sections and pages; GitHub is the button next to it, and everything is in the footer
export const navLinks = (home = true) => resolve(['why', 'engines', 'roadmap', 'changelog'], home);
export const footerLinks = (home = true) => resolve(['why', 'engines', 'roadmap', 'changelog', 'github'], home);
