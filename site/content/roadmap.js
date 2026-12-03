// Static data for the roadmap, the release notes and the "where it stands" block. No API call at runtime:
// add a release note by hand when something public lands, with the commit it points to.

import { repo } from '../components/links';

// The five phases from AGENTS.md (Roadmap). Each one ends with something that can be shown publicly.
// status: 'done' | 'now' | 'next' | 'later'; progress: rough share of the phase done, in percent
export const phases = [
  {
    n: 1,
    name: 'Prototype',
    outcome: 'A window that opens real pages with Servo, and the answer to how the interface is drawn.',
    done: ['Servo in a window', 'An address bar', 'Tabs', 'The transparency test: a see-through interface page drawn over the content'],
    progress: 100,
    summary: 'Servo in a window, an address bar, tabs, and the transparency test.',
    status: 'done',
    items: ['Servo in a window', 'An address bar', 'Tabs', 'The transparency test: a see-through interface page drawn over the content'],
  },
  {
    n: 2,
    name: 'Gecko switch',
    outcome: 'Hune on Gecko, the engine behind Firefox, with its own interface.',
    done: ['Gecko with Hune’s interface', 'Day and night themes, vertical tabs, spaces', 'Onboarding and settings', 'Mods', 'Signed releases and security-update tracking'],
    progress: 100,
    summary: 'Hune’s theme, layout, spaces, onboarding, settings and mods on Gecko. Built and checked by machine; hand tests on Windows still to come.',
    status: 'done',
    items: ['Gecko with Hune’s interface', 'Day and night themes, vertical tabs, spaces', 'Onboarding and settings', 'Mods', 'Signed releases and security-update tracking'],
  },
  {
    n: 3,
    name: 'First public build',
    outcome: 'Windows tests passed, a signed release, and this site pointing at it.',
    done: [],
    progress: 0,
    summary: 'Windows tests, a signed release, the landing page updated.',
    status: 'now',
    items: ['Windows tests passed', 'The Gecko branch merged', 'A signed release', 'The landing page updated'],
  },
  {
    n: 4,
    name: 'Daily use',
    outcome: 'A browser good enough to switch to for everyday browsing.',
    done: [],
    progress: 0,
    summary: 'Import checked on real profiles, memory measured, user scripts.',
    status: 'later',
    items: ['Import checked on real profiles', 'Memory measured', 'User scripts'],
  },
  {
    n: 5,
    name: 'Remove Servo',
    outcome: 'The Servo code is deleted once nothing needs it.',
    done: [],
    progress: 0,
    summary: 'The Servo prototype goes once nothing needs it.',
    status: 'later',
    items: ['The Servo prototype removed once nothing needs it'],
  },
];

// What is being worked on right now, shown at the top of the roadmap
export const focus = 'Testing the Gecko build on Windows, then the first signed public release.';

// The Gantt chart on the roadmap page: where each phase sits on a relative scale, in rough units of work,
// 0 being today. An estimate of the order and overlap, not a schedule: no dates until they can be kept.
export const spans = { 1: [-4, -0.8], 2: [-3.2, -0.1], 3: [-0.5, 3], 4: [2.5, 6.5], 5: [5.5, 9] };
export const scale = { from: -4, to: 10, bands: [['Now', 0], ['Next', 3], ['Later', 7]] };

export const statusLabel = { done: 'Done', now: 'Started', next: 'Up next', later: 'Planned' };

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
    milestone: 'Gecko',
    date: '2026-12-03',
    title: 'Hune moves to Gecko',
    summary: 'Hune now runs on Gecko, the engine behind Firefox, with Hune’s own interface on top. Servo could not yet play adaptive video, hold calls or play DRM, so the engine changed. The Servo prototype stays only until nothing needs it.',
    points: ['Vertical tabs, spaces, Glance and split view, day and night themes', 'Strict tracking protection by default, uBlock Origin set to install on first start', 'Tabs that sleep and give their memory back', 'Twelve languages built in, picked at first start', 'Import from Firefox and Chromium browsers, checked on hand-made profiles so far', 'A Windows build made and checked automatically; hand tests on Windows come next'],
    sha: '417492f',
  },
  {
    milestone: 'Prototype',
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
