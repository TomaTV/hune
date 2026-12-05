// SPDX-License-Identifier: MPL-2.0
//
// Carries a profile's Floorp-named settings and files over to Hune's names
// (docs/rename.md). NoranekoStartup.sys.mts runs it first, before any
// feature reads a pref or a file.

import {
  migratePrefs,
  migrateProfileFiles,
} from "resource://hune-modules/HunePrefMigrationCore.mjs";

/** @returns {number} how many prefs moved */
export function migrateFloorpPrefs() {
  return migratePrefs(Services.prefs);
}

/** @returns {Promise<string[]>} the files and folders it renamed */
export function migrateFloorpFiles() {
  const at = (name) => PathUtils.join(PathUtils.profileDir, name);
  return migrateProfileFiles({
    exists: (name) => IOUtils.exists(at(name)),
    move: (from, to) => IOUtils.move(at(from), at(to)),
  });
}
