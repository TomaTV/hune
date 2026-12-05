// SPDX-License-Identifier: MPL-2.0
//
// "Make default" (hune/chrome/modules/HuneDefaultBrowser.sys.mjs, the very
// file Hune loads) opens Windows' Default apps page through the system's
// ms-settings: handler, never a program with the address as an argument
// (bugs-coeur B2: Explorer opened the install's hune\ folder).
//
//   deno test -A hune/default_browser_test.ts

import { assertEquals, assertThrows } from "@std/assert";

type Launch = { scheme: string; action: unknown; ask: unknown; uri: string };

const EXE = "C:\\Users\\me\\AppData\\Local\\Programs\\Hune\\hune.exe";
const launched: Launch[] = [];
const created: string[] = [];
let registry: Record<string, string> = {};

const Ci = {
  nsIWindowsRegKey: {
    ROOT_KEY_CURRENT_USER: "HKCU",
    ROOT_KEY_LOCAL_MACHINE: "HKLM",
    ACCESS_READ: 1,
  },
  nsIFile: {},
  nsIExternalProtocolService: {},
  nsIHandlerInfo: { useSystemDefault: 4 },
};

function regKey() {
  let at = "";
  return {
    open(root: string, key: string) {
      at = `${root}\\${key}`;
      if (!Object.keys(registry).some((k) => k.startsWith(at + "|"))) {
        throw new Error("no key");
      }
    },
    hasValue: (name: string) => `${at}|${name}` in registry,
    readStringValue: (name: string) => registry[`${at}|${name}`],
    close() {},
  };
}

const Cc: Record<string, unknown> = new Proxy({}, {
  get(_t, id: string) {
    created.push(id);
    if (id === "@mozilla.org/windows-registry-key;1") {
      return { createInstance: () => regKey() };
    }
    if (id === "@mozilla.org/uriloader/external-protocol-service;1") {
      return {
        getService: () => ({
          getProtocolHandlerInfo(scheme: string) {
            const info = {
              preferredAction: 0 as unknown,
              alwaysAskBeforeHandling: true as unknown,
              launchWithURI(uri: { spec: string }) {
                launched.push({
                  scheme,
                  action: info.preferredAction,
                  ask: info.alwaysAskBeforeHandling,
                  uri: uri.spec,
                });
              },
            };
            return info;
          },
        }),
      };
    }
    throw new Error(`unexpected component ${id}`);
  },
});

Object.assign(globalThis, {
  Ci,
  Cc,
  ChromeUtils: {
    defineESModuleGetters(lazy: Record<string, unknown>) {
      lazy.AppConstants = { platform: "win" };
    },
  },
  Services: {
    dirsvc: { get: () => ({ path: EXE }) },
    io: { newURI: (spec: string) => ({ spec }) },
  },
});

// Loaded after the stubs above, and not type-checked (it is browser code).
const MODULE = new URL(
  "./chrome/modules/HuneDefaultBrowser.sys.mjs",
  import.meta.url,
).href;
const { HuneDefaultBrowser, settingsAddress } = await import(MODULE);

function register(root: "HKCU" | "HKLM", exe = EXE) {
  const client = "Software\\Clients\\StartMenuInternet\\Hune";
  registry = {
    [`${root}\\Software\\RegisteredApplications|Hune`]:
      `${client}\\Capabilities`,
    [`${root}\\${client}\\shell\\open\\command|`]: `"${exe}"`,
  };
}

Deno.test("per-user install: Default apps on Hune's entry, by the system's handler", () => {
  register("HKCU");
  launched.length = 0;
  created.length = 0;
  HuneDefaultBrowser.openSettings();
  assertEquals(launched, [{
    scheme: "ms-settings",
    action: Ci.nsIHandlerInfo.useSystemDefault,
    ask: false,
    uri: "ms-settings:defaultapps?registeredAppUser=Hune",
  }]);
  // No program is started with the address as an argument (Explorer read
  // "Hune" after "=" as a folder next to hune.exe).
  assertEquals(created.includes("@mozilla.org/process/util;1"), false);
});

Deno.test("all-users install: the machine entry", () => {
  register("HKLM");
  launched.length = 0;
  HuneDefaultBrowser.openSettings();
  assertEquals(
    launched.map((l) => l.uri),
    ["ms-settings:defaultapps?registeredAppMachine=Hune"],
  );
});

Deno.test("a copy that is not the registered hune.exe opens nothing", () => {
  register("HKCU", "D:\\other\\hune.exe");
  launched.length = 0;
  assertThrows(() => HuneDefaultBrowser.openSettings());
  assertEquals(launched, []);
});

Deno.test("the address is a Settings page, not a path", () => {
  for (const scope of ["user", "machine"]) {
    const a = settingsAddress(scope);
    assertEquals(a.startsWith("ms-settings:defaultapps?"), true);
    assertEquals(/[\\/]/.test(a), false);
  }
});
