// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { parseShortcuts, SPACE_KEYS } from "../shortcuts.ts";
import {
  compactChoice,
  compactPrefs,
  dayGroups,
  earlierSleepers,
  isCompactShortcut,
  isPaletteShortcut,
  nextMode,
  parseAnimationMs,
  parseCompactMode,
  parseMode,
  parseTopbarMode,
  parseUrlbarPosition,
  resolveTheme,
  sidebarHead,
  SPACE_NUMBER_KEYS,
  spaceIndexForKey,
  spaceShortcut,
} from "../controller.ts";
import { pickLang, tr, trCount } from "../locale.ts";
import {
  domainOf,
  opensLayoutMenu,
  parseUrlbarAlign,
  parseUrlbarWidth,
  placeUrlbar,
} from "../topbar.ts";
import { sleepingTitle } from "../sleeping-titles.ts";
import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testParseMode(): void {
  assertEquals(parseMode("day"), "day", "day stays day");
  assertEquals(parseMode("night"), "night", "night stays night");
  assertEquals(parseMode("system"), "system", "system stays system");
  assertEquals(parseMode("purple"), "system", "unknown falls back");
  assertEquals(parseMode(undefined), "system", "missing falls back");
}

function testResolveTheme(): void {
  assertEquals(resolveTheme("system", true), "night", "dark system");
  assertEquals(resolveTheme("system", false), "day", "light system");
  assertEquals(resolveTheme("day", true), "day", "manual day wins");
  assertEquals(resolveTheme("night", false), "night", "manual night wins");
}

function testNextMode(): void {
  assertEquals(nextMode("system"), "day", "system -> day");
  assertEquals(nextMode("day"), "night", "day -> night");
  assertEquals(nextMode("night"), "system", "night -> system");
}

function testCompactShortcut(): void {
  const key = (k: string, ctrl: boolean, shift: boolean, alt = false) => ({
    key: k,
    ctrlKey: ctrl,
    metaKey: false,
    shiftKey: shift,
    altKey: alt,
  });
  assertEquals(isCompactShortcut(key("b", true, false)), true, "Ctrl+B");
  assertEquals(isCompactShortcut(key("B", true, true)), false, "Ctrl+Shift+B");
  assertEquals(isCompactShortcut(key("b", true, false, true)), false, "+Alt");
  assertEquals(isCompactShortcut(key("b", false, false)), false, "B alone");
  assertEquals(isCompactShortcut(key("s", true, false)), false, "Ctrl+S");
  assertEquals(parseCompactMode("top"), "top", "top");
  assertEquals(parseCompactMode("left"), "left", "left");
  assertEquals(parseCompactMode("other"), "full", "unknown is full");
  assertEquals(isPaletteShortcut(key("k", true, false)), true, "Ctrl+K");
  assertEquals(isPaletteShortcut(key("K", true, true)), false, "Ctrl+Shift+K");
}

function testDayGroups(): void {
  const now = new Date(2026, 11, 2, 21, 0).getTime();
  const today = new Date(2026, 11, 2, 9, 0).getTime();
  const yesterday = new Date(2026, 11, 1, 23, 0).getTime();
  assertEquals(
    dayGroups([today, today, yesterday, yesterday], now).join(","),
    "Today,,Earlier,",
    "one heading per group",
  );
  assertEquals(
    dayGroups([yesterday, today], now).join(","),
    "Earlier,Today",
    "older tab first",
  );
  assertEquals(dayGroups([], now).length, 0, "no tabs");
}

function testLocale(): void {
  assertEquals(pickLang("fr"), "fr", "French menus");
  assertEquals(pickLang("de"), "de", "German menus");
  assertEquals(pickLang("pt-BR"), "pt", "region dropped");
  assertEquals(pickLang("zh-CN"), "zh", "Chinese");
  assertEquals(pickLang("en-US"), "en", "English menus");
  assertEquals(pickLang("sv-SE"), "en", "English otherwise");
  assertEquals(pickLang(undefined), "en", "nothing known");
  assertEquals(tr("Today", "ar"), "اليوم", "Arabic");
  assertEquals(tr("Today", "fr"), "Aujourd'hui", "translated");
  assertEquals(tr("Today", "en"), "Today", "English kept");
  assertEquals(tr("Unknown words", "fr"), "Unknown words", "falls back");
}

