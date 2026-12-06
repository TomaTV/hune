// SPDX-License-Identifier: MPL-2.0
//
// Windows sign-in before a password is shown, copied, edited or exported
// (hune/chrome/pages/passwords.js and library-core.js). The page runs here
// with the browser's objects replaced by stubs; the Windows prompt is
// replaced by the test pref "hune.test.reauth" ("allow" or "deny").
//
//   deno test -A hune/passwords_test.ts

import { assertEquals } from "@std/assert";
import * as path from "@std/path";

const pagesDir = path.join(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "chrome",
  "pages",
);
new Function(Deno.readTextFileSync(path.join(pagesDir, "library-core.js")))();

interface Reauth {
  ensure(): Promise<boolean>;
  forget(): void;
}
interface Core {
  createReauth(o: {
    authenticate: () => Promise<unknown>;
    now?: () => number;
    ttlMs?: number;
  }): Reauth;
  scheduleClipboardClear(
    text: string,
    o: {
      read: () => string;
      clear: () => void;
      setTimer: (f: () => void, ms: number) => void;
    },
  ): void;
}
const core =
  (globalThis as unknown as { HuneLibraryCore: Core }).HuneLibraryCore;

Deno.test("CA-01 : a refused or failed sign-in refuses, a success lasts five minutes", async () => {
  let clock = 0;
  let asked = 0;
  let answer: unknown = false;
  const auth = core.createReauth({
    authenticate: () => {
      asked++;
      if (answer instanceof Error) return Promise.reject(answer);
      return Promise.resolve(answer);
    },
    now: () => clock,
  });
  assertEquals(await auth.ensure(), false, "refused");
  answer = new Error("cancelled");
  assertEquals(await auth.ensure(), false, "a throw refuses");
  answer = "yes";
  assertEquals(await auth.ensure(), false, "only true counts");
  answer = true;
  assertEquals(await auth.ensure(), true);
  const before = asked;
  clock = 4 * 60 * 1000;
  assertEquals(await auth.ensure(), true);
  assertEquals(asked, before, "still valid after 4 minutes: no new prompt");
  clock = 5 * 60 * 1000 + 1;
  assertEquals(await auth.ensure(), true);
  assertEquals(asked, before + 1, "asked again after 5 minutes");
  auth.forget();
  await auth.ensure();
  assertEquals(asked, before + 2, "forget asks again");
});

Deno.test("CA-01 : the clipboard clear removes only the copied password", () => {
  let board = "something else the user copied since";
  let cleared = 0;
  const schedule = (text: string) => {
    let fire = () => {};
    let delay = 0;
    core.scheduleClipboardClear(text, {
      read: () => board,
      clear: () => {
        cleared++;
        board = "";
      },
      setTimer: (f, ms) => {
        fire = f;
        delay = ms;
      },
    });
    assertEquals(delay, 30000);
    return fire;
  };
  schedule("s3cret")();
  assertEquals(cleared, 0, "another text stays");
  assertEquals(board, "something else the user copied since");
  board = "s3cret";
  schedule("s3cret")();
  assertEquals(cleared, 1, "the password goes");
  assertEquals(board, "");
  let boom = 0;
  let fire = () => {};
  core.scheduleClipboardClear("s3cret", {
    read: () => {
      throw new Error("unreadable");
    },
    clear: () => boom++,
    setTimer: (f) => {
      fire = f;
    },
  });
  fire();
  assertEquals(boom, 0, "an unreadable clipboard is left alone");
});

class FakeEl {
  textContent = "";
  hidden = false;
  tabIndex = 0;
  classList = { toggle() {}, add() {} };
  handlers: Record<string, (e?: unknown) => unknown> = {};
  append(..._: unknown[]) {}
  setAttribute() {}
  focus() {}
  querySelector() {
    return new FakeEl();
  }
  addEventListener(type: string, f: (e?: unknown) => unknown) {
    this.handlers[type] = f;
  }
}

