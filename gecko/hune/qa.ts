// SPDX-License-Identifier: MPL-2.0
//
// Headless QA of a packaged or installed Hune (PLAN-2026-12-04, part 2).
// Each check starts Hune with Marionette on a fresh profile, records what
// it saw in <out>/qa-<check>.json and never stops the others: a failing
// check is written down, the next one runs.
//
//   deno run -A hune/qa.ts --bin <Hune folder> [--out _dist/hune-qa]
//       [--only pages,onboarding,bookmarks,features,offline,reminder,network]
//       [--langs en-US,fr,de] [--themes day,night] [--network-seconds 120]
//   deno run -A hune/qa.ts report [--out _dist/hune-qa]
//   deno run -A hune/qa.ts step <name> <severity> [--out dir] -- <command...>
//
// `report` merges every qa-*.json (and the step-*.json the CI workflow
// writes for its other steps) into <out>/qa-report.json.
//
// Checks:
//   pages       Hune's pages and the main about: pages, in each language and
//               theme: loaded, 0 console errors from Hune, a screenshot.
//   onboarding  welcome's language follows the system; "nl" falls back to
//               English pages; the first space is named in the language.
//   bookmarks   no Mozilla default bookmark in a new profile.
//   features    spaces, Ctrl+K palette, Glance, split view, mods, importer
//               and the settings (backup of tabs and spaces) work; the
//               Floorp actors Hune trimmed stay
//               off web pages and the new tab (docs/light.md).
//   routes      each hune:// address typed in the address bar and each
//               about: page that leads to Hune's opens its page, and the
//               bar shows hune://<name> (redesign T0).
//   offline     first start in French with no network: French menus from
//               the built-in packs, no language-tools request.
//   reminder    default browser reminder on the 3rd launch only (needs a
//               copy registered by the installer, else "skipped").
//   network     hosts contacted in N idle seconds against docs/connections.md.
//   prefs       hune/prefcheck.ts against the running build (0 differ) and
//               strict tracking protection on a new profile.
//   newtab      first start in French opens one tab, the welcome tour; the
//               tour with an import from a hand-made Zen profile; then
//               Ctrl+T and the New tab button each open a tab, again after
//               a restart (bugs-coeur B1, B3).
//   media       switching tab leaves a video playing; switching space
//               pauses it and music goes on; with the setting off the
//               video keeps playing (B7).
//   prelaunch   first web page with Firefox's spare content process on and
//               off (--prelaunch-rounds sessions each, French): time, blank
//               pages, memory, a first youtube.com load (B5, #49).
//   packs       only with --only packs: a copy of the build without the
//               optional pack files (WebGPU compiler, local AI, DevTools),
//               then with them put back, then restarted (docs/light.md,
//               "Optional packs, step 0"). Opens real windows when
//               GITHUB_ACTIONS is set; not in the CI pass any more: add
//               `qa.ts --bin <installed> --only packs` as a step of
//               hune-gecko-test.yml to run it again.
//   packs-download  only with --only packs-download, on a light build
//               (package.ts --packs): a local server stands in for
//               hune.packs.baseUrl (--packs-dir, default
//               _dist/hune-package/packs); the first start fetches every
//               pack file, the second finds WebGPU and asks for no pack.
//               Writes into the --bin folder (the per-user install).
//
// `step` runs any other command (installer smoke, string check...) and
// writes step-<name>.json with its exit code and the end of its output, so
// one report holds every step of the CI workflow.

import * as path from "@std/path";
import {
  arg,
  type CheckResult,
  chromeNow,
  closeOtherTabs,
  consoleErrors,
  type Finding,
  mergeReport,
  openTab,
  OUT,
  poll,
  quit,
  ROOT,
  runCheck,
  type Severity,
  sleep,
  start,
} from "./qa-core.ts";
import {
  checkFeatures,
  checkMedia,
  checkSleepingTitles,
} from "./qa-features.ts";
import { checkNewTab } from "./qa-newtab.ts";
import {
  checkBookmarks,
  checkMigration,
  checkOnboarding,
} from "./qa-onboarding.ts";
import { checkPacks, checkPacksDownload } from "./qa-packs.ts";
import { checkPages, checkRoutes } from "./qa-pages.ts";
import {
  checkNetwork,
  checkOffline,
  checkPrefs,
  checkPrelaunch,
  checkReminder,
} from "./qa-system.ts";

import { startGuard } from "./qa-sandbox.ts";
import {
  checkAdblockUnpinned,
  checkNewTabUrl,
  checkNoDevUrls,
  checkRealFolders,
  checkSandboxDirs,
} from "./qa-startup.ts";
export * from "./qa-core.ts";
export * from "./qa-startup.ts";
export * from "./qa-pages.ts";
export * from "./qa-onboarding.ts";
export * from "./qa-features.ts";
export * from "./qa-system.ts";
export * from "./qa-packs.ts";
export * from "./qa-newtab.ts";

