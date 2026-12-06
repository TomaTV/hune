// SPDX-License-Identifier: MPL-2.0
//
// The main menu of the redesign (T3, design/refonte/04-main-menu.html):
// its order, its history submenu lines and what the stylesheet lets show.
//
//   deno test -A --unstable-sloppy-imports hune/appmenu_test.ts

/// <reference path="../libs/@types/gecko/index.d.ts" />

import * as path from "@std/path";
import {
  closedTabLines,
  formatMemory,
  MENU_ORDER,
  PAGE_ITEMS,
  recentPageLines,
  shorten,
  THEME_CHOICES,
} from "../browser-features/chrome/common/hune-theme/appmenu.ts";
import { HUNE_ROUTES } from "../browser-features/chrome/common/hune-pages/url.ts";

const root = path.fromFileUrl(new URL("../", import.meta.url));
const css = Deno.readTextFileSync(
  path.join(root, "hune/chrome/theme/menus.css"),
).replaceAll("\r\n", "\n");

function assertEq<T>(a: T, b: T, what: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error(`${what}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
  }
}

Deno.test("CA-01 : the menu follows the mock-up's order", () => {
  const groups: string[][] = [[]];
  for (const id of MENU_ORDER) {
    if (id === "-") groups.push([]);
    else groups[groups.length - 1].push(id);
  }
  assertEq(groups.length, 5, "five groups");
  assertEq(groups[0], [
    "hune-appmenu-update",
    "appMenu-new-tab-button2",
    "appMenu-new-window-button2",
    "appMenu-new-private-window-button2",
  ], "new");
  assertEq(groups[1], [
    "hune-appmenu-history",
    "hune-appmenu-bookmarks",
    "hune-appmenu-downloads",
    "hune-appmenu-passwords",
    "hune-appmenu-extensions",
  ], "your things");
  assertEq(groups[2], [
    "appMenu-zoom-controls",
    "appMenu-find-button2",
    "appMenu-print-button2",
    "appMenu-more-button2",
  ], "this page");
  assertEq(groups[3], [
    "hune-appmenu-theme",
    "hune-appmenu-memory",
    "hune-appmenu-settings",
    "hune-appmenu-help",
  ], "Hune");
  assertEq(groups[4], ["appMenu-quit-button2"], "quit");
});

Deno.test("CA-01 : Firefox's Help submenu is not in the menu, nor allowed to show", () => {
  assertEq(
    MENU_ORDER.some((id) => /help-button2|appMenu-help/.test(id)),
    false,
    "no Firefox help",
  );
  assertEq(
    css.includes("appMenu-help-button2"),
    false,
    "not allowed by the stylesheet",
  );
});

Deno.test("CA-01 : every entry of the order is allowed by the stylesheet", () => {
  const start = css.indexOf("> :not(");
  const list = css.slice(start, css.indexOf(") {", start));
  for (const id of MENU_ORDER.filter((i) => i !== "-")) {
    assertEq(list.includes(`#${id}`), true, `${id} is allowed`);
  }
});

Deno.test("CA-01 : the pages of the menu are routes of Hune's pages", () => {
  for (const p of PAGE_ITEMS) {
    assertEq(Object.hasOwn(HUNE_ROUTES, p.page), true, `${p.page} is a route`);
  }
  assertEq(THEME_CHOICES.join(), "system,day,night", "theme row");
});

Deno.test("CA-01 : memory total reads in MB then GB", () => {
  (globalThis as unknown as { Services: unknown }).Services = {
    locale: { appLocaleAsBCP47: "en-US" },
  };
  assertEq(formatMemory(612 * 1024 * 1024), "612 MB", "MB");
  assertEq(formatMemory(1.5 * 1024 ** 3), "1.5 GB", "GB");
  assertEq(formatMemory(-5), "0 MB", "never negative");
});

Deno.test("CA-01 : history submenu lines, closed tabs and recent pages", () => {
  const closed = closedTabLines([
    { title: "A", state: { index: 1, entries: [{ url: "https://a.test/" }] } },
    {
      state: {
        index: 2,
        entries: [{ url: "https://x/" }, {
          title: "B",
          url: "https://b.test/",
        }],
      },
    },
    { title: "C" },
    { title: "D" },
  ]);
  assertEq(closed.map((c) => [c.index, c.title, c.url]), [
    [0, "A", "https://a.test/"],
    [1, "B", "https://b.test/"],
    [2, "C", ""],
  ], "three closed tabs, with their session index");
  const recent = recentPageLines(
    [
      { title: "A", url: "https://a.test/" },
      { title: "P1", url: "https://p1.test/" },
      { url: "https://p2.test/" },
      { title: "dup", url: "https://p1.test/" },
      { title: "P3", url: "https://p3.test/" },
      { title: "P4", url: "https://p4.test/" },
      { title: "P5", url: "https://p5.test/" },
    ],
    closed.map((c) => c.url),
  );
  assertEq(
    recent.map((r) => r.title),
    ["P1", "https://p2.test/", "P3", "P4"],
    "four recent pages, none already above",
  );
  assertEq(shorten("x".repeat(60)).length, 44, "long titles are cut");
});