async function runPage(stub: "allow" | "deny") {
  const log = { copied: [] as string[], exported: 0, toasts: [] as string[] };
  const buttons = new Map<string, () => unknown>();
  const items = new Map<string, FakeEl>();
  const g = globalThis as Record<string, unknown>;
  const saved: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => {
    saved[k] = g[k];
    g[k] = v;
  };
  const login = {
    guid: "g1",
    origin: "https://example.org",
    httpRealm: null,
    username: "me",
    password: "s3cret",
    timeCreated: 0,
    timeLastUsed: 0,
  };
  set("HuneLibrary", {
    t: (s: string) => s,
    el: (_tag: string, _cls: string, text = "") => {
      const e = new FakeEl();
      items.set(text, e);
      return e;
    },
    ibtn: (_n: string, label: string, fn: () => unknown) => {
      buttons.set(label, fn);
      return new FakeEl();
    },
    icon: () => new FakeEl(),
    favicon: () => new FakeEl(),
    pageHead: () => ({ head: new FakeEl() }),
    searchField: () => ({ field: new FakeEl() }),
    open: () => {},
    pickFile: () => Promise.resolve("C:\\x.csv"),
    toast: (s: string) => log.toasts.push(s),
  });
  set("HuneLibraryCore", core);
  set("HuneI18n", { lang: "en" });
  set("document", {
    getElementById: () => new FakeEl(),
    createElement: () => new FakeEl(),
  });
  set("addEventListener", () => {});
  set("confirm", () => true);
  set("window", {});
  set("Ci", { nsIClipboardHelper: { Sensitive: 1 } });
  set("Cc", {
    "@mozilla.org/widget/clipboardhelper;1": {
      getService: () => ({ copyString: (s: string) => log.copied.push(s) }),
    },
  });
  set("ChromeUtils", {
    importESModule: () => ({
      LoginExport: {
        exportAsCSV: () => {
          log.exported++;
          return Promise.resolve();
        },
      },
    }),
  });
  set("Services", {
    prefs: {
      getStringPref: (k: string, d: string) =>
        k === "hune.test.reauth" ? stub : d,
      getBoolPref: (_k: string, d: boolean) => d,
    },
    logins: { getAllLogins: () => Promise.resolve([login]) },
    obs: { addObserver() {}, removeObserver() {} },
  });
  const src = Deno.readTextFileSync(path.join(pagesDir, "passwords.js"))
    .replace("(async () => {", "return (async () => {");
  await new Function(src)();
  return {
    buttons,
    items,
    log,
    restore: () => {
      for (const [k, v] of Object.entries(saved)) g[k] = v;
    },
  };
}

Deno.test("CA-01 : passwords page, sign-in refused: reveal, copy, edit and export do nothing", async () => {
  const page = await runPage("deny");
  try {
    await page.buttons.get("Show")!();
    await page.buttons.get("Copy the password")!();
    await page.buttons.get("Edit")!();
    await page.items.get("Export to a CSV file…")!.handlers.click?.();
    await new Promise((r) => setTimeout(r, 10));
    assertEquals(page.log.copied, [], "nothing copied");
    assertEquals(page.log.exported, 0, "nothing exported");
    assertEquals(
      page.log.toasts.filter((t) => t.startsWith("Passwords stay hidden"))
        .length,
      4,
      "each of the four asked, each refused",
    );
  } finally {
    page.restore();
  }
});

Deno.test("CA-01 : passwords page, sign-in accepted: copy and export go through", async () => {
  const page = await runPage("allow");
  try {
    await page.buttons.get("Copy the password")!();
    await page.items.get("Export to a CSV file…")!.handlers.click?.();
    await new Promise((r) => setTimeout(r, 10));
    assertEquals(page.log.copied, ["s3cret"]);
    assertEquals(page.log.exported, 1);
  } finally {
    page.restore();
  }
});
