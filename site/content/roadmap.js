// Static data for the roadmap, the release notes and the "where it stands" block. No API call at runtime:
// add a release note by hand when something public lands, with the commit it points to.

import { repo } from '../components/links';

// The five phases from AGENTS.md. Each one ends with something that can be shown publicly.
// status: 'done' | 'now' | 'next' | 'later'; progress: rough share of the phase done, in percent
export const phases = [
  {
    n: 1,
    name: 'Prototype',
    outcome: 'A window that opens real pages with Servo, and the answer to how the interface is drawn.',
    done: ['Servo in a window', 'An address bar', 'Tabs', 'The transparency test: a see-through interface page drawn over the content'],
    progress: 90,
    summary: 'Servo in a window, an address bar, tabs, and the transparency test.',
    status: 'now',
    items: ['Servo in a window', 'An address bar', 'Tabs', 'The transparency test: a see-through interface page drawn over the content'],
  },
  {
    n: 2,
    name: 'Identity',
    outcome: 'A first public build, with the interface designed end to end.',
    done: ['The design direction: colour, type, the logo', 'This site'],
    progress: 40,
    summary: 'The interface designed end to end, and a first public build.',
    status: 'now',
    items: ['The design direction: colour, type, the logo', 'This site', 'The interface designed end to end', 'A first public build'],
  },
  {
    n: 3,
    name: 'Daily use',
    outcome: 'A browser good enough to switch to for everyday browsing.',
    done: [],
    progress: 0,
    summary: 'Browser import, ad blocking, sleeping tabs, shortcuts.',
    status: 'later',
    items: ['Import from Firefox and Chromium browsers', 'Ad and tracker blocking', 'Sleeping tabs', 'Keyboard shortcuts'],
  },
  {
    n: 4,
    name: 'Two engines',
    outcome: 'Sites Servo can’t run yet open in WebView2, in the same window.',
    done: [],
    progress: 0,
    summary: 'WebView2 for the sites Servo can’t run yet, with a badge on every tab.',
    status: 'later',
    items: ['WebView2 for the sites Servo can’t run yet', 'A routing list of sites', 'An engine badge on every tab'],
  },
  {
    n: 5,
    name: 'Extensions',
    outcome: 'Your own styles and scripts, then the first extensions.',
    done: [],
    progress: 0,
    summary: 'Mods first, then a subset of WebExtensions.',
    status: 'later',
    items: ['Mods: interface styles, site styles, user scripts', 'Then a subset of WebExtensions'],
  },
];

// What is being worked on right now, shown at the top of the roadmap
export const focus = 'The base of a daily browser: sites working on Servo, then history, bookmarks and session restore.'

// The Gantt chart on the roadmap page: where each phase sits on a relative scale, in rough units of work,
// 0 being today. An estimate of the order and overlap, not a schedule: no dates until they can be kept.
export const spans = { 1: [-0.5, 4], 2: [-1.5, 3], 3: [3.5, 7.5], 4: [6, 10], 5: [8.5, 12] };
export const scale = { from: -2, to: 12, bands: [['Now', 0], ['Next', 3], ['Later', 7]] };

export const statusLabel ={ done: 'Done', now: 'Started', next: 'Up next', later: 'Planned' };

// What exists today, said plainly
export const today = [
  ['Research', 'Notes on Servo, engines, privacy, memory, profile import and other browsers'],
  ['Design', 'The design direction: colours, type, the logo, day and night'],
  ['Site', 'This page and the roadmap'],
  ['Plan', 'Five phases, each ending with something to show'],
];

