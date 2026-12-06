// SPDX-License-Identifier: MPL-2.0
//
// Tests of the first launch window (design/refonte/PLAN.md, T8):
// hune/chrome/modules/HuneFirstRun.sys.mjs (the very file Hune loads, with
// fake Gecko services where it needs them), its wiring in
// NoranekoStartup.sys.mts, the welcome page's steps, and B8 (no private
// browsing shortcut made, the uninstaller removes any).
//
//   deno test -A hune/firstrun_test.ts

import { assert, assertEquals } from "@std/assert";
import * as path from "@std/path";
import {
  addTabs,
  closePlan,
  DONE_PREF,
  FEATURES,
  HEIGHT,
  MAX_TABS,
  openModal,
  setupSpaces,
  shouldOpen,
  SHOWN_PREF,
  spaceNames,
  SPACES_EVENT,
  tabsFromSession,
  WIDTH,
  WINDOW_URL,
} from "./chrome/modules/HuneFirstRun.sys.mjs";

const HERE = path.dirname(path.fromFileUrl(import.meta.url));
const read = (rel: string) =>
  Deno.readTextFileSync(path.join(HERE, rel)).replace(/^﻿/, "");

const NEW_PROFILE = {
  done: false,
  shown: false,
  mode: "auto",
  initialLaunch: true,
  automation: false,
  headless: false,
};

Deno.test("CA-01 : the window opens on the first launch of a new profile only", () => {
  assert(shouldOpen(NEW_PROFILE));
  assert(!shouldOpen({ ...NEW_PROFILE, done: true }), "welcome finished");
  assert(!shouldOpen({ ...NEW_PROFILE, shown: true }), "welcome shown before");
  assert(
    !shouldOpen({ ...NEW_PROFILE, initialLaunch: false }),
    "a second command line (Hune already running)",
  );
});

Deno.test("CA-01 : not under automation or headless, unless asked", () => {
  assert(!shouldOpen({ ...NEW_PROFILE, automation: true }));
  assert(!shouldOpen({ ...NEW_PROFILE, headless: true }));
  assert(
    shouldOpen({
      ...NEW_PROFILE,
      automation: true,
      headless: true,
      mode: "always",
    }),
  );
  assert(!shouldOpen({ ...NEW_PROFILE, mode: "never" }));
  assert(
    !shouldOpen({ ...NEW_PROFILE, mode: "always", done: true }),
    "always still means once",
  );
});

Deno.test("CA-01 : a 1080 x 700 window with minimise and close, no maximise", () => {
  assertEquals([WIDTH, HEIGHT], [1080, 700]);
  const features = FEATURES.split(",");
  for (const f of ["chrome", "dialog", "titlebar", "minimizable", "close"]) {
    assert(features.includes(f), `${f} missing`);
  }
  // A dialog has no maximise button unless it is resizable.
  assert(!features.some((f) => /^(resizable|maximize)/.test(f)), FEATURES);
  assert(
    features.includes(`width=${WIDTH}`) &&
      features.includes(`height=${HEIGHT}`),
  );
  assertEquals(WINDOW_URL, "chrome://hune-pages/content/welcome.html");
});

Deno.test("guard, source text: the window comes before the browser window", () => {
  const module = read("chrome/modules/HuneFirstRun.sys.mjs");
  // A command-line handler that sorts before Firefox's "m-browser".
  const entry = /HANDLER_ENTRY = "([^"]+)"/.exec(module)?.[1] ?? "";
  assert(entry && entry < "m-browser", entry);
  // Modal: the handler returns only once the window has closed.
  assert(/`\$\{FEATURES\},modal`/.test(module));
  assert(/enterLastWindowClosingSurvivalArea/.test(module));
  // Shown once: the tour no longer opens in the first tab
  // (hune-theme/index.ts reads hune.onboarding.shown).
  assert(/setBoolPref\(SHOWN_PREF, true\)/.test(module));
  const startup = read(
    "../browser-features/modules/modules/NoranekoStartup.sys.mts",
  );
  assert(
    /HuneFirstRun\.sys\.mjs"[\s\S]{0,40}\)\.register\(\)/.test(startup),
    "NoranekoStartup registers the first launch window",
  );
});