function testUrlbarAlignAndWidth(): void {
  const card = { left: 260, right: 1600 };
  const left = placeUrlbar(card, 100, 1500, 720, 8, "left");
  assertEquals(left.left, 260, "CA-01 : left starts with the page");
  const centre = placeUrlbar(card, 100, 1500, 720, 8, "center");
  assertEquals(centre.left, 260 + (1492 - 260 - 720) / 2, "CA-01 : centre");
  const right = placeUrlbar(card, 100, 1500, 720, 8, "right");
  assertEquals(
    right.left + right.width,
    1492,
    "CA-01 : right ends at the buttons",
  );
  assertEquals(
    placeUrlbar(card, 100, 1500, 900).width,
    900,
    "CA-01 : width pref",
  );
  const tight = placeUrlbar(
    { left: 260, right: 700 },
    100,
    900,
    720,
    8,
    "right",
  );
  assertEquals(tight.left, 260, "CA-01 : no room to move");
  assertEquals(parseUrlbarAlign("center"), "center", "CA-01 : align center");
  assertEquals(parseUrlbarAlign("x"), "left", "CA-01 : align default");
  assertEquals(parseUrlbarWidth(100), 360, "CA-01 : width floor");
  assertEquals(parseUrlbarWidth(5000), 1200, "CA-01 : width ceiling");
  assertEquals(parseUrlbarWidth("a"), 720, "CA-01 : width default");
  assertEquals(
    domainOf("https://www.example.org/a/b?c=1"),
    "example.org",
    "CA-01 : domain only",
  );
  assertEquals(domainOf("about:newtab"), "", "CA-01 : no domain on about:");
}

function testPlaceUrlbar(): void {
  // Wide window: on the card's left edge, 720 wide.
  const wide = placeUrlbar({ left: 260, right: 1600 }, 100, 1500);
  assertEquals(wide.width, 720, "full width");
  assertEquals(wide.left, 260, "starts with the page");
  // Narrow window: never left of the card, never into the right buttons.
  const narrow = placeUrlbar({ left: 260, right: 1000 }, 100, 900);
  assertEquals(narrow.left, 260, "starts at the card");
  assertEquals(narrow.width, 632, "stops before the buttons");
  // Left buttons over the card (sidebar hidden): after them.
  const hidden = placeUrlbar({ left: 8, right: 900 }, 90, 800);
  assertEquals(hidden.left, 98, "after the left buttons");
  // No room at all.
  assertEquals(placeUrlbar({ left: 0, right: 10 }, 50, 40).width, 0, "none");
}

function testEarlierSleepers(): void {
  const now = new Date(2026, 11, 3, 15).getTime();
  const old = new Date(2026, 11, 1, 9).getTime();
  const t = (
    time: number,
    asleep: boolean,
    inFolder = false,
    selected = false,
  ) => ({ time, asleep, inFolder, selected });
  assertEquals(
    earlierSleepers(
      [
        t(now, true),
        t(old, true),
        t(old, false),
        t(old, true, true),
        t(old, true, false, true),
      ],
      now,
    ).join(","),
    "false,true,false,false,false",
    "only old sleeping tabs outside folders fold",
  );
}

function testTrCount(): void {
  assertEquals(trCount(1, "{n} tab", "{n} tabs", "en"), "1 tab", "en one");
  assertEquals(trCount(3, "{n} tab", "{n} tabs", "en"), "3 tabs", "en other");
  assertEquals(trCount(3, "{n} tab", "{n} tabs", "ru"), "3 вкладки", "ru few");
  assertEquals(trCount(5, "{n} tab", "{n} tabs", "ru"), "5 вкладок", "ru many");
  assertEquals(
    trCount(21, "{n} tab", "{n} tabs", "ru"),
    "21 вкладка",
    "ru one",
  );
  assertEquals(trCount(2, "{n} tab", "{n} tabs", "ar"), "لسانان", "ar two");
}

