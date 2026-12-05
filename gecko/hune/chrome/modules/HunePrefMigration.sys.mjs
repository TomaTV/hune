// SPDX-License-Identifier: MPL-2.0
//
// Carries a profile's Floorp-named settings and files over to Hune's names
// (docs/rename.md). browser-features/modules/common/migrate-floorp-names.ts
// runs it first in the two earliest modules, before any feature reads a pref
// or a file. Everything here is synchronous on purpose.

import {
  migratePrefs,
  migrateProfileFiles,
} from "resource://hune-modules/HunePrefMigrationCore.mjs";

const warn = (line) => console.warn(line);

/** @returns {number} how many prefs moved */
export function migrateFloorpPrefs() {
  return migratePrefs(Services.prefs, undefined, warn);
}

/** @returns {string[]} the files and folders it renamed */
export function migrateFloorpFiles() {
  const at = (name) => {
    const file = Services.dirsvc.get("ProfD", Ci.nsIFile).clone();
    file.append(name);
    return file;
  };
  return migrateProfileFiles({
    exists: (name) => at(name).exists(),
    move: (from, to) => at(from).moveTo(null, to),
  }, undefined, warn);
}