Deno.test("CA-01 : open tabs of a Firefox-family session, at most 300", () => {
  const state = {
    windows: [{
      tabs: [
        {
          index: 2,
          pinned: true,
          entries: [{ url: "https://a.example/" }, {
            url: "https://b.example/",
            title: "B",
          }],
        },
        { entries: [{ url: "about:newtab" }] },
        { entries: [{ url: "https://c.example/" }] },
        { entries: [] },
      ],
    }],
  };
  assertEquals(tabsFromSession(state), [
    { url: "https://b.example/", title: "B", pinned: true },
    { url: "https://c.example/", title: "https://c.example/", pinned: false },
  ]);
  const many = {
    windows: [{
      tabs: Array.from({ length: 400 }, (_, i) => ({
        entries: [{ url: `https://x.example/${i}` }],
      })),
    }],
  };
  assertEquals(tabsFromSession(many).length, MAX_TABS);
  assertEquals(tabsFromSession(null), []);
});

Deno.test("CA-01 : first spaces: ticked names, trimmed, no repeats, five at most", () => {
  assertEquals(
    spaceNames([
      { name: " Personal ", on: true },
      { name: "Work", on: true },
      { name: "Studies", on: false },
      { name: "", on: true },
      { name: "Work", on: true },
      { name: "x".repeat(60), on: true },
      { name: "A", on: true },
      { name: "B", on: true },
      { name: "C", on: true },
    ]),
    ["Personal", "Work", "x".repeat(40), "A", "B"],
  );
  assertEquals(spaceNames([{ name: "Personal", on: false }]), []);
});

type Listener = (subject: unknown) => void;

/** Fake Gecko services: one browser window, started or not. */
function fakeGecko(started: boolean) {
  const added: string[] = [];
  const events: string[] = [];
  const observers = new Map<string, Listener>();
  const win = {
    closed: false,
    gBrowserInit: { delayedStartupFinished: started },
    gBrowser: {
      addTab: (url: string) => {
        added.push(url);
        return { url };
      },
      pinTab: () => {},
    },
    document: {
      getElementById: (id: string) => (id === "hune-spaces" ? {} : null),
    },
    setTimeout: (fn: () => void) => fn(),
    CustomEvent: class {
      constructor(public type: string, public init: { detail: string }) {}
    },
    dispatchEvent: (e: { type: string; init: { detail: string } }) =>
      events.push(`${e.type} ${e.init.detail}`),
  };
  const g = globalThis as unknown as Record<string, unknown>;
  g.Services = {
    wm: { getEnumerator: () => [win] },
    obs: {
      addObserver: (fn: Listener, topic: string) => observers.set(topic, fn),
      removeObserver: (_fn: Listener, topic: string) => observers.delete(topic),
    },
    scriptSecurityManager: { getSystemPrincipal: () => ({}) },
  };
  return { win, added, events, observers };
}

Deno.test("CA-01 : imported tabs and spaces wait for the browser window", () => {
  const f = fakeGecko(false);
  assertEquals(addTabs([{ url: "https://a.example/", title: "A" }]), 1);
  setupSpaces(["Personal", "Work"]);
  assertEquals(f.added, [], "nothing before the browser window has started");
  assert(f.observers.has("browser-delayed-startup-finished"));
  f.win.gBrowserInit.delayedStartupFinished = true;
  f.observers.get("browser-delayed-startup-finished")?.(f.win);
  assertEquals(f.added, ["https://a.example/"]);
  assertEquals(f.events, [`${SPACES_EVENT} ["Personal","Work"]`]);
  assert(!f.observers.has("browser-delayed-startup-finished"));
});

Deno.test("CA-01 : from a page, tabs go to the browser window at once", () => {
  const f = fakeGecko(true);
  addTabs([{ url: "https://b.example/", title: "B" }]);
  assertEquals(f.added, ["https://b.example/"]);
  assertEquals(f.observers.size, 0);
});