function testSleepingTitle(): void {
  const fr = { "History": "Historique", "New tab": "Nouvel onglet" };
  assertEquals(
    sleepingTitle("about:history", fr),
    "Historique",
    "about:history",
  );
  assertEquals(
    sleepingTitle("about:newtab#top", fr),
    "Nouvel onglet",
    "about:newtab#top",
  );
  assertEquals(
    sleepingTitle("about:settings?pane=look", fr),
    "Settings",
    "about:settings?pane=look",
  );
  assertEquals(sleepingTitle("about:history", {}), "History", "about:history");
  assertEquals(
    sleepingTitle("https://example.org/", fr),
    null,
    "https://example.org/",
  );
  assertEquals(
    sleepingTitle("about:preferences", fr),
    null,
    "about:preferences",
  );
}

function testParseShortcuts(): void {
  const p = (v: unknown) => JSON.stringify(parseShortcuts(JSON.stringify(v)));
  assertEquals(p({}), "{}", "empty");
  assertEquals(parseShortcuts("not json") && "{}", "{}", "bad json");
  assertEquals(
    p({ palette: { key: "J", modifiers: "accel,shift" } }),
    '{"palette":{"key":"J","modifiers":"accel,shift"}}',
    "a changed shortcut",
  );
  assertEquals(p({ compact: "off" }), '{"compact":"off"}', "turned off");
  assertEquals(
    p({ history: { keycode: "VK_F6", modifiers: "" } }),
    '{"history":{"keycode":"VK_F6","modifiers":""}}',
    "a function key alone",
  );
  assertEquals(
    p({ palette: { key: "J", modifiers: "" } }),
    "{}",
    "no modifier",
  );
  assertEquals(
    p({ palette: { key: "J", modifiers: "shift" } }),
    "{}",
    "Shift alone types a capital",
  );
  assertEquals(
    p({ palette: { key: "JJ", modifiers: "accel" } }),
    "{}",
    "two keys",
  );
  assertEquals(
    p({ palette: { key: "J", modifiers: "accel,hyper" } }),
    "{}",
    "unknown modifier",
  );
  assertEquals(
    p({ downloads: { key: "J", modifiers: "accel" } }),
    "{}",
    "not one of Hune's",
  );
}

function testAnimationAndSpaceKeys(): void {
  assertEquals(parseAnimationMs(undefined), 240, "default");
  assertEquals(parseAnimationMs(0), 0, "off");
  assertEquals(parseAnimationMs(160), 160, "fast");
  assertEquals(parseAnimationMs(240), 240, "default step");
  assertEquals(parseAnimationMs(320), 320, "soft");
  assertEquals(parseAnimationMs(220), 240, "old default: nearest step");
  assertEquals(parseAnimationMs(200), 160, "a tie takes the shorter");
  assertEquals(parseAnimationMs(99999), 320, "capped at the softest");
  assertEquals(parseAnimationMs(-5), 0, "never negative");
  assertEquals(parseAnimationMs("fast"), 240, "not a number");
  const ids = SPACE_KEYS.map((k) => k.id).join();
  assertEquals(ids, "hune-key-space-next,hune-key-space-prev", "space keys");
  assertEquals(SPACE_KEYS[0].modifiers, "accel,alt", "Ctrl+Alt+arrows");
}

function testLayoutMenuChoices(): void {
  assertEquals(compactChoice(false, "full"), "off", "off whatever the mode");
  assertEquals(compactChoice(true, "left"), "sidebar", "sidebar only");
  assertEquals(compactChoice(true, "full"), "all", "top bar too");
  assertEquals(compactChoice(true, "top"), "all", "old top-only mode");
  assertEquals(
    JSON.stringify(compactPrefs("sidebar", "full")),
    '{"enabled":true,"mode":"left"}',
    "hide the sidebar",
  );
  assertEquals(
    JSON.stringify(compactPrefs("all", "left")),
    '{"enabled":true,"mode":"full"}',
    "hide the top bar too",
  );
  assertEquals(
    JSON.stringify(compactPrefs("off", "full")),
    '{"enabled":false,"mode":"full"}',
    "off keeps the mode for Ctrl+B",
  );
  assertEquals(parseUrlbarPosition("sidebar"), "sidebar", "address side");
  assertEquals(parseUrlbarPosition("bottom"), "top", "unknown: on top");
  assertEquals(parseTopbarMode("hidden"), "hidden", "hidden");
  assertEquals(parseTopbarMode("slim"), "normal", "unknown: normal");
}

