// SPDX-License-Identifier: MPL-2.0
// deno-lint-ignore-file require-await
//
// Tests of the settings taken over from Floorp's hub (issue #51): the
// backup of tabs and spaces and the JSON prefs behind the small rows
// (hune/chrome/modules/HuneSettingsCore.mjs). Fixtures are hand-made.
//
//   deno test -A hune/settings_test.ts

import { assert, assertEquals } from "@std/assert";
import {
  BACKUP_CONFIG_PREF,
  backupApi,
  IDLE_RECLAIM_PREF,
  MEMORY_MB,
  readBackupConfig,
  readExitOnLastTab,
  readIdleReclaim,
  readMemoryThresholdMB,
  setAutoBackup,
  setExitOnLastTab,
  setIdleReclaim,
  setMemoryThresholdMB,
  sortBackups,
  SPACES_CONFIG_PREF,
  UNLOAD_PREF,
} from "./chrome/modules/HuneSettingsCore.mjs";

/** The string prefs of Services.prefs, in memory. */
function fakePrefs(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getStringPref: (name: string, fallback = "") =>
      values.has(name) ? values.get(name)! : fallback,
    setStringPref: (name: string, v: string) => void values.set(name, v),
  };
}

const json = (p: ReturnType<typeof fakePrefs>, name: string) =>
  JSON.parse(p.values.get(name) ?? "{}");

/** What the NRWorkspaces actor exports to the page, over a list of copies. */
function fakeBridge(start: Array<Record<string, unknown>> = []) {
  const files = [...start];
  const calls: string[] = [];
  let n = 0;
  return {
    calls,
    files,
    NRWorkspacesBackupNow: async () => {
      calls.push("now");
      const b = {
        fileName: `manual-${++n}.json`,
        kind: "manual",
        capturedAt: 1_000 + n,
        tabCount: 3,
        workspaceCount: 2,
      };
      files.push(b);
      return { requestId: "1", success: true, data: b };
    },
    NRWorkspacesListBackups: async () => {
      calls.push("list");
      return { requestId: "2", success: true, data: [...files] };
    },
    NRWorkspacesRestoreBackup: async (fileName: string) => {
      calls.push(`restore ${fileName}`);
      return files.some((f) => f.fileName === fileName)
        ? {
          requestId: "3",
          success: true,
          data: { success: true, skippedCount: 1 },
        }
        : { requestId: "3", success: false, error: "backup-not-found" };
    },
    NRWorkspacesDeleteBackup: async (fileName: string) => {
      calls.push(`delete ${fileName}`);
      const i = files.findIndex((f) => f.fileName === fileName);
      if (i >= 0) files.splice(i, 1);
      return { requestId: "4", success: true, data: i >= 0 };
    },
  };
}

Deno.test("CA-01 : automatic backup on by default, written without losing the limits", () => {
  const p = fakePrefs();
  assertEquals(readBackupConfig(p).enabled, true);
  setAutoBackup(p, false);
  assertEquals(readBackupConfig(p).enabled, false);
  assertEquals(json(p, BACKUP_CONFIG_PREF).intervalMinutes, 15);

  const custom = fakePrefs({
    [BACKUP_CONFIG_PREF]: JSON.stringify({
      enabled: false,
      intervalMinutes: 30,
      retentionDays: 3,
    }),
  });
  setAutoBackup(custom, true);
  assertEquals(readBackupConfig(custom).enabled, true);
  const saved = json(custom, BACKUP_CONFIG_PREF);
  assertEquals(saved.intervalMinutes, 30);
  assertEquals(saved.retentionDays, 3);
});

Deno.test("CA-01 : a copy is made, listed newest first, restored and deleted", async () => {
  const bridge = fakeBridge([
    {
      fileName: "old.json",
      kind: "auto",
      capturedAt: 10,
      tabCount: 1,
      workspaceCount: 1,
    },
  ]);
  const api = backupApi(bridge);

  const made = await api.now();
  assert(made.ok);
  const listed = await api.list();
  assert(listed.ok);
  assertEquals(listed.data.map((b: { fileName: string }) => b.fileName), [
    "manual-1.json",
    "old.json",
  ]);

  const restored = await api.restore("manual-1.json");
  assert(restored.ok);
  assertEquals(restored.data.skipped, 1);
  assertEquals(
    (await api.restore("missing.json")).error,
    "backup-not-found",
  );

  assert((await api.remove("old.json")).ok);
  assertEquals(bridge.files.length, 1);
  // Deleting what is not there is reported, not swallowed.
  assertEquals((await api.remove("old.json")).error, "delete-failed");
});

Deno.test("CA-01 : a page without the bridge, or a failing call, never throws", async () => {
  assertEquals((await backupApi({}).list()).error, "unavailable");
  const failing = backupApi({
    NRWorkspacesBackupNow: () => Promise.reject(new Error("boom")),
    NRWorkspacesListBackups: async () => ({
      success: false,
      error: "private-window-unsupported",
    }),
  });
  assertEquals((await failing.now()).ok, false);
  assertEquals((await failing.list()).error, "private-window-unsupported");
});

Deno.test("CA-02 : a backup call that throws leaves its cause in the console", async () => {
  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    const failing = backupApi({
      NRWorkspacesBackupNow: () => Promise.reject(new Error("boom")),
    });
    assertEquals((await failing.now()).ok, false);
  } finally {
    console.error = original;
  }
  assertEquals(logged.length, 1);
  assertEquals(logged[0][1], "NRWorkspacesBackupNow");
  assertEquals(String(logged[0][2]), "Error: boom");
});

