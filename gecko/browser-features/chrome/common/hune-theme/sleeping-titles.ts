/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Sleeping tabs on Hune's own pages (new tab, settings, history...) show
// the title saved with the session, in the language of the day it was
// saved. After a language change (now, or before a restart) they would
// keep it until they wake. This gives them the title their page would
// have today, from the pages' own dictionaries (hune/chrome/pages/
// locales/*.js, same keys as the pages' <title>), without waking them.

import { huneLang } from "./locale.ts";

/** Hune's pages, by address, with their English <title>. */
export const HUNE_PAGE_TITLES: Record<string, string> = {
  "about:newtab": "New tab",
  "about:home": "New tab",
  "about:welcome": "Welcome to Hune",
  "about:settings": "Settings",
  "about:history": "History",
  "about:bookmarks": "Bookmarks",
  "about:usage": "Memory",
};

type Dict = Record<string, string>;

/**
 * The title a sleeping tab at `url` should show in a language whose page
 * dictionary is `dict` (empty for English); null when the address is not
 * one of Hune's pages. The address may carry a query or a fragment.
 */
export function sleepingTitle(url: string, dict: Dict): string | null {
  const page = url.split(/[?#]/)[0].toLowerCase();
  const en = HUNE_PAGE_TITLES[page];
  if (!en) return null;
  return Object.hasOwn(dict, en) ? dict[en] : en;
}

const dicts = new Map<string, Dict>();

/** The dictionary of Hune's pages for a language, loaded once. */
function pageDict(lang: string): Dict {
  if (lang === "en") return {};
  const known = dicts.get(lang);
  if (known) return known;
  let dict: Dict = {};
  try {
    const scope = { HuneLocales: {} as Record<string, Dict> };
    (scope as unknown as { globalThis: unknown }).globalThis = scope;
    Services.scriptloader.loadSubScript(
      `chrome://hune-pages/content/locales/${lang}.js`,
      scope,
    );
    dict = scope.HuneLocales[lang] ?? {};
  } catch (e) {
    console.error("[HuneTheme] page titles", lang, e);
  }
  dicts.set(lang, dict);
  return dict;
}

interface TabLike extends Element {
  linkedBrowser?: { currentURI?: { spec: string } };
}
interface TabBrowserLike {
  tabs: TabLike[];
  tabContainer: EventTarget;
  setInitialTabTitle?(
    tab: Element,
    title: string,
    opts?: { isContentTitle?: boolean },
  ): void;
}

interface SessionStoreLike {
  getTabState(tab: Element): string;
}

/** The address a tab is on, asleep or awake. */
function tabUrl(tab: TabLike): string {
  const ss = (globalThis as unknown as { SessionStore?: SessionStoreLike })
    .SessionStore;
  try {
    if (!ss) throw new Error("no SessionStore");
    const state = JSON.parse(ss.getTabState(tab)) as {
      entries?: Array<{ url?: string }>;
      index?: number;
    };
    const entries = state.entries ?? [];
    const entry = entries[(state.index ?? entries.length) - 1];
    if (entry?.url) return entry.url;
  } catch (_) { /* below */ }
  return tab.linkedBrowser?.currentURI?.spec ?? "";
}

/** Gives one sleeping tab its title in today's language. */
function retitle(gb: TabBrowserLike, tab: TabLike, dict: Dict): void {
  if (!tab.hasAttribute("pending")) return;
  const title = sleepingTitle(tabUrl(tab), dict);
  if (title && tab.getAttribute("label") !== title) {
    // What SessionStore itself calls for a sleeping tab's saved title.
    gb.setInitialTabTitle?.(tab, title, { isContentTitle: true });
  }
}

/**
 * Keeps the titles of sleeping tabs on Hune's pages in the language of
 * the menus: when the session restores them, and when the language
 * changes. Returns the cleanup.
 */
export function sleepingTitles(gb: TabBrowserLike): () => void {
  const onRestoring = (e: Event) => {
    const tab = e.target as TabLike;
    // SessionStore sets the saved title right after this event.
    globalThis.setTimeout(() => retitle(gb, tab, pageDict(huneLang())), 0);
  };
  const all = () => {
    const dict = pageDict(huneLang());
    for (const tab of gb.tabs) retitle(gb, tab, dict);
  };
  const observer = { observe: all };
  gb.tabContainer.addEventListener("SSTabRestoring", onRestoring);
  Services.obs.addObserver(observer, "intl:app-locales-changed");
  all();
  return () => {
    gb.tabContainer.removeEventListener("SSTabRestoring", onRestoring);
    Services.obs.removeObserver(observer, "intl:app-locales-changed");
  };
}