function testSidebarHead(): void {
  assertEquals(
    JSON.stringify(sidebarHead("top", "hidden")),
    '{"buttons":[],"urlbar":false}',
    "address on top: the head is empty, whatever the top bar mode",
  );
  assertEquals(
    JSON.stringify(sidebarHead("sidebar", "normal")),
    '{"buttons":[],"urlbar":true}',
    "address in the sidebar, top bar normal",
  );
  assertEquals(
    JSON.stringify(sidebarHead("sidebar", "reduced")),
    '{"buttons":[],"urlbar":true}',
    "reduced: the buttons stay on top",
  );
  const hidden = sidebarHead("sidebar", "hidden");
  assertEquals(
    hidden.buttons.join(),
    "sidebar-button,back-button,forward-button,stop-reload-button,PanelUI-menu-button",
    "top bar hidden: toggle, back, forward, reload, menu move to the head",
  );
}

function testSpaceKeys(): void {
  assertEquals(spaceIndexForKey("key_selectTab1", 3), 0, "Ctrl+1: first");
  assertEquals(spaceIndexForKey("key_selectTab3", 3), 2, "Ctrl+3: third");
  assertEquals(spaceIndexForKey("key_selectTab4", 3), -1, "no 4th space");
  assertEquals(spaceIndexForKey("key_selectLastTab", 9), 8, "Ctrl+9: ninth");
  assertEquals(spaceIndexForKey("key_selectTab1", 1), -1, "one space: a tab");
  assertEquals(spaceIndexForKey("key_search", 4), -1, "not a digit key");
  assertEquals(Object.keys(SPACE_NUMBER_KEYS).length, 9, "nine keys");
  assertEquals(spaceShortcut(0), "Ctrl+1", "shown on the first dot");
  assertEquals(spaceShortcut(8), "Ctrl+9", "ninth");
  assertEquals(spaceShortcut(9), "", "no key past nine");
  assertEquals(spaceShortcut(1, true), "⌘2", "macOS");
}

function testLayoutMenuTarget(): void {
  const el = (hits: string[]) => ({
    closest: (sel: string) =>
      hits.some((h) => sel.split(",").map((x) => x.trim()).includes(h))
        ? {}
        : null,
  });
  assertEquals(opensLayoutMenu(null), false, "CA-01 : no target");
  assertEquals(opensLayoutMenu(el(["#nav-bar"])), true, "CA-01 : empty bar");
  assertEquals(
    opensLayoutMenu(el(["#nav-bar", "#urlbar"])),
    false,
    "CA-01 : address field keeps its menu",
  );
  assertEquals(
    opensLayoutMenu(el(["#nav-bar", "toolbarbutton"])),
    false,
    "CA-01 : buttons keep their menu",
  );
  assertEquals(
    opensLayoutMenu(el(["#titlebar", ".titlebar-buttonbox"])),
    false,
    "CA-01 : caption buttons are native",
  );
  assertEquals(opensLayoutMenu(el([])), false, "CA-01 : outside the bar");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "parseMode", fn: testParseMode },
    { name: "resolveTheme", fn: testResolveTheme },
    { name: "nextMode", fn: testNextMode },
    { name: "earlierSleepers", fn: testEarlierSleepers },
    { name: "trCount", fn: testTrCount },
    { name: "compact shortcut", fn: testCompactShortcut },
    { name: "day groups", fn: testDayGroups },
    { name: "locale", fn: testLocale },
    { name: "placeUrlbar", fn: testPlaceUrlbar },
    {
      name:
        "CA-01 : the address aligns left, centre or right, and shows its domain",
      fn: testUrlbarAlignAndWidth,
    },
    { name: "CA-01 : layout menu target", fn: testLayoutMenuTarget },
    { name: "sleepingTitle", fn: testSleepingTitle },
    { name: "parseShortcuts", fn: testParseShortcuts },
    {
      name: "CA-01 : the layout motion's length is 0, 160, 240 or 320 ms",
      fn: testAnimationAndSpaceKeys,
    },
    {
      name: "CA-01 : the layout menu's compact choices set the compact prefs",
      fn: testLayoutMenuChoices,
    },
    {
      name:
        "CA-01 : the sidebar's head takes the address and the top bar's buttons",
      fn: testSidebarHead,
    },
    {
      name: "CA-01 : Ctrl+1 to Ctrl+9 go to a space, shown on its dot",
      fn: testSpaceKeys,
    },
  ];
  await runTests("huneTheme.test.ts", tests);
}
