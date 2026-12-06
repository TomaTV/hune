// SPDX-License-Identifier: MPL-2.0
//
// Every check of Hune's own TypeScript in one command (G13): format, lint,
// type check and unit tests of Hune's features and tools. Floorp's own code
// keeps Floorp's checks (`deno task test:host`). Works on Windows and Linux.
//
//   deno run -A hune/check.ts

const FEATURES = [
  "hune-theme",
  "hune-spaces",
  "hune-pages",
  "hune-mods",
  "hune-space-theme",
]
  .map((f) => `browser-features/chrome/common/${f}`);
const TOOLS = [...Deno.readDirSync("hune")]
  .filter((e) => e.isFile && e.name.endsWith(".ts"))
  .map((e) => `hune/${e.name}`)
  .sort();
const SLOPPY = "--unstable-sloppy-imports"; // Vite-style extensionless imports

const STEPS: [string, string[]][] = [
  ["format", ["fmt", "--check", ...FEATURES, ...TOOLS]],
  ["lint", ["lint", ...FEATURES, ...TOOLS]],
  [
    "types",
    ["check", SLOPPY, ...FEATURES.map((f) => `${f}/index.ts`), ...TOOLS],
  ],
  ["feature tests", ["test", "-A", SLOPPY, "hune/features_test.ts"]],
  ["main menu tests", ["test", "-A", SLOPPY, "hune/appmenu_test.ts"]],
  ["apply tests", ["test", "-A", "hune/apply_test.ts"]],
  ["route tests", ["test", "-A", "hune/routes_test.ts"]],
  ["release tests", ["test", "-A", "hune/release_test.ts"]],
  ["update tests", ["test", "-A", "hune/update_test.ts"]],
  ["update check tests", ["test", "-A", "hune/update_check_test.ts"]],
  ["release workflow tests", ["test", "-A", "hune/release_workflow_test.ts"]],
  ["release notes tests", ["test", "-A", "hune/notes_test.ts"]],
  ["upstream tests", ["test", "-A", "hune/upstream_test.ts"]],
  ["language tests", ["test", "-A", "hune/locales_test.ts"]],
  ["page locale tests", ["test", "-A", "hune/locales_pages_test.ts"]],
  ["page tests", ["test", "-A", "hune/pages_test.ts"]],
  ["library page tests", ["test", "-A", "hune/library_test.ts"]],
  ["passwords sign-in tests", ["test", "-A", "hune/passwords_test.ts"]],
  ["memory tests", ["test", "-A", "hune/memory_test.ts"]],
  ["perfmon tests", ["test", "-A", "hune/perfmon_test.ts"]],
  ["migration tests", ["test", "-A", "hune/migrate-profile_test.ts"]],
  ["wallpaper tests", ["test", "-A", "hune/wallpaper_test.ts"]],
  ["settings tests", ["test", "-A", "hune/settings_test.ts"]],
  ["installer tests", ["test", "-A", "hune/installer_test.ts"]],
  ["default reminder tests", ["test", "-A", "hune/default_reminder_test.ts"]],
  ["default browser tests", ["test", "-A", "hune/default_browser_test.ts"]],
  ["omni tests", ["test", "-A", "hune/omni_test.ts"]],
  ["size tests", ["test", "-A", "hune/sizes_test.ts"]],
  ["qa tests", [
    "test",
    "-A",
    "hune/qa_test.ts",
    "hune/qa_sandbox_test.ts",
    "hune/devurls_test.ts",
  ]],
  ["visual tests", [
    "test",
    "-A",
    "hune/visual_test.ts",
    "hune/visual_expect_test.ts",
  ]],
  ["ad blocker tests", ["test", "-A", "hune/adblock_test.ts"]],
  ["minify tests", ["test", "-A", "hune/minify_test.ts"]],
  ["pack tests", ["test", "-A", "hune/packs_test.ts"]],
  ["rename tests", ["test", "-A", "hune/rename_test.ts"]],
  ["pref migration tests", ["test", "-A", "hune/pref_migration_test.ts"]],
  ["extensions tests", ["test", "-A", "hune/extensions_test.ts"]],
  ["import tests", ["test", "-A", "hune/import_test.ts"]],
  ["first launch tests", ["test", "-A", "hune/firstrun_test.ts"]],
  ["rename check", ["run", "-A", "hune/rename.ts", "--check"]],
];

let failed = 0;
for (const [name, args] of STEPS) {
  const started = Date.now();
  const out = await new Deno.Command(Deno.execPath(), {
    args,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`${out.success ? "ok  " : "FAIL"} ${name} (${seconds} s)`);
  if (!out.success) {
    failed++;
    const text = new TextDecoder().decode(out.stdout) +
      new TextDecoder().decode(out.stderr);
    console.log(text.split("\n").slice(-30).join("\n"));
  }
}
console.log(failed ? `${failed} step(s) failed` : "all checks passed");
Deno.exit(failed ? 1 : 0);
