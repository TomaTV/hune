// SPDX-License-Identifier: MPL-2.0
//
// The part of the pref migration (HunePrefMigration.sys.mjs) that needs no
// Firefox API, so that a host-side test can run it
// (hune/pref_migration_test.ts).
//
// Hune renamed Floorp's `floorp.*` prefs to `hune.*` (hune/rename.json,
// docs/rename.md). A profile made before that keeps its settings under the
// old names: each user value is copied to the new name, then the old pref is
// cleared.

/** [old prefix, new prefix]: the prefs that were renamed, by prefix. */
export const MOVES = [
  ["floorp.", "hune."],
  ["services.sync.prefs.sync.floorp.", "services.sync.prefs.sync.hune."],
  ["extensions.floorp.", "extensions.hune."],
  ["noraneko.", "hune."],
  // Not "nora.": nora.startup.* is read by the runtime's native code and
  // keeps its name (hune/rename.json, "kept").
  ["nora.tests.", "hune.tests."],
  ["nora.loader.", "hune.loader."],
  ["nora.dev.port_offset", "hune.dev.port_offset"],
  ["nora.dev.allow_http_loader", "hune.dev.allow_http_loader"],
];

// nsIPrefBranch's PREF_STRING, PREF_INT and PREF_BOOL.
const STRING = 32;
const INT = 64;
const BOOL = 128;

/**
 * Moves every user value under an old prefix to its new name and clears the
 * old pref. A value the user already set under the new name wins. Safe to
 * run on every start: with nothing left under the old names it does nothing.
 * A pref that cannot be moved (a type other than string, int or bool, a
 * locked new name, a setter that throws) is left where it is and reported to
 * `log`, one line each. Returns how many prefs it moved.
 * @param {{
 *   getChildList(prefix: string): string[],
 *   prefHasUserValue(name: string): boolean,
 *   getPrefType(name: string): number,
 *   getStringPref(name: string): string,
 *   getIntPref(name: string): number,
 *   getBoolPref(name: string): boolean,
 *   setStringPref(name: string, value: string): void,
 *   setIntPref(name: string, value: number): void,
 *   setBoolPref(name: string, value: boolean): void,
 *   clearUserPref(name: string): void,
 *   prefIsLocked?(name: string): boolean,
 * }} prefs
 * @param {string[][]} [moves]
 * @param {(line: string) => void} [log]
 * @returns {number}
 */
export function migratePrefs(prefs, moves = MOVES, log = () => {}) {
  let moved = 0;
  for (const [from, to] of moves) {
    for (const name of prefs.getChildList(from)) {
      if (!prefs.prefHasUserValue(name)) continue;
      const target = to + name.slice(from.length);
      try {
        if (!prefs.prefHasUserValue(target)) {
          if (prefs.prefIsLocked?.(target)) {
            log(`[Hune] pref ${name} not moved: ${target} is locked`);
            continue;
          }
          switch (prefs.getPrefType(name)) {
            case STRING:
              prefs.setStringPref(target, prefs.getStringPref(name));
              break;
            case INT:
              prefs.setIntPref(target, prefs.getIntPref(name));
              break;
            case BOOL:
              prefs.setBoolPref(target, prefs.getBoolPref(name));
              break;
            default:
              log(`[Hune] pref ${name} not moved: not a string, int or bool`);
              continue;
          }
          moved++;
        }
        prefs.clearUserPref(name);
      } catch (error) {
        log(`[Hune] pref ${name} not moved: ${error}`);
      }
    }
  }
  return moved;
}

/** [old name, new name]: files and folders of the profile that were renamed. */
export const FILE_MOVES = [
  [
    "floorp-remote-notifications-cache-v1.json",
    "hune-remote-notifications-cache-v1.json",
  ],
  ["floorp-workspaces-sync-v2.json", "hune-workspaces-sync-v2.json"],
  ["floorp-workspaces-sync.json", "hune-workspaces-sync.json"],
  [
    "floorp-workspace-container-bindings.json",
    "hune-workspace-container-bindings.json",
  ],
  ["floorp-workspaces-migration.json", "hune-workspaces-migration.json"],
  ["floorp-os", "hune-os"],
];

/**
 * Renames the profile's files and folders that still carry Floorp's name.
 * A file already present under the new name is left alone. Each rename has
 * its own try: one that fails (a file in use) is reported to `log` and does
 * not stop the others. Synchronous, so that it is finished before any
 * feature reads these files. Returns the old names it moved.
 * @param {{
 *   exists(name: string): boolean,
 *   move(from: string, to: string): void,
 * }} fs  names relative to the profile folder
 * @param {string[][]} [moves]
 * @param {(line: string) => void} [log]
 * @returns {string[]}
 */
export function migrateProfileFiles(fs, moves = FILE_MOVES, log = () => {}) {
  const moved = [];
  for (const [from, to] of moves) {
    try {
      if (!fs.exists(from) || fs.exists(to)) continue;
      fs.move(from, to);
      moved.push(from);
    } catch (error) {
      log(`[Hune] profile file ${from} not renamed: ${error}`);
    }
  }
  return moved;
}