/** Runs a command and writes step-<name>.json (CI steps in the report). */
async function runStep(
  name: string,
  severity: Severity,
  cmd: string[],
): Promise<number> {
  const t0 = Date.now();
  let code = 1;
  let text = "";
  try {
    const out = await new Deno.Command(cmd[0], {
      args: cmd.slice(1),
      stdout: "piped",
      stderr: "piped",
    }).output();
    code = out.code;
    text = new TextDecoder().decode(out.stdout) +
      new TextDecoder().decode(out.stderr);
  } catch (e) {
    text = String(e);
  }
  console.log(text);
  const tail = text.split(/\r?\n/).filter((l) => l.trim()).slice(-60);
  const result: CheckResult = {
    check: name,
    ok: code === 0,
    seconds: (Date.now() - t0) / 1000,
    details: { command: cmd.join(" "), exitCode: code, output: tail },
    findings: code === 0 ? [] : [{
      check: name,
      what: `${name} failed (exit ${code})`,
      error: tail.filter((l) =>
        /FAIL|ERROR|error|differ|left|Exception/i.test(l)
      )
        .slice(-15).join("\n") || tail.slice(-15).join("\n"),
      severity,
    }],
  };
  Deno.writeTextFileSync(
    path.join(OUT, `step-${name}.json`),
    JSON.stringify(result, null, 2),
  );
  return code;
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  Deno.mkdirSync(OUT, { recursive: true });
  if (Deno.args[0] === "report") {
    const report = mergeReport(OUT);
    Deno.writeTextFileSync(
      path.join(OUT, "qa-report.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(
      `[qa] report: ${report.checks.length} check(s), ${report.findings.length} finding(s) -> ${
        path.join(OUT, "qa-report.json")
      }`,
    );
    for (const x of report.findings) {
      console.log(
        `  [${x.severity}] ${x.check}: ${x.what}${
          x.where ? ` (${x.where})` : ""
        }`,
      );
    }
    Deno.exit(report.ok ? 0 : 1);
  }
  if (Deno.args[0] === "step") {
    const dash = Deno.args.indexOf("--");
    const cmd = Deno.args.slice(dash + 1);
    if (dash < 0 || !cmd.length) {
      throw new Error("step <name> <severity> -- <command...>");
    }
    Deno.exit(await runStep(Deno.args[1], Deno.args[2] as Severity, cmd));
  }
  const bin = path.resolve(arg("--bin", ""));
  if (!Deno.args.includes("--bin")) throw new Error("--bin <Hune folder>");
  const only = arg(
    "--only",
    "pages,onboarding,bookmarks,features,sleeping-titles,routes,offline,reminder,network,prefs,migration,newtab,newtab-url,no-dev-urls,adblock-unpinned,sandbox-dirs,media,prelaunch",
  ).split(",");
  const langs = arg("--langs", "en-US,fr,de").split(",");
  const themes = arg("--themes", "day,night").split(",");
  Deno.mkdirSync(path.join(OUT, "shots"), { recursive: true });
  const realGuard = await startGuard();
  let failed = 0;
  const go = async (
    name: string,
    fn: (d: Record<string, unknown>, f: Finding[]) => Promise<string | void>,
  ) => {
    if (!only.includes(name)) return;
    const r = await runCheck(name, fn);
    if (!r.ok && !r.skipped) failed++;
  };
  await go("pages", (d, f) => checkPages(bin, langs, themes, d, f));
  await go("onboarding", (d, f) => checkOnboarding(bin, d, f));
  await go("bookmarks", (d, f) => checkBookmarks(bin, d, f));
  await go("features", (d, f) => checkFeatures(bin, d, f));
  await go("sleeping-titles", (d, f) => checkSleepingTitles(bin, d, f));
  await go("routes", (d, f) => checkRoutes(bin, d, f));
  await go("offline", (d, f) => checkOffline(bin, d, f));
  await go("reminder", (d, f) => checkReminder(bin, d, f));
  await go("prefs", (d, f) => checkPrefs(bin, d, f));
  await go("migration", (d, f) => checkMigration(bin, d, f));
  await go("newtab", (d, f) => checkNewTab(bin, d, f));
  await go("newtab-url", (d, f) => checkNewTabUrl(bin, d, f));
  await go("no-dev-urls", (d, f) => checkNoDevUrls(bin, d, f));
  await go("adblock-unpinned", (d, f) => checkAdblockUnpinned(bin, d, f));
  await go("sandbox-dirs", (d, f) => checkSandboxDirs(bin, d, f));
  await go("media", (d, f) => checkMedia(bin, d, f));
  await go(
    "prelaunch",
    (d, f) => checkPrelaunch(bin, Number(arg("--prelaunch-rounds", "4")), d, f),
  );
  await go(
    "network",
    (d, f) => checkNetwork(bin, Number(arg("--network-seconds", "120")), d, f),
  );
  await go("packs", (d, f) => checkPacks(bin, d, f));
  await go(
    "packs-download",
    (d, f) =>
      checkPacksDownload(
        bin,
        path.resolve(
          arg("--packs-dir", path.join(ROOT, "_dist", "hune-package", "packs")),
        ),
        d,
        f,
      ),
  );
  const guard = await runCheck(
    "real-folders",
    (d, f) => checkRealFolders(realGuard, d, f),
  );
  if (!guard.ok) failed++;
  Deno.exit(failed ? 1 : 0);
}

/** The session helpers, for the visual bench (hune/visual.ts). */
export const sessionKit = {
  start,
  quit,
  poll,
  sleep,
  openTab,
  closeOtherTabs,
  consoleErrors,
  chromeNow,
};

if (import.meta.main) await main();
