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
    homeSummary: 'A window, an address bar, tabs, and the test that the interface can be drawn in HTML and CSS.',
    status: 'done',
    items: ['Servo in a window', 'An address bar', 'Tabs', 'The transparency test: a see-through interface page drawn over the content'],
  },
  {
    n: 2,
    name: 'Gecko switch',
    outcome: 'Hune on Gecko, the engine behind Firefox, with its own interface.',
    done: ['Gecko with Hune’s interface', 'Day and night themes, vertical tabs, spaces', 'Onboarding and settings', 'Mods', 'Signed releases and security-update tracking'],
    progress: 100,
    summary: 'Hune’s theme, layout, spaces, onboarding, settings and mods on Gecko. Built and checked by machine on Windows, and the installer tried on a real Windows 11 PC; hand tests of the interface still to come.',
    status: 'done',
    items: ['Gecko with Hune’s interface', 'Day and night themes, vertical tabs, spaces', 'Onboarding and settings', 'Mods', 'Signed releases and security-update tracking'],
  },
  {
    n: 3,
    name: 'First public build',
    outcome: 'Windows tests passed, a signed release, and this site pointing at it.',
    done: [],
    progress: 0,
    summary: 'The automatic Windows tests pass; hand tests, a signed release and the landing page update remain.',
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
    homeName: 'Clean-up',
    homeSummary: 'The first prototype’s code is removed once nothing needs it.',
    status: 'later',
    items: ['The Servo prototype removed once nothing needs it'],
  },
];

// What is being worked on right now, shown at the top of the roadmap
export const focus = 'Hand-testing the Gecko build on Windows, then the first signed public release.';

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
    date: '2026-12-04',
    title: 'A Windows installer and a full test pass',
    summary: 'Hune now has a Windows installer that needs no administrator rights, and the whole Windows test pass runs green. No signed release is published yet, so there is nothing to download for now.',
    points: ['A per-user installer: Start menu shortcut, listed in Default apps, never set as the default on its own, and a clean uninstall that keeps your profile', 'The installer is not signed yet, so Windows SmartScreen warns', 'Updates that download only the files that changed, built and tested, with no update server live yet', 'Every connection Hune makes by itself is listed in the repository, with how to turn it off'],
    sha: '2798738',
  },
  {
    milestone: 'Gecko',
    date: '2026-12-03',
    title: 'Hune moves to Gecko',
    summary: 'Hune now runs on Gecko, the engine behind Firefox, with Hune’s own interface on top. Servo could not yet play adaptive video, hold calls or play DRM, so the engine changed. The Servo prototype stays only until nothing needs it.',
    points: ['Vertical tabs, spaces, Glance and split view, day and night themes', 'Strict tracking protection by default, uBlock Origin set to install on first start', 'Tabs that sleep and give their memory back', 'Twelve languages built in, picked at first start', 'Import from Firefox and Chromium browsers, tried on a real Zen profile and hand-made ones; real Firefox and Chrome profiles still to try', 'A Windows build made and checked automatically; hand tests on Windows come next'],
    sha: '417492f',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'A prototype you can use',
    summary: 'The Servo prototype grew into something usable: pages can ask and confirm again, Ctrl+Tab shows your recent tabs, compact mode hands the whole window to the page, and a profile on disk keeps your sign-ins and settings across restarts.',
    points: ['Alert, confirm and prompt in Hune’s own style, per tab', 'Ctrl+Tab cards in the order you used them', 'Compact mode with Ctrl+Shift+S, panels on hover', 'Cookies, site storage and settings kept across restarts', 'YouTube pages load (video playback still needs work in Servo)'],
    sha: 'dfd2a00',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'A window, an address bar and tabs',
    summary: 'Hune draws its own window, with a sidebar for tabs, an address bar that takes you places, and tabs that share one renderer so each extra tab costs a few megabytes. The interface is HTML and CSS, drawn over the page with real transparency.',
    points: ['A frameless window you can move, resize and maximise', 'A see-through sidebar and toolbar over a live page', 'Addresses and searches from one field, with bangs', 'A vertical tab list: open, close, switch, drag to reorder'],
    sha: '881bb90',
  },
  {
    milestone: 'Prototype',
    date: '2026-12-02',
    title: 'Servo in a window',
    summary: 'The first Hune code: a Rust workspace where Servo opens a real page in its own window on Windows, with audio, video and WebGL. Builds are quick to repeat, and every library shipped next to the browser comes with its licence.',
    points: ['A page rendered by Servo in a Hune window', 'Audio and video through GStreamer', 'A build guide for contributors', 'Third-party notices next to the program'],
    sha: '350cdee',
  },
  {
    milestone: 'Identity',
    date: '2026-12-02',
    title: 'The site and the roadmap',
    summary: 'Hune has a home: the dune and the wordmark, the idea in one statement, light, fast and private from day to night, with a roadmap and these notes.',
    points: ['Day by default, night one click away', 'A new typeface, Red Hat Display', 'Roadmap and release notes pages', 'Open source under MPL-2.0'],
    sha: '9c82710',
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