Deno.test("guard, source text: six steps in the mock-up's order, each can be skipped", () => {
  const html = read("chrome/pages/welcome.html");
  const steps = [...html.matchAll(/class="step" data-step="(\w+)"/g)].map((m) =>
    m[1]
  );
  assertEquals(steps, [
    "theme",
    "language",
    "import",
    "search",
    "adblock",
    "spaces",
  ]);
  const js = read("chrome/pages/welcome.js");
  assert(
    js.includes(`["${steps.join('", "')}"]`),
    "STEP_ORDER follows the page",
  );
  assert(
    /skip\.addEventListener\("click", \(\) => show\(index \+ 1\)\)/.test(js),
  );
  // uBlock Origin ticked by default, can be unticked.
  assert(/id="adblock" checked/.test(html));
  // Then Hune opens on one tab: the window closes, the browser window opens
  // with its own first tab.
  assert(/if \(inWindow\) \{\s*window\.close\(\);/.test(js));
});

Deno.test("guard, source text: import: history 90 days by default, passwords only if ticked", () => {
  const js = read("chrome/pages/import.js");
  const welcome = js.slice(js.indexOf("async function mountWelcome"));
  assert(/input\.checked = kind !== "passwords";/.test(welcome));
  assert(/\[\["90", "Last 90 days"\], \["all", "Everything"\]\]/.test(welcome));
  assert(/days === "all" \? null : core\.HISTORY_DAYS_DEFAULT/.test(welcome));
  // The file picker opens from the button only (createPasswordStep).
  assert(/core\.createPasswordStep\(/.test(welcome));
  // Each browser's icon read from its installed program.
  assert(/browserIcon\(source\.key\)/.test(welcome));
});

Deno.test("guard, source text: ads step: the switches Hune really has, on by default", () => {
  const js = read("chrome/pages/welcome.js");
  // Hune's own banner hiding (Firefox 161 has no cookie banner service).
  assert(/BANNERS_PREF = "hune\.cookies\.hideBanners"/.test(js));
  assert(/getBoolPref\(BANNERS_PREF, true\)/.test(js));
  assert(!/cookiebanners\.service/.test(js + read("prefs/firstrun.js")));
  // Strict shown on before hune-privacy has applied it, and a choice made
  // here is not overwritten by it.
  assert(
    /!Services\.prefs\.getBoolPref\("hune\.privacy\.strictApplied", false\)/
      .test(js),
  );
  assert(/setBoolPref\("hune\.privacy\.strictApplied", true\)/.test(js));
});

Deno.test("guard, source text: B8: no private browsing shortcut made by Hune's first start", () => {
  const prefs = read("prefs/firstrun.js");
  assert(
    /pref\("browser\.privacySegmentation\.createdShortcut", true\);/.test(
      prefs,
    ),
  );
  assert(/pref\("hune\.firstrun\.window", "auto"\);/.test(prefs));
});

Deno.test("guard, source text: B8: the uninstaller removes Hune's private browsing shortcuts", () => {
  const iss = read("installer/hune.iss");
  assert(/procedure RemovePrivateShortcuts\(App: String\);/.test(iss));
  const post = iss.slice(
    iss.indexOf("if CurUninstallStep = usPostUninstall then"),
  );
  assert(/RemovePrivateShortcuts\(App\);/.test(post), "called after uninstall");
  assert(/\{userprograms\}/.test(iss));
  assert(/'private_browsing\.exe'/.test(iss));
  const smoke = read("installer/smoke.ps1");
  assert(/private browsing shortcut removed/.test(smoke));
  assert(/another browser's private browsing shortcut kept/.test(smoke));
});

Deno.test("CA-01 : the close button keeps the choices, uBlock Origin by its box", () => {
  // Nothing touched: the defaults (box ticked), no spaces.
  assertEquals(
    closePlan({
      importing: false,
      adblockTicked: true,
      spacesConfirmed: false,
    }),
    { ask: false, adblock: true, spaces: false },
  );
  assertEquals(
    closePlan({
      importing: false,
      adblockTicked: false,
      spacesConfirmed: false,
    }),
    { ask: false, adblock: false, spaces: false },
  );
  assertEquals(
    closePlan({ importing: false, adblockTicked: true, spacesConfirmed: true }),
    { ask: false, adblock: true, spaces: true },
  );
});

Deno.test("CA-01 : the close button during an import asks instead of closing", () => {
  assertEquals(
    closePlan({ importing: true, adblockTicked: true, spacesConfirmed: true }),
    { ask: true, adblock: false, spaces: false },
  );
});

Deno.test("CA-01 : a window that cannot open leaves the welcome to the first tab", () => {
  const prefs = new Map<string, boolean>();
  const calls: string[] = [];
  const g = globalThis as unknown as Record<string, unknown>;
  g.Services = {
    prefs: {
      setBoolPref: (n: string, v: boolean) => prefs.set(n, v),
    },
    wm: { getEnumerator: () => [] },
    ww: {
      registerNotification: () => calls.push("register"),
      unregisterNotification: () => calls.push("unregister"),
      openWindow: () => {
        throw new Error("no window");
      },
    },
    startup: {
      enterLastWindowClosingSurvivalArea: () => calls.push("enter"),
      exitLastWindowClosingSurvivalArea: () => calls.push("exit"),
    },
  };
  const error = console.error;
  console.error = () => {};
  try {
    assertEquals(openModal(), false);
  } finally {
    console.error = error;
  }
  // Not shown: hune-theme opens the welcome in the first tab.
  assertEquals(prefs.get(SHOWN_PREF), false);
  assertEquals(prefs.has(DONE_PREF), false);
  assertEquals(calls, ["register", "enter", "unregister", "exit"]);
});