Deno.test("CA-01 : backups are sorted and cleaned for the list", () => {
  const list = sortBackups([
    { fileName: "a", kind: "weird", capturedAt: 5, tabCount: "x" },
    {
      fileName: "b",
      kind: "pre-restore",
      capturedAt: 9,
      tabCount: 4,
      workspaceCount: 2,
    },
    { kind: "auto" },
    null,
  ]);
  assertEquals(list.map((b: { fileName: string }) => b.fileName), ["b", "a"]);
  assertEquals(list[1].kind, "auto");
  assertEquals(list[1].tabCount, 0);
  assertEquals(sortBackups("nope"), []);
});

Deno.test("CA-01 : tab sleep memory threshold is clamped and keeps the other settings", () => {
  const p = fakePrefs({
    [UNLOAD_PREF]:
      '{"enabled":true,"memoryThresholdMB":1536,"minInactiveMinutes":30,"excludePatterns":["a.com"]}',
  });
  assertEquals(readMemoryThresholdMB(p), 1536);
  assert(setMemoryThresholdMB(p, 4096));
  assertEquals(readMemoryThresholdMB(p), 4096);
  const saved = json(p, UNLOAD_PREF);
  assertEquals(saved.minInactiveMinutes, 30);
  assertEquals(saved.excludePatterns, ["a.com"]);

  setMemoryThresholdMB(p, 1);
  assertEquals(readMemoryThresholdMB(p), MEMORY_MB.min);
  setMemoryThresholdMB(p, 10 ** 9);
  assertEquals(readMemoryThresholdMB(p), MEMORY_MB.max);
  assertEquals(setMemoryThresholdMB(p, "not a number"), false);
  assertEquals(readMemoryThresholdMB(p), MEMORY_MB.max);
  assertEquals(readMemoryThresholdMB(fakePrefs()), 1536);
});

Deno.test("CA-01 : idle memory reclaim on unless turned off, other numbers kept", () => {
  const p = fakePrefs({
    [IDLE_RECLAIM_PREF]:
      '{"enabled":true,"idleThresholdSec":300,"minResidentMB":600}',
  });
  assertEquals(readIdleReclaim(p), true);
  setIdleReclaim(p, false);
  assertEquals(readIdleReclaim(p), false);
  assertEquals(json(p, IDLE_RECLAIM_PREF).idleThresholdSec, 300);
  setIdleReclaim(p, true);
  assertEquals(readIdleReclaim(p), true);
  assertEquals(
    readIdleReclaim(fakePrefs({ [IDLE_RECLAIM_PREF]: "not json" })),
    true,
  );
});

Deno.test("CA-01 : quit on the last tab of a space, off by default, other space settings kept", () => {
  const p = fakePrefs({
    [SPACES_CONFIG_PREF]: '{"manageOnBms":false,"closePopupAfterClick":true}',
  });
  assertEquals(readExitOnLastTab(p), false);
  setExitOnLastTab(p, true);
  assertEquals(readExitOnLastTab(p), true);
  assertEquals(json(p, SPACES_CONFIG_PREF).closePopupAfterClick, true);
  setExitOnLastTab(p, false);
  assertEquals(readExitOnLastTab(p), false);
});

Deno.test("CA-02 : the hub is not packaged and about:hub opens Hune's settings", async () => {
  const pkg = await Deno.readTextFile(new URL("./package.ts", import.meta.url));
  assert(!/\[\s*"pages-settings"/.test(pkg), "pages-settings is still mounted");
  assert(
    !pkg.includes("content noraneko-settings"),
    "the noraneko-settings manifest line is still written",
  );

  const startup = await Deno.readTextFile(
    new URL(
      "../browser-features/modules/modules/NoranekoStartup.sys.mts",
      import.meta.url,
    ),
  );
  assert(!startup.includes("chrome://noraneko-settings"));
  // Registered from the route table (redesign T0, hune/routes_test.ts).
  const routes = await Deno.readTextFile(
    new URL(
      "../browser-features/chrome/common/hune-pages/url.ts",
      import.meta.url,
    ),
  );
  assert(
    startup.includes("huneAboutPages()") &&
      /settings: \{[^}]*redirects: \["about:hub"\]/.test(routes),
    "about:hub no longer leads to Hune's settings",
  );

  const glue = await Deno.readTextFile(
    new URL(
      "../browser-features/modules/modules/BrowserGlue.sys.mts",
      import.meta.url,
    ),
  );
  for (
    const actor of [
      "NRSettings",
      "NRPwaManager",
      "NRExperimemmt",
      "NRPanelSidebar",
      "NRTabManager",
      "NRSyncManager",
      "NRAppConstants",
      "NRRestartBrowser",
      "NRProfileManager",
      "NROSAutomotor",
      "NRI18n",
    ]
  ) {
    assert(
      !new RegExp(`^ {2}${actor}: \\{`, "m").test(glue),
      `${actor} is still registered`,
    );
  }
  assert(
    /^ {2}NRWorkspaces: \{/m.test(glue),
    "NRWorkspaces must stay for the backup",
  );
  assert(
    glue.includes('"about:settings*"'),
    "NRWorkspaces must match about:settings",
  );

  const child = await Deno.readTextFile(
    new URL(
      "../browser-features/modules/actors/NRWorkspacesChild.sys.mts",
      import.meta.url,
    ),
  );
  assert(
    /about:\(settings\|hub\)/.test(child),
    "the backup bridge is not for about:settings",
  );
});
