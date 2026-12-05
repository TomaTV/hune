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
 * Returns how many prefs it moved.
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
 * }} prefs
 * @param {string[][]} [moves]
 * @returns {number}
 */
export function migratePrefs(prefs, moves = MOVES) {
  let moved = 0;
  for (const [from, to] of moves) {
    for (const name of prefs.getChildList(from)) {
      if (!prefs.prefHasUserValue(name)) continue;
      const target = to + name.slice(from.length);
      if (!prefs.prefHasUserValue(target)) {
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
            continue;
        }
        moved++;
      }
      prefs.clearUserPref(name);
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
 * A file already present under the new name is left alone. Returns the old
 * names it moved.
 * @param {{
 *   exists(name: string): Promise<boolean>,
 *   move(from: string, to: string): Promise<void>,
 * }} fs  names relative to the profile folder
 * @param {string[][]} [moves]
 * @returns {Promise<string[]>}
 */
export async function migrateProfileFiles(fs, moves = FILE_MOVES) {
  const moved = [];
  for (const [from, to] of moves) {
    if (!(await fs.exists(from)) || (await fs.exists(to))) continue;
    await fs.move(from, to);
    moved.push(from);
  }
  return moved;
}
