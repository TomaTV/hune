/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Hune's addresses: the final route table of the redesign
 * (design/refonte/PLAN.md, T0). `hune://<name>/<section>` typed in the
 * address bar opens the page's about: address (a real hune: protocol would
 * need C++ in the engine, JOURNAL.md G9), and the address bar shows
 * `hune://<name>/<section>` again while the page is open. Hune's page files
 * are registered as about: pages from this table at startup
 * (NoranekoStartup.sys.mts).
 *
 * A page task fills its page file, then in its own route removes `until`
 * and moves its entries of `pending` into `redirects`.
 */
export interface HuneRoute {
  /** The about: address of Hune's page. */
  about: string;
  /** Hune's page file in hune/chrome/pages/, registered as `about`. None
   *  for a Firefox page Hune keeps (about:config). */
  file?: string;
  /** Firefox's or Floorp's about: pages that open Hune's page instead
   *  (registered to the same file) and show its hune:// address. */
  redirects?: string[];
  /** Redirects that wait for a task of the redesign (about: → task). */
  pending?: Record<string, string>;
  /** While Hune's page waits for its task, the about: page hune://<name>
   *  opens instead; it shows the hune:// address too. */
  until?: string;
  /** Not shown as hune://: pages the address bar leaves empty. */
  hidden?: boolean;
}

export const HUNE_ROUTES: Record<string, HuneRoute> = {
  settings: {
    about: "about:settings",
    file: "settings.html",
    redirects: ["about:hub", "about:preferences"],
  },
  history: { about: "about:history", file: "history.html" },
  bookmarks: { about: "about:bookmarks", file: "bookmarks.html" },
  downloads: {
    about: "about:hune-downloads",
    file: "downloads.html",
    pending: { "about:downloads": "T5" },
    until: "about:downloads",
  },
  passwords: {
    about: "about:hune-passwords",
    file: "passwords.html",
    pending: { "about:logins": "T5" },
    until: "about:logins",
  },
  extensions: {
    about: "about:hune-extensions",
    file: "extensions.html",
    pending: { "about:addons": "T6" },
    until: "about:addons",
  },
  // T7 renames usage.* to memory.*; about:usage stays its address.
  memory: { about: "about:usage", file: "usage.html" },
  config: { about: "about:config" },
  test: { about: "about:hune-test", file: "hune-test.html" },
  newtab: { about: "about:newtab", hidden: true },
  welcome: { about: "about:welcome", hidden: true },
};

/** Older names still typed: hune://hub was Floorp's hub, now settings. */
export const HUNE_ALIASES: Record<string, string> = { hub: "settings" };

/** The ten sections of hune://settings, in the order of its nav. */
export const SETTINGS_SECTIONS = [
  "general",
  "appearance",
  "tabs",
  "search",
  "privacy",
  "passwords",
  "downloads",
  "shortcuts",
  "advanced",
  "about",
];

/** Firefox's preference panes (about:preferences#<pane>) → Hune's sections.
 *  The settings page keeps a copy (HuneSettingsCore.mjs); hune/settings_test.ts
 *  compares them. */
export const PREFERENCE_PANES: Record<string, string> = {
  general: "general",
  home: "appearance",
  sync: "general",
  search: "search",
  privacy: "privacy",
  containers: "tabs",
  experimental: "advanced",
  morefrommozilla: "about",
};

/** Anchors that name a section more precisely than their pane. */
export const PREFERENCE_ANCHORS: Record<string, string> = {
  "privacy-logins": "passwords",
  logins: "passwords",
  "general-downloads": "downloads",
  downloads: "downloads",
  filesandapplications: "downloads",
};

/** Section of hune://settings for a Firefox pane or anchor ("" if none). */
export function settingsSection(ref: string): string {
  const name = ref.replace(/^#/, "").replace(/^pane/i, "").toLowerCase();
  if (SETTINGS_SECTIONS.includes(name)) return name;
  if (Object.hasOwn(PREFERENCE_ANCHORS, name)) return PREFERENCE_ANCHORS[name];
  const pane = name.split("-")[0];
  return Object.hasOwn(PREFERENCE_PANES, pane) ? PREFERENCE_PANES[pane] : "";
}

function route(name: string): HuneRoute | null {
  const n = Object.hasOwn(HUNE_ALIASES, name) ? HUNE_ALIASES[name] : name;
  return Object.hasOwn(HUNE_ROUTES, n) ? HUNE_ROUTES[n] : null;
}

/** The about: address hune://<name> opens today. */
export function pageFor(name: string): string {
  const r = route(name);
  if (!r) throw new Error(`no hune:// page named ${name}`);
  return r.until ?? r.about;
}

/** A typed hune:// address: name, /section, ?query, #anchor. The new tab
 *  page's search (hune/chrome/pages/newtab.js) uses the same pattern. */
export const HUNE_ADDRESS =
  /^hune:\/{0,2}([a-z-]+)((?:\/[\w-]+)*)\/?(\?[^#\s]*)?(#\S*)?$/i;

/** about: address for a typed hune:// address, or null if it is not one.
 *  `hune://settings/privacy` opens `about:settings#privacy`. */
export function huneToAbout(typed: string): string | null {
  const m = HUNE_ADDRESS.exec(typed.trim());
  if (!m) return null;
  const name = m[1].toLowerCase();
  if (!route(name)) return null;
  const section = m[2].slice(1).toLowerCase();
  return pageFor(name) + (m[3] ?? "") + (section ? `#${section}` : m[4] ?? "");
}

/** Name of the hune:// page an about: page name belongs to, or null. */
function owner(aboutName: string): { name: string; firefox: boolean } | null {
  const about = `about:${aboutName}`;
  for (const [name, r] of Object.entries(HUNE_ROUTES)) {
    if (r.hidden) continue;
    if (r.about === about || r.until === about) return { name, firefox: false };
    if (r.redirects?.includes(about)) {
      return { name, firefox: about === "about:preferences" };
    }
  }
  return null;
}

/** The address the bar shows for an about: address: `hune://<name>` with
 *  its section, or null for a page that is not one of Hune's. */
export function shownAddress(spec: string): string | null {
  const m = /^about:([a-z-]+)(\?[^#]*)?(#.*)?$/i.exec(spec.trim());
  if (!m) return null;
  const o = owner(m[1].toLowerCase());
  if (!o) return null;
  const ref = (m[3] ?? "").slice(1);
  const section = o.firefox ? settingsSection(ref) : ref;
  return `hune://${o.name}${section ? `/${section}` : ""}${m[2] ?? ""}`;
}

/** Hune's page files to register as about: pages (about: name → file):
 *  each page and its active redirects. */
export function huneAboutPages(): Record<string, string> {
  const pages: Record<string, string> = {};
  for (const r of Object.values(HUNE_ROUTES)) {
    if (!r.file) continue;
    for (const about of [r.about, ...(r.redirects ?? [])]) {
      pages[about.slice("about:".length)] = r.file;
    }
  }
  return pages;
}
