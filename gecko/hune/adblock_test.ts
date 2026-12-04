// SPDX-License-Identifier: MPL-2.0
//
// Tests of uBlock Origin on demand (hune/chrome/modules/HuneAdblock.sys.mjs,
// the very file Hune loads), with a fake AddonManager.
//
//   deno test -A hune/adblock_test.ts

import { assertEquals, assertRejects } from "@std/assert";
import {
  adblockState,
  turnOff,
  turnOn,
  UBLOCK_ID,
  UBLOCK_URL,
} from "./chrome/modules/HuneAdblock.sys.mjs";

interface FakeAddon {
  id: string;
  userDisabled: boolean;
  isActive: boolean;
  calls: string[];
  enable(): Promise<void>;
  disable(): Promise<void>;
  reload(): Promise<void>;
  uninstall(): Promise<void>;
}

function addon(id = UBLOCK_ID, userDisabled = false): FakeAddon {
  const a: FakeAddon = {
    id,
    userDisabled,
    isActive: !userDisabled,
    calls: [],
    enable() {
      a.calls.push("enable");
      a.userDisabled = false;
      a.isActive = true;
      return Promise.resolve();
    },
    disable() {
      a.calls.push("disable");
      a.userDisabled = true;
      a.isActive = false;
      return Promise.resolve();
    },
    reload() {
      a.calls.push("reload");
      return Promise.resolve();
    },
    uninstall() {
      a.calls.push("uninstall");
      return Promise.resolve();
    },
  };
  return a;
}

function fake(opts: {
  installed?: FakeAddon | null;
  downloads?: FakeAddon;
  fail?: Error;
} = {}) {
  let installed = opts.installed ?? null;
  const log: unknown[][] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const deps = {
    AddonManager: {
      getAddonByID: (id: string) =>
        Promise.resolve(id === UBLOCK_ID ? installed : null),
      getInstallForURL: (url: string, o: object) => {
        log.push(["getInstallForURL", url, o]);
        return Promise.resolve({
          install: async () => {
            await gate;
            if (opts.fail) throw opts.fail;
            const a = opts.downloads ?? addon();
            if (a.id === UBLOCK_ID) installed = a;
            return a;
          },
        });
      },
    },
    ExtensionPermissions: {
      add: (id: string, perms: unknown, ext: unknown) => {
        log.push(["permissions", id, perms, ext]);
        return Promise.resolve();
      },
    },
    runningExtension: (id: string) => `extension:${id}`,
  };
  return { deps, log, release };
}

Deno.test("missing: installs from the policy's AMO address, by id", async () => {
  const { deps, log, release } = fake();
  assertEquals(await adblockState(deps), "missing");
  const done = turnOn(deps);
  // Asked right after the call, before any download step: installing.
  assertEquals(await adblockState(deps), "installing");
  release();
  assertEquals(await done, "on");
  assertEquals(log[0], ["getInstallForURL", UBLOCK_URL, { id: UBLOCK_ID }]);
  assertEquals(
    UBLOCK_URL,
    "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi",
  );
  assertEquals(await adblockState(deps), "on");
});

Deno.test("installed: allowed in private windows, then reloaded", async () => {
  const a = addon();
  const { deps, log, release } = fake({ downloads: a });
  release();
  await turnOn(deps);
  assertEquals(log[1], [
    "permissions",
    UBLOCK_ID,
    { permissions: ["internal:privateBrowsingAllowed"], origins: [] },
    `extension:${UBLOCK_ID}`,
  ]);
  assertEquals(a.calls, ["reload"]);
});

Deno.test("two clicks during a download start one install", async () => {
  const { deps, log, release } = fake();
  const one = turnOn(deps);
  const two = turnOn(deps);
  release();
  await Promise.all([one, two]);
  assertEquals(log.filter((l) => l[0] === "getInstallForURL").length, 1);
});

Deno.test("already installed and on: nothing downloaded", async () => {
  const a = addon();
  const { deps, log } = fake({ installed: a });
  assertEquals(await turnOn(deps), "on");
  assertEquals(log, []);
  assertEquals(a.calls, []);
});

Deno.test("installed but off: enabled, not downloaded again", async () => {
  const a = addon(UBLOCK_ID, true);
  const { deps, log } = fake({ installed: a });
  assertEquals(await adblockState(deps), "off");
  await turnOn(deps);
  assertEquals(log, []);
  assertEquals(a.calls, ["enable"]);
  assertEquals(await adblockState(deps), "on");
});

Deno.test("off disables and keeps the add-on; missing stays missing", async () => {
  const a = addon();
  const { deps } = fake({ installed: a });
  assertEquals(await turnOff(deps), "off");
  assertEquals(a.calls, ["disable"]);
  const none = fake();
  assertEquals(await turnOff(none.deps), "missing");
  assertEquals(none.log, []);
});

Deno.test("a failed download rejects and can be tried again", async () => {
  const { deps, release } = fake({ fail: new Error("network") });
  release();
  await assertRejects(() => turnOn(deps), Error, "network");
  assertEquals(await adblockState(deps), "missing");
});

Deno.test("another add-on at that address is removed, not kept", async () => {
  const other = addon("someone-else@example.org");
  const { deps, log, release } = fake({ downloads: other });
  release();
  await assertRejects(() => turnOn(deps), Error, "unexpected add-on");
  assertEquals(other.calls, ["uninstall"]);
  assertEquals(log.filter((l) => l[0] === "permissions"), []);
});
