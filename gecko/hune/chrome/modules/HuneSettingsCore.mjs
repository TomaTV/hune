// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck: plain JavaScript shared with the settings page; tested by hune/settings_test.ts
//
// The parts of Hune's settings page (hune/chrome/pages/settings.js) that
// need no browser: the backup of tabs and spaces (config pref and the
// bridge NRWorkspaces exports to the page), and the JSON prefs behind the
// small rows (tab sleep memory, idle reclaim, quit on the last tab of a
// space). Prefs are passed in (Services.prefs or a fake), so Deno's unit
// tests import this same file (hune/settings_test.ts).

export const BACKUP_CONFIG_PREF = "hune.workspaces.backup.config";
export const SPACES_CONFIG_PREF = "hune.workspaces.v4.config";
export const UNLOAD_PREF = "hune.tabs.autoUnload";
export const IDLE_RECLAIM_PREF = "hune.memory.idleReclaim";

/** Same values as the workspaces feature (workspaces-backup-helpers.ts). */
export const BACKUP_DEFAULTS = {
  enabled: true,
  intervalMinutes: 15,
  retentionDays: 7,
  maxPreRestoreBackups: 10,
};

/** Tab sleep memory trigger, in MB: the unloader's own floor is 0. */
export const MEMORY_MB = { min: 512, max: 65536 };

function readJson(prefs, name, fallback = {}) {
  try {
    const v = JSON.parse(prefs.getStringPref(name, ""));
    return v && typeof v === "object" && !Array.isArray(v) ? v : fallback;
  } catch (_) {
    return fallback;
  }
}

/** Writes one field of a JSON pref, keeping the others. */
export function writeField(prefs, name, field, value) {
  const all = readJson(prefs, name);
  all[field] = value;
  prefs.setStringPref(name, JSON.stringify(all));
}

// --- backup ---------------------------------------------------------------

export function readBackupConfig(prefs) {
  const raw = readJson(prefs, BACKUP_CONFIG_PREF);
  return {
    ...BACKUP_DEFAULTS,
    ...(typeof raw.enabled === "boolean" ? { enabled: raw.enabled } : {}),
  };
}

/** Automatic backup on or off; the other backup limits are kept. */
export function setAutoBackup(prefs, enabled) {
  const all = { ...BACKUP_DEFAULTS, ...readJson(prefs, BACKUP_CONFIG_PREF) };
  all.enabled = Boolean(enabled);
  prefs.setStringPref(BACKUP_CONFIG_PREF, JSON.stringify(all));
}

const KINDS = ["auto", "manual", "pre-restore"];

/**
 * The backups as the page lists them: newest first, a kind the page knows,
 * counts that are numbers.
 */
export function sortBackups(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((b) => b && typeof b.fileName === "string")
    .map((b) => ({
      fileName: b.fileName,
      kind: KINDS.includes(b.kind) ? b.kind : "auto",
      capturedAt: Number.isFinite(b.capturedAt) ? b.capturedAt : 0,
      tabCount: Number.isFinite(b.tabCount) ? b.tabCount : 0,
      workspaceCount: Number.isFinite(b.workspaceCount) ? b.workspaceCount : 0,
    }))
    .sort((a, b) => b.capturedAt - a.capturedAt);
}

/**
 * The backup calls of the NRWorkspaces actor, which exports them to the page
 * (NRWorkspacesChild.exportBackupBridge). Each call answers { ok: true,
 * data } or { ok: false, error }, never throws.
 */
export function backupApi(bridge) {
  const call = async (name, ...args) => {
    const fn = bridge?.[name];
    if (typeof fn !== "function") return { ok: false, error: "unavailable" };
    try {
      const r = await fn(...args);
      return r?.success
        ? { ok: true, data: r.data }
        : { ok: false, error: r?.error ?? "unknown" };
    } catch (e) {
      // The page only shows "That did not work": keep the cause.
      console.error("[HuneSettings] backup", name, e);
      return { ok: false, error: String(e) };
    }
  };
  return {
    now: () => call("NRWorkspacesBackupNow"),
    async list() {
      const r = await call("NRWorkspacesListBackups");
      return r.ok ? { ok: true, data: sortBackups(r.data) } : r;
    },
    async restore(fileName) {
      const r = await call("NRWorkspacesRestoreBackup", fileName);
      if (!r.ok) return r;
      return r.data?.success === false
        ? { ok: false, error: r.data.error ?? "restore-failed" }
        : { ok: true, data: { skipped: r.data?.skippedCount ?? 0 } };
    },
    async remove(fileName) {
      const r = await call("NRWorkspacesDeleteBackup", fileName);
      return r.ok && !r.data ? { ok: false, error: "delete-failed" } : r;
    },
  };
}

// --- small rows -------------------------------------------------------------

export function readMemoryThresholdMB(prefs) {
  const mb = readJson(prefs, UNLOAD_PREF).memoryThresholdMB;
  return Number.isFinite(mb) ? mb : 1536;
}

/** Tab sleep memory trigger: clamped, and the other sleep settings kept. */
export function setMemoryThresholdMB(prefs, mb) {
  const n = Math.round(Number(mb));
  if (!Number.isFinite(n)) return false;
  writeField(
    prefs,
    UNLOAD_PREF,
    "memoryThresholdMB",
    Math.min(MEMORY_MB.max, Math.max(MEMORY_MB.min, n)),
  );
  return true;
}

export function readIdleReclaim(prefs) {
  return readJson(prefs, IDLE_RECLAIM_PREF).enabled !== false;
}

export function setIdleReclaim(prefs, enabled) {
  writeField(prefs, IDLE_RECLAIM_PREF, "enabled", Boolean(enabled));
}

export function readExitOnLastTab(prefs) {
  return readJson(prefs, SPACES_CONFIG_PREF).exitOnLastTabClose === true;
}

export function setExitOnLastTab(prefs, on) {
  writeField(prefs, SPACES_CONFIG_PREF, "exitOnLastTabClose", Boolean(on));
}
