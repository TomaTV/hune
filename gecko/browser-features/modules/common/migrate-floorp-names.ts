// SPDX-License-Identifier: MPL-2.0

// Hune: settings and profile files kept under Floorp's old names move to
// Hune's (docs/rename.md). This module does its work when it is evaluated and
// must be the first import of the earliest modules (NoranekoStartup,
// BrowserGlue): ES modules evaluate their imports in order, so nothing that
// reads a pref or a profile file at load time runs before it. It is
// synchronous and safe to run twice.
try {
  const { migrateFloorpPrefs, migrateFloorpFiles } = ChromeUtils
    .importESModule(
      "resource://hune-modules/HunePrefMigration.sys.mjs",
    ) as {
      migrateFloorpPrefs: () => number;
      migrateFloorpFiles: () => string[];
    };
  migrateFloorpPrefs();
  migrateFloorpFiles();
} catch (error) {
  console.error("[Hune] pref migration failed:", error);
}