// Newest first. Seeded from the repository history, in public wording.
// Release notes, newest first, grouped by milestone. Written for people, not as a commit list:
// what changed and why it matters, with one link to the change on GitHub.
export const releases = [
  {
    milestone: 'Daily use',
    date: '2026-12-02',
    title: 'Hune remembers',
    summary: 'Your sign-ins, site data and settings now survive a restart, in a profile only your Windows account can read. Cookies are saved as you go, so a crash no longer signs you out, and a Servo update will not either.',
    points: ['Cookies, site storage and settings kept across restarts', 'A private profile folder, one Hune per profile', 'HTTP passwords no longer written to disk', 'Clearing your data stays cleared, even after a crash'],
    sha: 'dfd2a00',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'See your tabs, or nothing but the page',
    summary: 'Hold Ctrl+Tab to see your recent tabs as cards with a small preview, and let go to jump. Compact mode hands the whole window to the page; the sidebar and the toolbar slide back when you reach the edge.',
    points: ['Ctrl+Tab cards in the order you used them', 'Previews kept in memory only, a few kilobytes each', 'Compact mode with Ctrl+Shift+S, panels on hover', 'Still zero CPU when nothing moves'],
    sha: '386b722',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'More of the web works',
    summary: 'YouTube’s pages load again, GitHub shows its icons and its files, Figma opens, and pages without a dark theme stay black on white at night. Hune turns on more of Servo’s web features, keeps the risky ones off, and says it is Hune in its user agent.',
    points: ['YouTube pages load (video playback still needs work in Servo)', 'Icons drawn with the page’s text colour', 'Pages without a dark theme stay readable at night', 'Clipboard reading stays off until Hune can ask you'],
    sha: '814eb1b',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'Calmer from the first frame',
    summary: 'Hune now opens straight onto its interface, with no white or black flash, on an empty tab ready for an address. The address bar is wider and lets go when you click elsewhere, new tabs sit at the top, and the browser rests at zero CPU when you do nothing.',
    points: ['No flash at start-up, an empty tab instead of a demo page', 'A wider address bar that behaves', 'New tab at the top of the sidebar, cleaner icons', 'Smooth wheel scrolling at any screen scale'],
    sha: '0ebf618',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'Dialogs, menus and files',
    summary: 'Pages can ask, warn and confirm again: alerts, confirms and prompts appear in Hune’s own style, on their tab only. Right-click menus, drop-down lists and the Windows file picker work, and a page cannot flood you with dialogs or open a file picker on its own.',
    points: ['Alert, confirm and prompt, per tab', 'Right-click menu and drop-down lists', 'The native file picker, only after a real click', 'A calm screen when a page stops'],
    sha: 'c8bd0af',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'Tabs, light ones',
    summary: 'Hune opens as many tabs as you need in the sidebar. They share one renderer, so each extra tab costs a few megabytes instead of a whole engine, and tabs you are not looking at stop drawing. One click opens one tab, never a flood.',
    points: ['A vertical tab list: open, close, switch, drag to reorder', 'Ctrl+T, Ctrl+W, Ctrl+Tab, Alt+1..9, reopen a closed tab', 'Links that open a new tab land right after their page', 'Hidden tabs stop drawing and give their CPU back'],
    sha: '881bb90',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'An address bar that goes places',
    summary: 'Type an address or a search and Hune takes you there. Back, forward, reload and stop follow the page, the tab shows its title and icon, and a thin gust line tracks the load. Addresses that could run code or reach another machine are refused.',
    points: ['Addresses and searches from one field, with bangs', 'Paste and go, and copy a link without its tracking', 'A padlock for https, a clear mark for http and files', 'An automatic security run against Hune’s own pages'],
    sha: '1cebcb8',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'The interface talks to the engine',
    summary: 'Hune’s interface now sends its commands to the Rust core through a private channel that only the interface can use. Web pages cannot reach it, open it or read it, and every message is checked before anything happens.',
    points: ['Back, reload and the window buttons go through the new channel', 'Web pages are refused at every door we tried', 'A round trip takes a fraction of a millisecond'],
    sha: 'eeae715',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'A window of its own',
    summary: 'Hune now draws its own window: no Windows title bar, a sidebar for tabs on the left, back and reload at the top, and the page in a rounded card. Clicks and typing reach the interface or the page depending on where they land, by day and by night.',
    points: ['A frameless window you can move, resize and maximise', 'A first sidebar and toolbar in Hune’s colours', 'Keyboard shortcuts caught before the page', 'Red Hat Display in all its weights'],
    sha: '3b73e70',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'The interface can float over the page',
    summary: 'Hune’s interface is a web page drawn by Servo on top of the page you browse, with real transparency. The test that decided between HTML and another toolkit passed: the interface stays in HTML and CSS.',
    points: ['A see-through sidebar and toolbar over a live page', 'Clean edges on text, shadows and rounded corners', 'Interface and page redraw independently'],
    sha: '6e17dad',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'Servo in a window',
    summary: 'The first Hune code: a Rust workspace where Servo opens a real page in its own window on Windows, with audio, video and WebGL. Builds are quick to repeat, and every library shipped next to the browser comes with its licence.',
    points: ['A page rendered by Servo in a Hune window', 'Audio and video through GStreamer', 'Fewer background threads than Servo’s defaults', 'A build guide for contributors', 'Third-party notices next to the program'],
    sha: '350cdee',
  },
  {
    milestone: 'Identity',
    date: '2026-12-02',
    title: 'A clearer roadmap',
    summary: 'The roadmap page now shows the five phases one after the other, with what is done and what comes next in each. The home page gives the dune a little more room before the page begins.',
    points: ['Each phase with what is done and what comes next', 'More room under the hero', 'A settings page, hune://config, added to the plans'],
    sha: '8bb6664',
  },
  {
    milestone: 'Identity',
    date: '2026-12-02',
    title: 'The landing page, version one',
    summary: 'The site in full: the dune and the wordmark, the idea in one statement, light, fast and private from day to night, and how the two engines will share the work. With a roadmap, these notes, and a license.',
    points: ['Day by default, night one click away', 'A new typeface, Red Hat Display', 'Roadmap and release notes pages', 'Research on other browsers and the first plans', 'Open source under MPL-2.0'],
    sha: '9c82710',
  },
  {
    milestone: 'Identity',
    date: '2026-12-01',
    title: 'The site goes up',
    summary: 'Hune has a home. The dune by day and by night, the idea in a few lines, how the two engines will share the work, and where the project stands.',
    points: ['Day and night, following your choice', 'A roadmap and these notes', 'A clearer README with a banner'],
    sha: '9ce2222',
  },
  {
    milestone: 'Groundwork',
    date: '2026-11-30',
    title: 'Hune starts',
    summary: 'The project begins on paper: what Hune should be, how it should look and what the browser landscape looks like before writing the first line of Rust.',
    points: ['The product brief', 'The design direction: colours, type, the logo', 'Research notes on Servo, privacy, memory and other browsers', 'Original desert images, by day and by night'],
    sha: 'ec0bba8',
  },
];

export const commitUrl = (sha) => `${repo}/commit/${sha}`;
