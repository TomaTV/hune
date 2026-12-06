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
import { existsSync } from "@std/fs";
import { MarionetteClient } from "../tools/src/browser_connector.ts";
import {
  PACK_LIST,
  type PackFile,
  parsePackList,
} from "./chrome/modules/HunePacksCore.mjs";

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : fallback;
}

const OUT = path.resolve(arg("--out", path.join(ROOT, "_dist", "hune-qa")));
const IS_WINDOWS = Deno.build.os === "windows";

/** Console sources and messages that belong to Hune's layer. */
export const HUNE_SOURCE =
  /chrome:\/\/hune|resource:\/\/hune-|hune-(theme|spaces|pages|mods|glance|layout)|\/hune\/chrome\/|\[hune/i;

export interface ConsoleError {
  source: string;
  message: string;
  time: number;
}

export type Severity = "blocks daily use" | "visible bug" | "cosmetic";

export interface Finding {
  check: string;
  what: string;
  error: string;
  where?: string;
  severity: Severity;
}

export interface CheckResult {
  check: string;
  ok: boolean;
  skipped?: string;
  seconds: number;
  details: Record<string, unknown>;
  findings: Finding[];
}

/** Hosts Hune may contact on its own when idle (docs/connections.md). */
export const EXPECTED_HOSTS: Array<[RegExp, string]> = [
  [/^firefox\.settings\.services\.mozilla\.com$/, "Remote Settings"],
  [/^firefox-settings-attachments\.cdn\.mozilla\.net$/, "Remote Settings"],
  [/^content-signature-2\.cdn\.mozilla\.net$/, "Remote Settings signature"],
  [/^push\.services\.mozilla\.com$/, "web push"],
  [/^aus5\.mozilla\.org$/, "media plugin list"],
  [/^ciscobinary\.openh264\.org$/, "OpenH264"],
  // uBlock Origin is no longer installed at first start (it is offered in
  // the welcome tour, which an idle run never ends), so neither AMO's
  // download nor its filter lists belong here.
  [/^(versioncheck(-bg)?\.)?addons\.mozilla\.org$/, "add-on updates"],
  [
    /^dl\.hunebrowser\.app$/,
    "Hune's optional packs (light builds), update server (builds with a release key)",
  ],
  [
    /^(github\.com|release-assets\.githubusercontent\.com|objects\.githubusercontent\.com)$/,
    "Hune's update check (builds with a release key)",
  ],
];

export function explainHost(host: string): string | null {
  for (const [re, why] of EXPECTED_HOSTS) if (re.test(host)) return why;
  return null;
}

/** Errors of Hune's layer among console errors. */
export function huneErrors(errors: ConsoleError[]): ConsoleError[] {
  return errors.filter((e) =>
    HUNE_SOURCE.test(e.source) || HUNE_SOURCE.test(e.message)
  );
}

/** Merges qa-*.json and step-*.json of a folder into one report. */
export function mergeReport(dir: string): {
  generated: string;
  ok: boolean;
  checks: CheckResult[];
  findings: Finding[];
} {
  const checks: CheckResult[] = [];
  for (
    const e of [...Deno.readDirSync(dir)].sort((a, b) =>
      a.name.localeCompare(b.name)
    )
  ) {
    if (!e.isFile || !/^(qa|step)-.+\.json$/.test(e.name)) continue;
    try {
      checks.push(JSON.parse(Deno.readTextFileSync(path.join(dir, e.name))));
    } catch (err) {
      checks.push({
        check: e.name,
        ok: false,
        seconds: 0,
        details: {},
        findings: [{
          check: e.name,
          what: "result file unreadable",
          error: String(err),
          severity: "visible bug",
        }],
      });
    }
  }
  const findings = checks.flatMap((c) => c.findings ?? []);
  return {
    generated: new Date().toISOString(),
    ok: checks.every((c) => c.ok || c.skipped),
    checks,
    findings,
  };
}

// ---------------------------------------------------------------------------
// Browser sessions

interface Session {
  m: MarionetteClient;
  child: Deno.ChildProcess;
  profile: string;
  started: number;
}

let nextPort = 2900;

function exeOf(bin: string): string {
  return path.join(bin, IS_WINDOWS ? "hune.exe" : "hune-bin");
}

async function waitPort(port: number, seconds = 90): Promise<void> {
  for (let i = 0; i < seconds; i++) {
    try {
      (await Deno.connect({ hostname: "127.0.0.1", port })).close();
      return;
    } catch {
      await sleep(1000);
    }
  }
  throw new Error(`Marionette did not open port ${port}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function prefLine(name: string, value: string | number | boolean): string {
  return `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});`;
}

async function start(
  bin: string,
  opts: {
    profile?: string;
    prefs?: Record<string, string | number | boolean>;
    env?: Record<string, string>;
    /** A real window (packs check on CI only: WebGPU needs the GPU process). */
    headed?: boolean;
    /** After the profile, as from a link: `hune.exe <url>`. */
    args?: string[];
  } = {},
): Promise<Session> {
  const port = nextPort++;
  const profile = opts.profile ??
    Deno.makeTempDirSync({ prefix: "hune-qa-profile-" });
  const lines = [prefLine("marionette.port", port)];
  for (const [k, v] of Object.entries(opts.prefs ?? {})) {
    lines.push(prefLine(k, v));
  }
  // user.js is read at every start: rewrite it with this run's port.
  Deno.writeTextFileSync(
    path.join(profile, "user.js"),
    lines.join("\n") + "\n",
  );
  const env: Record<string, string> = {
    MOZ_CRASHREPORTER_DISABLE: "1",
    ...(opts.headed ? {} : {
      MOZ_HEADLESS: "1",
      MOZ_HEADLESS_WIDTH: "1440",
      MOZ_HEADLESS_HEIGHT: "900",
    }),
    MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1",
    ...(opts.env ?? {}),
  };
  if (!IS_WINDOWS && !env.HOME) {
    env.HOME = Deno.makeTempDirSync({ prefix: "hune-qa-home-" });
  }
  const started = Date.now();
  const child = new Deno.Command(exeOf(bin), {
    args: [
      ...(opts.headed ? [] : ["--headless"]),
      "--marionette",
      "--no-remote",
      "-profile",
      profile,
      ...(opts.args ?? []),
    ],
    env,
    stdout: "null",
    stderr: "null",
  }).spawn();
  try {
    await waitPort(port);
    const m = await MarionetteClient.connect(port);
    await m.setContext("chrome");
    await poll(
      () =>
        m.executeScript(
          "return !!(window.gBrowser && gBrowser.tabs.length && window.delayedStartupPromise);",
        ),
      Boolean,
      60,
    );
    try {
      await m.send("WebDriver:SetWindowRect", { width: 1440, height: 900 });
    } catch { /* screenshots keep the default size */ }
    return { m, child, profile, started };
  } catch (e) {
    try {
      child.kill();
    } catch { /* gone */ }
    await child.status;
    throw e;
  }
}

async function quit(s: Session): Promise<boolean> {
  try {
    await s.m.setContext("chrome");
    await s.m.send("Marionette:Quit", { flags: ["eAttemptQuit"] });
  } catch { /* the connection closes as the browser quits */ }
  const timer = setTimeout(() => {
    try {
      s.child.kill();
    } catch { /* gone */ }
  }, 30_000);
  const status = await s.child.status;
  clearTimeout(timer);
  return status.success;
}

async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  seconds = 20,
): Promise<T> {
  let last: T;
  try {
    last = await fn();
  } catch {
    last = undefined as T;
  }
  for (let i = 0; i < seconds * 4 && !ok(last); i++) {
    await sleep(250);
    try {
      last = await fn();
    } catch { /* the page may be navigating */ }
  }
  return last;
}

const CONSOLE_ERRORS = `
  const since = arguments[0];
  return Services.console.getMessageArray()
    .filter(e => e instanceof Ci.nsIScriptError &&
      !(e.flags & Ci.nsIScriptError.warningFlag) &&
      !(e.flags & Ci.nsIScriptError.infoFlag) &&
      e.timeStamp >= since)
    .map(e => ({ source: (e.sourceName || "") + (e.lineNumber ? ":" + e.lineNumber : ""),
      message: e.errorMessage, time: e.timeStamp }));
`;

async function consoleErrors(
  m: MarionetteClient,
  since: number,
): Promise<ConsoleError[]> {
  await m.setContext("chrome");
  return await m.executeScript(CONSOLE_ERRORS, [since]);
}

async function chromeNow(m: MarionetteClient): Promise<number> {
  await m.setContext("chrome");
  return await m.executeScript("return Date.now();");
}

/**
 * Opens url in a new selected tab and switches Marionette to it. The handle
 * is the new tab's own browsing context id: the last handle of the window is
 * not always the new tab while an old one is still closing (issue #49).
 */
async function openTab(m: MarionetteClient, url: string): Promise<void> {
  await m.setContext("chrome");
  const id = String(
    await m.executeScript(
      "const t = gBrowser.addTrustedTab(arguments[0]); gBrowser.selectedTab = t; return t.linkedBrowser.browsingContext?.id ?? '';",
      [url],
    ),
  );
  const handles: string[] = await m.send("WebDriver:GetWindowHandles");
  await m.send("WebDriver:SwitchToWindow", {
    handle: handles.includes(id) ? id : handles[handles.length - 1],
  });
  await m.setContext("content");
}

async function closeOtherTabs(m: MarionetteClient): Promise<void> {
  await m.setContext("chrome");
  const keep = String(
    await m.executeScript(
      "for (const t of [...gBrowser.tabs]) if (t !== gBrowser.selectedTab) gBrowser.removeTab(t, { animate: false }); return gBrowser.selectedBrowser.browsingContext?.id ?? '';",
    ),
  );
  // The next page must not open while a closing tab still holds a handle.
  const handles: string[] = await poll(
    () => m.send("WebDriver:GetWindowHandles"),
    (h: string[]) => Array.isArray(h) && h.length === 1,
    10,
  );
  await m.send("WebDriver:SwitchToWindow", {
    handle: handles?.includes?.(keep) ? keep : handles[0],
  });
}

/**
 * The pages of the check that start a content process (`web`, `file`): the
 * only ones that issue #49 leaves blank.
 */
const STARTS_A_PROCESS = ["certerror", "pdf"];

/** What a tab looks like when it is not drawn (evidence for #49). */
async function tabState(m: MarionetteClient): Promise<string> {
  try {
    await m.setContext("chrome");
    const chrome = await m.executeScript(
      "const b = gBrowser.selectedBrowser; return JSON.stringify({ tabs: gBrowser.tabs.length, uri: b.currentURI?.spec, bc: b.browsingContext?.id, busy: gBrowser.selectedTab.hasAttribute('busy'), remote: b.isRemoteBrowser });",
    );
    const procs = await m.executeScript(
      "return ChromeUtils.getAllDOMProcesses().map((p) => p.remoteType || 'parent').join(',');",
    );
    const handles = await m.send("WebDriver:GetWindowHandles");
    await m.setContext("content");
    const content = await m.executeScript(
      "return JSON.stringify({ href: location.href, ready: document.readyState, viewer: !!document.querySelector('#viewer'), pages: document.querySelectorAll('.page').length });",
    );
    return `not drawn: processes=${procs} chrome=${chrome} handles=${
      JSON.stringify(handles)
    } content=${content}`;
  } catch (e) {
    return `not drawn, state unreadable: ${e}`;
  }
}

function finding(
  check: string,
  what: string,
  error: string,
  severity: Severity,
  where?: string,
): Finding {
  return { check, what, error, severity, ...(where ? { where } : {}) };
}

async function runCheck(
  name: string,
  fn: (details: Record<string, unknown>, findings: Finding[]) => Promise<
    string | void
  >,
): Promise<CheckResult> {
  const t0 = Date.now();
  const details: Record<string, unknown> = {};
  const findings: Finding[] = [];
  let skipped: string | undefined;
  try {
    const s = await fn(details, findings);
    if (typeof s === "string") skipped = s;
  } catch (e) {
    findings.push(
      finding(
        name,
        "check stopped",
        e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e),
        "blocks daily use",
      ),
    );
  }
  const result: CheckResult = {
    check: name,
    ok: findings.length === 0,
    ...(skipped ? { skipped } : {}),
    seconds: (Date.now() - t0) / 1000,
    details,
    findings,
  };
  Deno.writeTextFileSync(
    path.join(OUT, `qa-${name}.json`),
    JSON.stringify(result, null, 2),
  );
  console.log(
    `[qa] ${result.ok ? "ok  " : skipped ? "skip" : "FAIL"} ${name} (${
      result.seconds.toFixed(0)
    } s)${skipped ? `: ${skipped}` : ""}${
      findings.length ? `: ${findings.length} finding(s)` : ""
    }`,
  );
  return result;
}

// ---------------------------------------------------------------------------
// Checks

/** A one-page PDF, written by hand (no tool, no external file). */
export function tinyPdf(text: string): string {
  const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) body += `${String(o).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${
    objs.length + 1
  } /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return body;
}

interface PageSpec {
  name: string;
  url: string;
  /** A script (content) that returns true once the page is drawn. */
  ready: string;
  /**
   * A script (content) that returns "" when the page shows what Hune wants
   * and the problem otherwise; arguments[0] is the language requested.
   */
  check?: string;
}

/** about:preferences: no policy banner, opens on General, no account or sync. */
const PREFERENCES_CHECK = `
  const shown = (el) => !!el && getComputedStyle(el).display !== "none";
  const banner = document.getElementById("policies-container-content");
  if (shown(banner)) return "the 'managed by your organization' banner is visible";
  const first = document.getElementById("category-sync");
  const imports = document.querySelector('setting-group[groupid="importBrowserData"]');
  if (!imports || imports.offsetParent === null) {
    return "does not open on the first pane (no import group drawn)";
  }
  const label = (first?.label || first?.getAttribute("label") || "").trim();
  if (arguments[0].startsWith("en") && label && label !== "General") {
    return "first pane is named '" + label + "', not 'General'";
  }
  const groups = [...document.querySelectorAll("setting-group")].filter((g) =>
    ["account", "accountDisabled", "sync", "referrals"].includes(g.getAttribute("groupid")) && shown(g));
  if (groups.length) return "account or sync group visible: " + groups.map((g) => g.getAttribute("groupid"));
  return "";
`;

/** about:logins: nothing about Sync or breach alerts in the intro. */
const LOGINS_CHECK = `
  const intro = document.querySelector("login-intro");
  const text = (intro?.shadowRoot?.textContent ?? "").replace(/\\s+/g, " ");
  if (!text.includes("Hune") && arguments[0].startsWith("en")) return "intro not drawn: " + text.slice(0, 80);
  const bad = text.match(/breach|firefox|mozilla|floorp|sign in|turn on sync/i);
  return bad ? "intro still says '" + bad[0] + "'" : "";
`;

function pageList(pdfUrl: string): PageSpec[] {
  // about:downloads has no <body>: any drawn element counts.
  const body = "return document.readyState === 'complete' && " +
    "(document.body ?? document.documentElement).childElementCount > 0;";
  return [
    { name: "newtab", url: "about:newtab", ready: body },
    { name: "welcome", url: "about:welcome", ready: body },
    {
      name: "settings",
      url: "about:settings",
      ready:
        "return document.querySelectorAll('#sections section').length > 0;",
    },
    { name: "history", url: "about:history", ready: body },
    { name: "bookmarks", url: "about:bookmarks", ready: body },
    { name: "config", url: "about:config", ready: body },
    { name: "memory", url: "about:memory", ready: body },
    { name: "downloads", url: "about:downloads", ready: body },
    {
      name: "passwords",
      url: "about:logins",
      ready: body,
      check: LOGINS_CHECK,
    },
    { name: "addons", url: "about:addons", ready: body },
    {
      name: "preferences",
      url: "about:preferences",
      ready: body,
      check: PREFERENCES_CHECK,
    },
    {
      name: "certerror",
      url:
        "about:certerror?e=nssBadCert&u=https%3A//expired.example.org/&c=UTF-8&d=%20",
      ready: body,
    },
    {
      name: "pdf",
      url: pdfUrl,
      ready:
        "return !!document.querySelector('#viewer .page, .pdfViewer .page');",
    },
  ];
}

async function checkPages(
  bin: string,
  langs: string[],
  themes: string[],
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const shots = path.join(OUT, "shots");
  Deno.mkdirSync(shots, { recursive: true });
  const tmp = Deno.makeTempDirSync({ prefix: "hune-qa-pdf-" });
  const pdf = path.join(tmp, "hune-qa.pdf");
  Deno.writeTextFileSync(pdf, tinyPdf("Hune QA"));
  const pages = pageList(path.toFileUrl(pdf).href);
  const rows: Array<Record<string, unknown>> = [];
  for (const lang of langs) {
    for (const theme of themes) {
      const label = `${lang}-${theme}`;
      const prefs = {
        "intl.locale.requested": lang,
        "hune.theme.mode": theme,
        // Opened by the check itself, not by the first-run flow.
        "browser.aboutwelcome.enabled": false,
      };
      let s: Session;
      try {
        s = await start(bin, { prefs });
      } catch (e) {
        f.push(
          finding("pages", `${label}: start`, String(e), "blocks daily use"),
        );
        continue;
      }
      let m = s.m;
      await m.setContext("chrome");
      const appLocale = await m.executeScript(
        "return Services.locale.appLocaleAsBCP47;",
      );
      const attr = await m.executeScript(
        "return document.documentElement.getAttribute('hune-theme');",
      );
      rows.push({ run: label, appLocale, chromeTheme: attr });
      if (!appLocale.toLowerCase().startsWith(lang.split("-")[0])) {
        f.push(finding(
          "pages",
          `${label}: interface language`,
          `appLocaleAsBCP47 = ${appLocale}, requested ${lang}`,
          "visible bug",
        ));
      }
      if (attr !== theme) {
        f.push(finding(
          "pages",
          `${label}: window theme`,
          `hune-theme = ${attr}, hune.theme.mode = ${theme}`,
          "visible bug",
        ));
      }
      for (const p of pages) {
        const since = await chromeNow(m);
        let loaded = false;
        let title = "";
        let shot = "";
        let error = "";
        try {
          await openTab(m, p.url);
          // pdf.js on a busy runner once took longer than 20 s (QA-LAPTOP.md 5).
          const wait = p.name === "pdf" ? 15 : 20;
          loaded = Boolean(
            await poll(() => m.executeScript(p.ready), Boolean, wait),
          );
          if (!loaded && STARTS_A_PROCESS.includes(p.name)) {
            // Issue #49: in some French and German sessions on the Windows
            // runner no content process ever starts for the first page that
            // needs one (the certificate error, the PDF); a new tab of the
            // same session stays blank too. A new session draws it. The
            // first state is kept (JOURNAL.md 2026-12-05 "Verification v1").
            d[`restart-${label}-${p.name}`] = await tabState(m);
            await quit(s);
            s = await start(bin, { prefs });
            m = s.m;
            await openTab(m, p.url);
            loaded = Boolean(
              await poll(() => m.executeScript(p.ready), Boolean, 40),
            );
          }
          if (!loaded && STARTS_A_PROCESS.includes(p.name)) {
            error = await tabState(m);
          }
          if (p.check && loaded) {
            // The panes and the intro are drawn a moment after the body.
            let problem = "";
            for (let i = 0; i < 20; i++) {
              problem = String(
                await m.executeScript(p.check, [lang]).catch((e: unknown) =>
                  `check failed: ${e instanceof Error ? e.message : e}`
                ),
              );
              if (!problem) break;
              await sleep(500);
            }
            if (problem) {
              f.push(finding(
                "pages",
                `${p.name} (${label}): ${problem}`,
                p.url,
                "visible bug",
              ));
            }
          }
          title = await m.getTitle();
          await sleep(1500); // late errors and fonts
          shot = path.join("shots", `${p.name}-${label}.png`);
          await Deno.writeFile(
            path.join(OUT, shot),
            await m.takeScreenshot({ full: false }),
          );
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
        }
        const errors = await consoleErrors(m, since);
        const hune = huneErrors(errors);
        rows.push({
          run: label,
          page: p.name,
          url: p.url,
          loaded,
          title,
          screenshot: shot,
          consoleErrors: errors.length,
          huneErrors: hune,
          otherErrors: errors.filter((e) => !hune.includes(e)).slice(0, 10),
          ...(error ? { error } : {}),
        });
        if (!loaded || error) {
          f.push(finding(
            "pages",
            `${p.name} (${label}) did not load`,
            error ||
              `page not drawn after ${
                STARTS_A_PROCESS.includes(p.name)
                  ? "a first try and a new session (40 s)"
                  : "20 s"
              }`,
            p.name === "pdf" || p.name === "certerror"
              ? "visible bug"
              : "blocks daily use",
            p.url,
          ));
        }
        for (const e of hune) {
          f.push(finding(
            "pages",
            `${p.name} (${label}): console error from Hune`,
            e.message,
            "visible bug",
            e.source,
          ));
        }
        try {
          await closeOtherTabs(m);
        } catch { /* next page opens its own tab */ }
      }
      d[`quit-${label}`] = await quit(s);
    }
  }
  d.pages = rows;
  Deno.removeSync(tmp, { recursive: true });
}

async function checkOnboarding(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  // 1. No language requested: the system's.
  let s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  let m = s.m;
  const sys = await m.executeScript(
    "return { system: Services.locale.systemLocales, app: Services.locale.appLocaleAsBCP47, requested: Services.locale.requestedLocales };",
  );
  await openTab(m, "about:welcome");
  const selected = await poll(
    () =>
      m.executeScript(
        "return document.querySelector('#language [aria-checked=\"true\"]')?.dataset.lang || '';",
      ),
    (v: string) => Boolean(v),
  );
  d.system = { ...sys, welcomeLanguage: selected };
  const sysBase = String(sys.system?.[0] ?? "en").split("-")[0];
  const shipped = [
    "en",
    "fr",
    "es",
    "de",
    "it",
    "pt",
    "ru",
    "zh",
    "ja",
    "ko",
    "hi",
    "ar",
  ];
  const want = shipped.includes(sysBase) ? sysBase : "en";
  if (selected !== want) {
    f.push(finding(
      "onboarding",
      "welcome's language does not follow the system",
      `system ${
        sys.system?.join(",")
      }, welcome preselects "${selected}", want "${want}"`,
      "visible bug",
      "hune/chrome/pages/welcome.js:73",
    ));
  }

  // uBlock Origin is offered, not installed by policy: nothing before the
  // tour ends, the box ticked, DuckDuckGo marked as recommended; ending the
  // tour (Skip keeps the defaults) installs it from AMO, signed, allowed in
  // private windows.
  await m.setContext("chrome");
  const UBLOCK_STATE = `return (async () => {
    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
    const a = await AddonManager.getAddonByID("uBlock0@raymondhill.net");
    if (!a) return null;
    const p = await ExtensionPermissions.get(a.id);
    return { version: a.version, active: a.isActive, signed: a.signedState,
      privateWindows: p.permissions.includes("internal:privateBrowsingAllowed") };
  })();`;
  const before = await m.executeScript(UBLOCK_STATE);
  await m.executeScript(
    "gBrowser.selectedBrowser.loadURI(Services.io.newURI('about:welcome?step=search'), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });",
  );
  await m.setContext("content");
  const privacy = await poll(
    () =>
      m.executeScript(`
        const chips = [...document.querySelectorAll("#engines .engine")];
        if (!chips.length) return null;
        const name = (c) => c.querySelector(".name").firstChild.textContent;
        return { adblockTicked: document.getElementById("adblock")?.checked ?? null,
          recommended: chips.filter(c => c.querySelector(".recommended")).map(name),
          engines: chips.map(name) };
      `),
    (v: { adblockTicked: boolean | null; recommended: string[] } | null) =>
      Boolean(v),
  );
  d.adblock = { before, privacy };
  if (before) {
    f.push(finding(
      "onboarding",
      "uBlock Origin installed before the welcome tour's choice",
      JSON.stringify(before),
      "visible bug",
      "hune/policies/policies.json",
    ));
  }
  if (privacy?.adblockTicked !== true) {
    f.push(finding(
      "onboarding",
      "welcome: the ad blocker box is not ticked by default",
      JSON.stringify(privacy),
      "visible bug",
      "hune/chrome/pages/welcome.html",
    ));
  }
  if (JSON.stringify(privacy?.recommended) !== '["DuckDuckGo"]') {
    f.push(finding(
      "onboarding",
      "welcome: DuckDuckGo is not the one engine marked recommended",
      JSON.stringify(privacy),
      "cosmetic",
      "hune/chrome/pages/welcome.js",
    ));
  }
  // Every step skipped, then "Open Hune": the defaults apply.
  await m.executeScript(
    "for (let i = 0; i < 6; i++) document.getElementById('skip').click(); document.getElementById('next').click();",
  );
  await m.setContext("chrome");
  const after = await poll(
    () => m.executeScript(UBLOCK_STATE),
    (v: { active?: boolean; privateWindows?: boolean } | null) =>
      Boolean(v?.active && v.privateWindows),
    90,
  );
  d.adblock = { before, privacy, afterTour: after };
  if (!after?.active || !after.privateWindows) {
    f.push(finding(
      "onboarding",
      "uBlock Origin not installed, active and allowed in private windows after the tour",
      JSON.stringify(after),
      "blocks daily use",
      "hune/chrome/modules/HuneAdblock.sys.mjs",
    ));
  }
  await quit(s);

  // 2. Dutch requested (not shipped): pages fall back to English.
  s = await start(bin, {
    prefs: {
      "intl.locale.requested": "nl",
      "browser.aboutwelcome.enabled": false,
    },
  });
  m = s.m;
  const nlApp = await m.executeScript(
    "return Services.locale.appLocaleAsBCP47;",
  );
  await openTab(m, "about:newtab");
  const nlPage = await poll(
    () =>
      m.executeScript(
        "return document.readyState === 'complete' ? (globalThis.HuneI18n?.lang ?? document.documentElement.lang ?? '') : '';",
      ),
    (v: string) => Boolean(v),
  );
  d.dutch = { appLocale: nlApp, pageLanguage: nlPage };
  if (!String(nlPage).startsWith("en")) {
    f.push(finding(
      "onboarding",
      "Dutch requested: pages not in English",
      `page language "${nlPage}", app locale ${nlApp}`,
      "visible bug",
      "hune/chrome/pages/i18n.js:38",
    ));
  }
  await quit(s);

  // 3. First space named in the language (French).
  s = await start(bin, {
    prefs: {
      "intl.locale.requested": "fr",
      "browser.aboutwelcome.enabled": false,
    },
  });
  m = s.m;
  await m.setContext("chrome");
  const spaces = await poll(
    () =>
      m.executeScript(`
        const root = document.getElementById("hune-spaces");
        if (!root) return null;
        return { label: root.querySelector("label, .hune-spaces-label")?.textContent ?? root.textContent?.trim() ?? "",
          names: [...root.querySelectorAll("[aria-label]")].map(e => e.getAttribute("aria-label")) };
      `),
    (v: { label: string; names: string[] } | null) => Boolean(v?.label),
  );
  d.firstSpace = spaces;
  const name = String(spaces?.label ?? spaces?.names?.[0] ?? "");
  if (!name || /^(workspace|default workspace|space)\b/i.test(name)) {
    f.push(finding(
      "onboarding",
      "first space not named in French",
      `first space "${name}"`,
      "cosmetic",
      "browser-features/chrome/common/hune-spaces/index.ts:194",
    ));
  }
  await quit(s);
}

async function checkBookmarks(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  const { m } = s;
  await sleep(5000); // default bookmarks are written after startup
  const r = await m.executeScript(`
    const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
    return PlacesUtils.withConnectionWrapper("hune-qa", async db => {
      const rows = await db.execute("SELECT b.title, p.url FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk WHERE b.parent NOT IN (0) AND b.guid NOT IN ('root________','menu________','toolbar_____','unfiled_____','mobile______','tags________')");
      return rows.map(r => ({ title: r.getResultByName("title"), url: r.getResultByName("url") }));
    });
  `);
  d.bookmarks = r;
  const mozilla = (r as Array<{ title: string; url: string }>).filter((b) =>
    /mozilla|firefox|floorp/i.test(`${b.title} ${b.url ?? ""}`)
  );
  if (mozilla.length) {
    f.push(finding(
      "bookmarks",
      "Mozilla or Floorp default bookmarks in a new profile",
      JSON.stringify(mozilla),
      "visible bug",
    ));
  }
  await quit(s);
}

/**
 * Visible features still work with Floorp's startup modules and actors
 * trimmed (docs/light.md, "Floorp modules at start and in every page"), and
 * the trimmed actors stay off web pages and Hune's new tab.
 */
async function checkFeatures(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const page = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    () =>
      new Response(
        '<!doctype html><title>qa</title><input><iframe src="about:blank"></iframe>',
        { headers: { "content-type": "text/html" } },
      ),
  );
  const url = `http://127.0.0.1:${page.addr.port}/`;
  const s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  const { m } = s;
  const since = await chromeNow(m);
  const run = async (script: string, args: unknown[] = []) => {
    await m.setContext("chrome");
    try {
      return await m.executeScript(script, args);
    } catch (e) {
      return { error: String(e) };
    }
  };
  const fail = (what: string, got: unknown, severity: Severity) =>
    f.push(finding("features", what, JSON.stringify(got), severity));
  try {
    await sleep(3000);
    await run("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", [
      url,
    ]);
    await poll(
      () => run("return gBrowser.selectedBrowser.currentURI.spec;"),
      (v) => v === url,
    );
    await sleep(1000);

    const actors = await run(
      `const wg = gBrowser.selectedBrowser.browsingContext.currentWindowGlobal;
       return arguments[0].filter((n) => {
         try { wg.getActor(n); return true; } catch { return false; }
       });`,
      [["NRWebScraper", "NRProgressiveWebApp", "NRWebPanelClipboard"]],
    );
    d.webPageActors = actors;
    if (!Array.isArray(actors) || actors.length) {
      fail("trimmed Floorp actors still on a web page", actors, "cosmetic");
    }

    const spaces = await run(
      `return { id: window.workspacesFuncs?.getSelectedWorkspaceID?.() ?? null,
        switcher: !!document.getElementById("hune-spaces") };`,
    );
    d.spaces = spaces;
    if (!spaces?.id || !spaces?.switcher) {
      fail(
        "spaces not ready (no selected space or no switcher)",
        spaces,
        "blocks daily use",
      );
    }

    const palette = await run(
      `const shown = () => !!document.getElementById("command-palette-overlay");
       const before = shown();
       document.getElementById("key_search").doCommand();
       return new Promise((r) => setTimeout(() => r(!before && shown()), 1000));`,
    );
    d.palette = palette;
    if (palette !== true) {
      fail(
        "Ctrl+K (key_search) did not open the command palette",
        palette,
        "visible bug",
      );
    }
    await run(
      `window.dispatchEvent(new Event("floorp-command-palette-toggle"));`,
    );

    const glance = await run(
      `window.dispatchEvent(new CustomEvent("HuneGlance", { detail: {
         url: arguments[0], from: gBrowser.selectedBrowser,
         principal: gBrowser.selectedBrowser.contentPrincipal } }));
       return new Promise((r) => setTimeout(() => {
         const layer = document.getElementById("hune-glance-layer");
         r({ layer: !!layer, browser: !!layer?.querySelector("browser") });
       }, 1500));`,
      [url],
    );
    d.glance = glance;
    if (!glance?.layer || !glance?.browser) {
      fail("Glance did not open", glance, "visible bug");
    }
    await run(
      `document.getElementById("hune-glance-layer")?.dispatchEvent(new MouseEvent("mousedown"));`,
    );

    const split = await run(
      `const a = gBrowser.selectedTab;
       const b = gBrowser.addTrustedTab(arguments[0]);
       gBrowser.addTabSplitView([a, b]);
       return new Promise((r) => setTimeout(() => {
         const n = gBrowser.activeSplitView?.tabs?.length ?? 0;
         gBrowser.activeSplitView?.unsplitTabs();
         r(n);
       }, 1500));`,
      [url],
    );
    d.split = split;
    if (split !== 2) {
      fail("split view did not hold two tabs", split, "visible bug");
    }

    const mods = await run(
      `return (async () => {
       const dir = PathUtils.join(PathUtils.profileDir, "chrome", "CSS");
       const file = PathUtils.join(dir, "qa-mod.css");
       await IOUtils.makeDirectory(dir, { createAncestors: true });
       await IOUtils.writeUTF8(file, "#qa-none { color: red }");
       const uri = Services.io.newURI(PathUtils.toFileURI(file));
       const sss = Cc["@mozilla.org/content/style-sheet-service;1"]
         .getService(Ci.nsIStyleSheetService);
       const on = () => [sss.AGENT_SHEET, sss.USER_SHEET, sss.AUTHOR_SHEET]
         .some((t) => sss.sheetRegistered(uri, t));
       const set = (enabled) => window.dispatchEvent(new CustomEvent("hune-mods",
         { detail: JSON.stringify({ action: "set", name: "qa-mod.css", enabled }) }));
       const wait = () => new Promise((r) => setTimeout(r, 1500));
       set(true); await wait(); const enabled = on();
       set(false); await wait(); const disabled = !on();
       return { enabled, disabled };
       })();`,
    );
    d.mods = mods;
    if (!mods?.enabled || !mods?.disabled) {
      fail("a mod could not be switched on and off", mods, "visible bug");
    }

    await run(`gBrowser.selectedTab = gBrowser.addTrustedTab("about:newtab");`);
    await sleep(2000);
    const newTab = await run(
      `const wgc = gBrowser.selectedBrowser.contentWindow?.windowGlobalChild;
       return arguments[0].filter((n) => {
         try { return !!wgc?.getExistingActor(n); } catch { return false; }
       });`,
      [[
        "NRStartPage",
        "NRWelcomePage",
        "NRSearchEngine",
        "NRAppConstants",
        "NRWorkspaces",
        "NRWebScraper",
      ]],
    );
    d.newTabFloorpActors = newTab;
    if (!Array.isArray(newTab) || newTab.length) {
      fail("Floorp actors created on Hune's new tab", newTab, "cosmetic");
    }

    await run(
      `gBrowser.selectedTab = gBrowser.addTrustedTab("about:settings");`,
    );
    const importer = await poll(
      () =>
        run(
          `return typeof gBrowser.selectedBrowser.contentWindow?.wrappedJSObject?.HuneImport?.mount;`,
        ),
      (v) => v === "function",
    );
    d.importer = importer;
    if (importer !== "function") {
      fail(
        "the importer is not loaded in about:settings",
        importer,
        "blocks daily use",
      );
    }

    // Floorp's hub is gone (issue #51): about:hub opens Hune's settings.
    await run(`gBrowser.selectedTab = gBrowser.addTrustedTab("about:hub");`);
    const hubSections = await poll(
      () =>
        run(
          `return gBrowser.selectedBrowser.contentWindow?.document
             ?.querySelectorAll("#sections section").length ?? 0;`,
        ),
      (v) => typeof v === "number" && v > 0,
    );
    d.hubSections = hubSections;
    if (!hubSections) {
      fail(
        "about:hub does not open Hune's settings",
        hubSections,
        "visible bug",
      );
    }

    // Backup of tabs and spaces, from the settings page: the NRWorkspaces
    // bridge, a copy made, listed, then deleted; Floorp's hub API is gone.
    await run(
      `gBrowser.selectedTab = gBrowser.addTrustedTab("about:settings");`,
    );
    const backup = await poll(
      () =>
        run(`return (async () => {
           const w = gBrowser.selectedBrowser.contentWindow?.wrappedJSObject;
           if (!w) return null;
           const bridge = ["NRWorkspacesBackupNow", "NRWorkspacesListBackups",
             "NRWorkspacesRestoreBackup", "NRWorkspacesDeleteBackup"];
           const missing = bridge.filter((n) => typeof w[n] !== "function");
           if (missing.length) return { missing };
           const made = await w.NRWorkspacesBackupNow();
           const list = await w.NRWorkspacesListBackups();
           const listed = !!made.success && !!list.success &&
             list.data.some((b) => b.fileName === made.data.fileName);
           const deleted = made.success
             ? !!(await w.NRWorkspacesDeleteBackup(made.data.fileName)).success
             : false;
           const hubApi = ["NRSettingsSend", "NRGetConstants", "NRI18n"]
             .filter((n) => w[n]);
           return { missing, listed, deleted, hubApi };
           })();`),
      (v) => v !== null,
    );
    d.backup = backup;
    if (
      !backup || backup.missing?.length || !backup.listed || !backup.deleted
    ) {
      fail(
        "the backup of tabs and spaces does not work from the settings",
        backup,
        "visible bug",
      );
    }
    if (backup?.hubApi?.length) {
      fail(
        "Floorp's hub API is still exposed to the settings",
        backup.hubApi,
        "cosmetic",
      );
    }

    const errors = huneErrors(await consoleErrors(m, since));
    d.huneErrors = errors;
    for (const e of errors) {
      fail(
        "console error from Hune while using the features",
        e,
        "visible bug",
      );
    }
  } finally {
    await quit(s);
    await page.shutdown();
  }
}

/**
 * Sleeping tabs on Hune's pages show their page's title in the menus'
 * language (#27): restored with a title saved in another language, and
 * after a language change (when French is built in).
 */
async function checkSleepingTitles(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  const { m } = s;
  const label = (): Promise<string> =>
    m.executeScript(
      `return gBrowser.tabs.find(t => t.id === "hune-qa-sleeper")?.label ?? "";`,
    );
  await m.executeScript(`
    const tab = gBrowser.addTrustedTab("about:blank", { createLazyBrowser: false });
    tab.id = "hune-qa-sleeper";
    SessionStore.setTabState(tab, JSON.stringify({
      entries: [{ url: "about:history", title: "Historique",
        triggeringPrincipal_base64: E10SUtils.SERIALIZED_SYSTEMPRINCIPAL }],
      index: 1,
    }));
  `);
  const restored = await poll(label, (l) => l === "History", 10);
  d.restored = restored;
  if (restored !== "History") {
    f.push(finding(
      "sleeping-titles",
      "a sleeping tab on about:history keeps the title saved in another language",
      `label: ${JSON.stringify(restored)}, expected "History"`,
      "cosmetic",
      "browser-features/chrome/common/hune-theme/sleeping-titles.ts",
    ));
  }
  const pending = await m.executeScript(
    `return gBrowser.tabs.find(t => t.id === "hune-qa-sleeper")?.hasAttribute("pending") ?? false;`,
  );
  d.pending = pending;
  const fr = await m.executeScript(
    `return Services.locale.availableLocales.includes("fr");`,
  );
  if (fr) {
    await m.executeScript(`Services.locale.requestedLocales = ["fr"];`);
    const french = await poll(label, (l) => l === "Historique", 10);
    d.afterLanguageChange = french;
    await m.executeScript(`Services.locale.requestedLocales = [];`);
    if (french !== "Historique") {
      f.push(finding(
        "sleeping-titles",
        "a sleeping tab on about:history keeps its English title after a switch to French",
        `label: ${JSON.stringify(french)}, expected "Historique"`,
        "cosmetic",
        "browser-features/chrome/common/hune-theme/sleeping-titles.ts",
      ));
    }
  } else {
    d.afterLanguageChange = "not checked: French is not built in";
  }
  await quit(s);
}

/**
 * hune:// addresses and the Firefox pages that lead to Hune's (redesign T0,
 * browser-features/chrome/common/hune-pages/url.ts): each hune:// address
 * typed in the address bar (Enter through the keyboard path) and each
 * about: address loaded opens its page, and the bar shows hune://<name>.
 */
async function checkRoutes(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  const { m } = s;
  // [what is typed or loaded, the about: page it must open, what the bar
  // must show]. about:preferences waits for T4: it stays Firefox's page.
  const cases: [string, string, string][] = [
    ["hune://settings", "about:settings", "hune://settings"],
    [
      "hune://settings/privacy",
      "about:settings#privacy",
      "hune://settings/privacy",
    ],
    ["hune://history", "about:history", "hune://history"],
    ["hune://bookmarks", "about:bookmarks", "hune://bookmarks"],
    ["hune://downloads", "about:downloads", "hune://downloads"],
    ["hune://passwords", "about:logins", "hune://passwords"],
    ["hune://extensions", "about:hune-extensions", "hune://extensions"],
    ["hune://memory", "about:usage", "hune://memory"],
    ["hune://config", "about:config", "hune://config"],
    ["hune://hub", "about:settings", "hune://settings"],
    ["about:hub", "about:hub", "hune://settings"],
    ["about:usage", "about:usage", "hune://memory"],
    ["about:logins", "about:logins", "hune://passwords"],
    ["about:addons", "about:addons", "hune://extensions"],
    ["about:downloads", "about:downloads", "hune://downloads"],
    ["about:preferences", "about:preferences", "about:preferences"],
    [
      "about:preferences#privacy",
      "about:preferences#privacy",
      "about:preferences#privacy",
    ],
  ];
  type Seen = { page: string; bar: string; loading: boolean };
  const look = () =>
    m.executeScript(`return {
      page: gBrowser.currentURI.spec,
      bar: gURLBar.value,
      loading: gBrowser.selectedBrowser.webProgress?.isLoadingDocument ?? false,
    };`) as Promise<Seen>;
  // Enter in the address bar, once the new tab's blank page has loaded and
  // the bar really has the focus (a tab just selected takes it back).
  const TYPE = `
    if (gBrowser.selectedBrowser.webProgress?.isLoadingDocument) return false;
    window.focus();
    gURLBar.focus();
    if (!gURLBar.focused) return false;
    gURLBar.value = arguments[0];
    const tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
    if (!tip.beginInputTransactionForTests(window)) return false;
    const enter = new KeyboardEvent("", { key: "Enter", code: "Enter", keyCode: KeyboardEvent.DOM_VK_RETURN });
    tip.keydown(enter); tip.keyup(enter);
    return true;
  `;
  const results: Record<string, unknown>[] = [];
  for (const [go, page, bar] of cases) {
    await m.executeScript(`
      const tab = gBrowser.addTrustedTab("about:blank");
      gBrowser.selectedTab = tab;
    `);
    let seen: Seen | undefined;
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (go.startsWith("hune:")) {
        const typed = await poll(
          () => m.executeScript(TYPE, [go]) as Promise<boolean>,
          Boolean,
          10,
        );
        if (!typed) continue;
      } else {
        await m.executeScript(
          `gBrowser.selectedBrowser.fixupAndLoadURIString(arguments[0], {
            triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
          });`,
          [go],
        );
      }
      seen = await poll(
        look,
        (v) => !!v && v.page === page && v.bar === bar && !v.loading,
        10,
      );
      if (seen?.page === page) break;
    }
    const ok = seen?.page === page && seen?.bar === bar;
    results.push({ go, page: seen?.page, bar: seen?.bar, ok });
    if (!ok) {
      f.push(finding(
        "routes",
        `${go} does not open ${page} shown as ${bar}`,
        `page ${JSON.stringify(seen?.page)}, bar ${JSON.stringify(seen?.bar)}`,
        "visible bug",
        "browser-features/chrome/common/hune-pages/",
      ));
    }
    d.routes = results;
    await m.executeScript(
      `try { gBrowser.removeTab(gBrowser.selectedTab); } catch {}`,
    ).catch(() => {});
    await sleep(300);
  }
  await quit(s);
}

async function checkOffline(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<string | void> {
  const logDir = Deno.makeTempDirSync({ prefix: "hune-qa-offline-" });
  const logFile = path.join(logDir, "moz.log");
  // Every request goes to a closed local port: the network is unreachable.
  const s = await start(bin, {
    prefs: {
      "intl.locale.requested": "fr",
      "network.proxy.type": 1,
      "network.proxy.http": "127.0.0.1",
      "network.proxy.http_port": 9,
      "network.proxy.ssl": "127.0.0.1",
      "network.proxy.ssl_port": 9,
      "network.proxy.share_proxy_settings": true,
      "network.proxy.allow_hijacking_localhost": false,
    },
    env: {
      MOZ_LOG: "timestamp,nsHttp:3",
      MOZ_LOG_FILE: logFile,
    },
  });
  const { m } = s;
  await m.setContext("chrome");
  const available: string[] = await m.executeScript(
    "return Services.locale.availableLocales;",
  );
  if (!available.some((l) => l.startsWith("fr"))) {
    await quit(s);
    d.availableLocales = available;
    return "this build has no French (built with --skip-langpacks?)";
  }
  await sleep(20_000);
  const state = await m.executeScript(`
    return { app: Services.locale.appLocaleAsBCP47,
      fileMenu: document.getElementById("file-menu")?.getAttribute("label") ?? "",
      langpacks: [] };
  `);
  const addons = await m.executeScript(`
    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    return AddonManager.getAddonsByTypes(["locale"]).then(a => a.map(x => x.id));
  `);
  await quit(s);
  let requests: string[] = [];
  for (const e of Deno.readDirSync(logDir)) {
    if (!e.name.startsWith("moz.log")) continue;
    const text = Deno.readTextFileSync(path.join(logDir, e.name));
    requests = requests.concat(
      [...text.matchAll(/https?:\/\/[^\s"']*language-tools[^\s"']*/g)].map((
        x,
      ) => x[0]),
    );
  }
  d.offline = {
    ...state,
    installedLocaleAddons: addons,
    languageToolsRequests: [...new Set(requests)],
  };
  if (!String(state.app).startsWith("fr")) {
    f.push(finding(
      "offline",
      "first start offline in French: interface not French",
      `appLocaleAsBCP47 = ${state.app}`,
      "blocks daily use",
    ));
  }
  if (requests.length) {
    f.push(finding(
      "offline",
      "language pack download attempted at first start",
      [...new Set(requests)].join(" "),
      "visible bug",
    ));
  }
  try {
    Deno.removeSync(logDir, { recursive: true });
  } catch { /* the log may still be open */ }
}

async function checkReminder(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<string | void> {
  const profile = Deno.makeTempDirSync({ prefix: "hune-qa-reminder-" });
  const seen: Array<Record<string, unknown>> = [];
  for (let launch = 1; launch <= 4; launch++) {
    const s = await start(bin, {
      profile,
      prefs: { "browser.aboutwelcome.enabled": false },
    });
    const { m } = s;
    // The reminder runs at "browser-idle-startup".
    const state = await poll(
      () =>
        m.executeScript(`
          return { launches: Services.prefs.getIntPref("hune.defaultReminder.launches", 0),
            card: !!document.getElementById("hune-default-reminder"),
            registration: ChromeUtils.importESModule("resource://hune-modules/HuneDefaultBrowser.sys.mjs").HuneDefaultBrowser.registration() };
        `),
      (v: { launches: number; card: boolean; registration: string }) =>
        v?.launches >= launch,
      40,
    );
    await sleep(1000);
    state.card = await m.executeScript(
      "return !!document.getElementById('hune-default-reminder');",
    );
    seen.push({ launch, ...state });
    if (launch === 3 && state.card) {
      await Deno.writeFile(
        path.join(OUT, "shots", "reminder.png"),
        await m.takeScreenshot({ full: false }),
      ).catch(() => {});
    }
    await quit(s);
    if (launch === 1 && !state.registration) {
      d.launches = seen;
      return "this copy is not registered (portable): the reminder never shows; run on the installed copy";
    }
  }
  d.launches = seen;
  const shown = seen.filter((x) => x.card).map((x) => x.launch);
  if (shown.length !== 1 || shown[0] !== 3) {
    f.push(finding(
      "reminder",
      "default browser reminder not shown on the 3rd launch only",
      `shown on launch(es) ${JSON.stringify(shown)}`,
      "visible bug",
      "hune/chrome/modules/HuneDefaultReminder.sys.mjs",
    ));
  }
}

/**
 * A profile made before the rename (docs/rename.md): its user.js sets
 * `floorp.*`, `noraneko.*` and `nora.*` prefs and its folder holds files
 * named after Floorp. After a start the features' own names must hold the
 * same values and nothing old may be left.
 */
async function checkMigration(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const profile = Deno.makeTempDirSync({ prefix: "hune-qa-migration-" });
  Deno.writeTextFileSync(
    path.join(profile, "floorp-workspaces-sync-v2.json"),
    '{"qa":"kept"}',
  );
  Deno.mkdirSync(path.join(profile, "floorp-os"));
  Deno.writeTextFileSync(path.join(profile, "floorp-os", "state.json"), "{}");
  const s = await start(bin, {
    profile,
    prefs: {
      "browser.aboutwelcome.enabled": false,
      "floorp.commandPalette.width": 777,
      "floorp.tabs.hoverReload.enabled": true,
      "floorp.tabs.autoUnload": '{"enabled":false,"qa":1}',
      "services.sync.prefs.sync.floorp.browser.note.memos": false,
      "noraneko.downloadbar.enable": true,
      "nora.tests.run_id": "qa-run",
    },
  });
  const { m } = s;
  const seen = await m.executeScript(`
    const p = Services.prefs;
    const old = ["floorp.", "noraneko.", "nora.tests.",
      "services.sync.prefs.sync.floorp.", "extensions.floorp."]
      .flatMap((x) => p.getChildList(x));
    return {
      width: p.getIntPref("hune.commandPalette.width", -1),
      hover: p.getBoolPref("hune.tabs.hoverReload.enabled", false),
      unload: p.getStringPref("hune.tabs.autoUnload", ""),
      memos: p.getBoolPref("services.sync.prefs.sync.hune.browser.note.memos", true),
      download: p.getBoolPref("hune.downloadbar.enable", false),
      runId: p.getStringPref("hune.tests.run_id", ""),
      old,
    };
  `);
  d.migrated = seen;
  const wrong: string[] = [];
  if (seen.width !== 777) wrong.push("hune.commandPalette.width");
  if (seen.hover !== true) wrong.push("hune.tabs.hoverReload.enabled");
  if (seen.unload !== '{"enabled":false,"qa":1}') {
    wrong.push("hune.tabs.autoUnload");
  }
  if (seen.memos !== false) {
    wrong.push("services.sync.prefs.sync.hune.browser.note.memos");
  }
  if (seen.download !== true) wrong.push("hune.downloadbar.enable");
  if (seen.runId !== "qa-run") wrong.push("hune.tests.run_id");
  if (seen.old.length > 0) wrong.push(`old prefs left: ${seen.old.join(", ")}`);
  const exists = (n: string) => existsSync(path.join(profile, n));
  const files = {
    oldFile: exists("floorp-workspaces-sync-v2.json"),
    newFile: exists("hune-workspaces-sync-v2.json"),
    oldDir: exists("floorp-os"),
    newDir: exists(path.join("hune-os", "state.json")),
  };
  d.files = files;
  if (files.oldFile || !files.newFile || files.oldDir || !files.newDir) {
    wrong.push(`profile files: ${JSON.stringify(files)}`);
  }
  if (wrong.length > 0) {
    f.push(finding(
      "migration",
      "a profile with Floorp's pref and file names is not carried over",
      wrong.join("\n"),
      "blocks daily use",
      "hune/chrome/modules/HunePrefMigration.sys.mjs",
    ));
  }
  await quit(s);
}

async function checkNetwork(
  bin: string,
  seconds: number,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const logDir = Deno.makeTempDirSync({ prefix: "hune-qa-net-" });
  const profile = Deno.makeTempDirSync({ prefix: "hune-qa-net-profile-" });
  const env: Record<string, string> = {
    // nsHostResolver 4: the "Resolving host [..]" lines, every host looked up.
    MOZ_LOG: "timestamp,nsHttp:3,nsHostResolver:4",
    MOZ_LOG_FILE: path.join(logDir, "moz.log"),
    MOZ_CRASHREPORTER_DISABLE: "1",
    MOZ_HEADLESS: "1",
  };
  if (!IS_WINDOWS) env.HOME = Deno.makeTempDirSync();
  // No Marionette here: it changes prefs that turn network features off.
  const child = new Deno.Command(exeOf(bin), {
    args: ["--headless", "--no-remote", "-profile", profile],
    env,
    stdout: "null",
    stderr: "null",
  }).spawn();
  await sleep(seconds * 1000);
  try {
    child.kill();
  } catch { /* gone */ }
  await child.status;
  const hosts = new Map<string, number>();
  for (const e of Deno.readDirSync(logDir)) {
    if (!e.name.startsWith("moz.log")) continue;
    const text = Deno.readTextFileSync(path.join(logDir, e.name));
    for (const line of text.split("\n")) {
      // Request lines only: response headers (CSP, Report-To) name hosts
      // that are never contacted.
      for (
        const x of line.matchAll(/\buri=(?:https?|wss?):\/\/([a-z0-9.-]+)/gi)
      ) {
        const h = x[1].toLowerCase();
        if (h === "localhost" || h.startsWith("127.")) continue;
        hosts.set(h, (hosts.get(h) ?? 0) + 1);
      }
      const r = line.match(/Resolving host \[([a-z0-9.-]+)\]/i);
      const rh = r?.[1].toLowerCase();
      if (rh && rh !== "localhost" && !rh.startsWith("127.")) {
        hosts.set(rh, (hosts.get(rh) ?? 0) + 1);
      }
    }
  }
  const list = [...hosts].sort((a, b) => b[1] - a[1]).map(([host, count]) => ({
    host,
    count,
    why: explainHost(host),
  }));
  d.seconds = seconds;
  d.hosts = list;
  for (const h of list.filter((x) => !x.why)) {
    f.push(finding(
      "network",
      `host contacted at idle and not in docs/connections.md: ${h.host}`,
      `${h.count} log line(s)`,
      "visible bug",
      "docs/connections.md",
    ));
  }
  for (const dir of [logDir, profile]) {
    try {
      Deno.removeSync(dir, { recursive: true });
    } catch { /* best effort */ }
  }
}

async function checkPrefs(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, {
    prefs: {
      "browser.aboutwelcome.enabled": false,
      // Marionette otherwise writes its own values over tracking
      // protection and a few others (RecommendedPreferences.sys.mjs).
      "remote.prefs.recommended": false,
    },
  });
  const port = nextPort - 1;
  const portFile = path.join(ROOT, "_dist", "marionette-port.txt");
  Deno.mkdirSync(path.dirname(portFile), { recursive: true });
  Deno.writeTextFileSync(portFile, String(port));
  const { m } = s;
  // Hune applies the strict category a few seconds after startup
  // (hune.privacy.strictApplied); before that Firefox reports "standard".
  const tp = await poll(
    () =>
      m.executeScript(`
        return { category: Services.prefs.getStringPref("browser.contentblocking.category", ""),
          cookieBehavior: Services.prefs.getIntPref("network.cookie.cookieBehavior", -1) };
      `),
    (v: { category: string }) => v?.category === "strict",
    20,
  );
  d.trackingProtection = tp;
  if (tp.category !== "strict") {
    f.push(finding(
      "prefs",
      "tracking protection is not strict on a new profile",
      JSON.stringify(tp),
      "blocks daily use",
      "hune/prefs/hune.js",
    ));
  }
  // No pref carries Floorp's name (hune/rename.ts, docs/rename.md): about:config
  // lists the defaults and every pref a feature has written by now.
  const floorpPrefs: string[] = await m.executeScript(`
    return ["floorp.", "extensions.floorp.", "services.sync.prefs.sync.floorp.",
      "noraneko.", "nora.tests.", "nora.loader.", "nora.dev.port_offset",
      "nora.dev.allow_http_loader"]
      .flatMap((p) => Services.prefs.getChildList(p));
  `);
  d.floorpPrefs = floorpPrefs;
  d.hunePrefCount = await m.executeScript(
    `return Services.prefs.getChildList("hune.").length;`,
  );
  if (floorpPrefs.length > 0) {
    f.push(finding(
      "prefs",
      "a pref still has Floorp's name",
      floorpPrefs.join("\n"),
      "visible bug",
      "hune/rename.json",
    ));
  }
  // Marionette holds one session: prefcheck's own client needs it free.
  try {
    await m.close();
  } catch { /* closed */ }
  const out = await new Deno.Command(Deno.execPath(), {
    args: ["run", "-A", path.join(ROOT, "hune", "prefcheck.ts")],
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = new TextDecoder().decode(out.stdout) +
    new TextDecoder().decode(out.stderr);
  d.prefcheck = text.split("\n").filter((l) => l.trim()).slice(-40);
  if (!out.success) {
    f.push(finding(
      "prefs",
      "hune/prefcheck.ts: a Hune default is not applied",
      text.split("\n").filter((l) => /differs|syntax|could not/.test(l))
        .join("\n") || text.slice(-2000),
      "visible bug",
      "hune/prefs/hune.js",
    ));
  }
  try {
    s.child.kill();
  } catch { /* gone */ }
  await s.child.status;
}

// ---------------------------------------------------------------------------
// Optional packs, step 0 (docs/light.md "Optional packs"): does the runtime
// start and work without the WebGPU compiler, the local AI libraries and
// the developer tools, what happens when a page or the user needs them,
// and do they work again once the files are back (without and with a
// restart)? Runs on a copy of the build, never on the build itself.
//
// Marionette itself needs the developer tools (first run, 2026-12-04:
// "NewSession timed out" without browser/chrome/devtools), so the DLLs are
// probed through Marionette with DevTools in place, and DevTools through a
// probe script the copy runs at startup (Firefox's autoconfig file).

/** Files and folders a pack would hold, relative to the install folder. */
export const PACK_PIECES: Record<string, string[]> = {
  webgpu: ["dxcompiler.dll"],
  ai: ["onnxruntime.dll", "mozinference.dll"],
  devtools: ["browser/chrome/devtools"],
};

/** Marionette awaits a returned promise; the body itself is not async. */
const asyncBody = (body: string) => `return (async () => {${body}})();`;

const PROBE_WEBGPU = asyncBody(`
  const out = { href: location.href, gpu: !!navigator.gpu,
    secure: isSecureContext };
  if (!navigator.gpu) return JSON.stringify(out);
  try {
    const timed = (p, what) => Promise.race([p, new Promise((_, no) =>
      setTimeout(() => no(new Error(what + ": no answer in 20 s")), 20000))]);
    let adapter = await timed(navigator.gpu.requestAdapter(), "adapter");
    out.adapter = !!adapter;
    if (!adapter) {
      // A runner without a GPU may only have Windows' software adapter.
      adapter = await timed(navigator.gpu.requestAdapter(
        { forceFallbackAdapter: true }), "fallback adapter");
      out.fallbackAdapter = !!adapter;
    }
    if (!adapter) return JSON.stringify(out);
    out.info = adapter.info ? { vendor: adapter.info.vendor,
      architecture: adapter.info.architecture,
      description: adapter.info.description } : null;
    const device = await timed(adapter.requestDevice(), "device");
    device.pushErrorScope("validation");
    device.pushErrorScope("internal");
    const module = device.createShaderModule({ code:
      "@group(0) @binding(0) var<storage, read_write> v: array<f32>;" +
      "@compute @workgroup_size(1) fn main() { v[0] = v[0] * 2.0; }" });
    const info = await timed(module.getCompilationInfo(), "compilation");
    out.compilationMessages = info.messages.map(m => m.type + ": " + m.message);
    try {
      await timed(device.createComputePipelineAsync({ layout: "auto",
        compute: { module, entryPoint: "main" } }), "pipeline");
      out.pipeline = "ok";
    } catch (e) { out.pipeline = String(e); }
    out.errors = [];
    for (const kind of ["internal", "validation"]) {
      const e = await device.popErrorScope();
      if (e) out.errors.push(kind + ": " + e.message);
    }
    out.lost = await Promise.race([
      device.lost.then(i => i.reason + " " + i.message),
      new Promise(r => setTimeout(() => r(null), 500)),
    ]);
    device.destroy();
  } catch (e) {
    out.error = String(e);
  }
  return JSON.stringify(out);
`);

const PROBE_AI = asyncBody(`
  const out = {};
  Services.prefs.setBoolPref("browser.ml.enable", true);
  try {
    const { createEngine } = ChromeUtils.importESModule(
      "chrome://global/content/ml/EngineProcess.sys.mjs");
    const engine = await Promise.race([
      createEngine({
        engineId: "hune-packs-probe-" + arguments[0],
        taskName: "feature-extraction",
        modelId: "Xenova/all-MiniLM-L6-v2",
        modelHub: "huggingface",
        modelRevision: "main",
        dtype: "q8",
        backend: arguments[1],
      }),
      new Promise((_, no) => setTimeout(
        () => no(new Error("engine: no answer in 150 s")), 150000)),
    ]);
    const res = await engine.run({ args: ["Hune"],
      options: { pooling: "mean", normalize: true } });
    out.ran = true;
    out.result = Array.isArray(res) ? "array " + res.length : typeof res;
    await engine.terminate?.();
  } catch (e) {
    out.error = String(e?.message ?? e).slice(0, 400);
  }
  return out;
`);

/**
 * Startup probe for DevTools (autoconfig, runs with the system principal
 * before any window): after the first window, opens the toolbox, puts the
 * files back when told to and opens it again, writes what it saw to
 * HUNE_PROBE_OUT and quits. The first line of an autoconfig file is skipped.
 */
const DEVTOOLS_PROBE_CFG = `// Hune QA probe (qa.ts, packs)
(() => {
  const Cc = Components.classes;
  const Ci = Components.interfaces;
  const env = Cc["@mozilla.org/process/environment;1"]
    .getService(Ci.nsIEnvironment);
  const out = env.get("HUNE_PROBE_OUT");
  if (!out) return;
  const file = (p) => {
    const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    f.initWithPath(p);
    return f;
  };
  const result = { loaded: true, started: false, errors: [] };
  const write = () => {
    const s = Cc["@mozilla.org/network/file-output-stream;1"]
      .createInstance(Ci.nsIFileOutputStream);
    s.init(file(out), 0x02 | 0x08 | 0x20, 0o644, 0);
    const c = Cc["@mozilla.org/intl/converter-output-stream;1"]
      .createInstance(Ci.nsIConverterOutputStream);
    c.init(s, "UTF-8");
    c.writeString(JSON.stringify(result));
    c.close();
  };
  write();
  try {
    const S = globalThis.Services ?? ChromeUtils.importESModule(
      "resource://gre/modules/Services.sys.mjs").Services;
    const quit = () => S.startup.quit(Ci.nsIAppStartup.eForceQuit);
    S.console.registerListener({ observe(m) {
      if (!(m instanceof Ci.nsIScriptError) ||
        (m.flags & Ci.nsIScriptError.warningFlag)) return;
      if (result.errors.length < 15) {
        result.errors.push((m.sourceName || "") + ": " + m.errorMessage);
      }
    } });
    const toolbox = async (win) => {
      const r = {};
      try {
        const { require } = ChromeUtils.importESModule(
          "resource://devtools/shared/loader/Loader.sys.mjs");
        const { gDevTools } = require("devtools/client/framework/devtools");
        const tb = await Promise.race([
          gDevTools.showToolboxForTab(win.gBrowser.selectedTab,
            { toolId: "webconsole" }),
          new Promise((_, no) => win.setTimeout(
            () => no(new Error("toolbox: no answer in 60 s")), 60000)),
        ]);
        r.toolbox = !!tb;
        r.panel = tb?.currentToolId ?? null;
        await tb?.destroy();
      } catch (e) {
        r.error = String(e?.message ?? e).slice(0, 400);
      }
      // What F12 runs: DevToolsStartup's key, then the toolbox.
      r.keyF12 = !!win.document.getElementById("key_toggleToolbox");
      return r;
    };
    // A JSON file: Firefox's JSON viewer lives in the DevTools folder.
    const jsonView = async (win) => {
      const url = env.get("HUNE_PROBE_JSON");
      if (!url) return null;
      const tab = win.gBrowser.addTrustedTab(url);
      await new Promise((r) => win.setTimeout(r, 4000));
      const b = tab.linkedBrowser;
      const r = { title: b.contentTitle, uri: b.documentURI?.spec,
        contentType: b.documentContentType };
      win.gBrowser.removeTab(tab);
      return r;
    };
    const done = async (win) => {
      result.started = true;
      result.first = await toolbox(win);
      result.firstJson = await jsonView(win);
      write();
      const stash = env.get("HUNE_PROBE_STASH");
      const dest = env.get("HUNE_PROBE_DEST");
      if (stash && dest) {
        const d = file(dest);
        file(stash).copyTo(d.parent, d.leafName);
        result.afterRestore = await toolbox(win);
        result.afterRestoreJson = await jsonView(win);
      }
    };
    S.obs.addObserver(function obs(win) {
      S.obs.removeObserver(obs, "browser-delayed-startup-finished");
      win.setTimeout(() => done(win).catch((e) => {
        result.probeError = String(e);
      }).finally(() => {
        write();
        quit();
      }), 3000);
    }, "browser-delayed-startup-finished");
  } catch (e) {
    result.setupError = String(e);
    write();
  }
})();
`;

/** Pack DLLs loaded by any running hune.exe (Windows only). */
async function loadedPackModules(): Promise<string[]> {
  if (!IS_WINDOWS) return [];
  const out = await new Deno.Command("pwsh", {
    args: [
      "-NoProfile",
      "-Command",
      "Get-Process -Name hune -ErrorAction SilentlyContinue | ForEach-Object { try { $_.Modules } catch {} } | Where-Object { $_.ModuleName -match '^(dxcompiler|onnxruntime|mozinference)\\.dll$' } | ForEach-Object { $_.ModuleName } | Sort-Object -Unique",
    ],
    stdout: "piped",
    stderr: "null",
  }).output();
  return new TextDecoder().decode(out.stdout).split(/\r?\n/).filter(Boolean);
}

async function longScript(
  m: MarionetteClient,
  script: string,
  args: unknown[],
  seconds: number,
): Promise<unknown> {
  await m.send("WebDriver:SetTimeouts", { script: seconds * 1000 });
  const r = await m.sendWithTimeout(
    "WebDriver:ExecuteScript",
    { script, args },
    (seconds + 15) * 1000,
  );
  return r?.value;
}

async function probeDlls(
  m: MarionetteClient,
  label: string,
  gpuUrl: string,
  ai = true,
): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = {};
  const safe = async (name: string, fn: () => Promise<unknown>) => {
    try {
      r[name] = await fn();
    } catch (e) {
      r[name] = { probeError: String(e).slice(0, 400) };
    }
  };
  r.modulesBefore = await loadedPackModules();
  await m.setContext("chrome");
  await safe("graphics", async () => {
    const v = await longScript(
      m,
      asyncBody(`
        const { Troubleshoot } = ChromeUtils.importESModule(
          "resource://gre/modules/Troubleshoot.sys.mjs");
        const g = (await Troubleshoot.snapshot()).graphics ?? {};
        const pick = {};
        for (const [k, v] of Object.entries(g)) {
          if (/gpu|webgpu|adapter|warp|d3d|compositing|windowLayerManager/i.test(k)) {
            pick[k] = typeof v === "object" ? JSON.stringify(v).slice(0, 600) : v;
          }
        }
        for (const f of g.featureLog?.features ?? []) {
          if (/webgpu|gpu_process|d3d11|warp/i.test(f.name)) {
            pick["feature " + f.name] = f.status + " " + JSON.stringify(f.log ?? []).slice(0, 300);
          }
        }
        return JSON.stringify(pick);
      `),
      [],
      60,
    );
    return typeof v === "string" ? JSON.parse(v) : v;
  });
  await safe("webgpu", async () => {
    await openTab(m, gpuUrl);
    await poll(
      () => m.executeScript("return document.readyState;"),
      (v: string) => v === "complete",
    );
    const v = await longScript(m, PROBE_WEBGPU, [], 120);
    await closeOtherTabs(m);
    return typeof v === "string" ? JSON.parse(v) : { returned: v ?? null };
  });
  await m.setContext("chrome");
  if (ai) {
    await safe(
      "aiNative",
      () => longScript(m, PROBE_AI, [label, "onnx-native"], 170),
    );
  }
  r.modulesAfter = await loadedPackModules();
  return r;
}

// ---------------------------------------------------------------------------
// Optional packs fetched by a light build (package.ts --packs, CA-03 of the
// packs task): a local server stands in for hune.packs.baseUrl. The first
// start downloads every pack file into the install folder; the second
// finds WebGPU (an adapter, the software fallback adapter, or the compiler
// loaded) and asks for no pack.

/** Whether a WebGPU probe result shows WebGPU working. */
export function webgpuWorks(
  probe: Record<string, unknown> | undefined,
): boolean {
  const gpu = probe?.webgpu as Record<string, unknown> | undefined;
  const modules = (probe?.modulesAfter ?? []) as string[];
  return Boolean(
    gpu?.adapter || gpu?.fallbackAdapter ||
      modules.includes("dxcompiler.dll"),
  );
}

async function checkPacksDownload(
  bin: string,
  packsDir: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<string | void> {
  const listFile = path.join(bin, PACK_LIST);
  let list: PackFile[];
  try {
    list = parsePackList(Deno.readTextFileSync(listFile));
  } catch {
    return "not a light build (no hune-packs.txt)";
  }
  const requests: string[] = [];
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    (req) => {
      const name = new URL(req.url).pathname.slice(1);
      requests.push(name);
      if (!/^[0-9a-f]{64}\.[a-z]+$/.test(name)) {
        return new Response("", { status: 404 });
      }
      try {
        return new Response(Deno.readFileSync(path.join(packsDir, name)));
      } catch {
        return new Response("", { status: 404 });
      }
    },
  );
  const headed = Boolean(Deno.env.get("GITHUB_ACTIONS"));
  const prefs = {
    "hune.packs.baseUrl": `http://127.0.0.1:${server.addr.port}/`,
    "browser.aboutwelcome.enabled": false,
    "hune.onboarding.shown": true,
    "hune.onboarding.done": true,
    ...(headed ? {} : { "dom.webgpu.allow-in-parent": true }),
    "gfx.webgpu.ignore-blocklist": true,
  };
  const onDisk = () =>
    list.filter((p) => {
      try {
        return Deno.statSync(path.join(bin, p.path)).size === p.size;
      } catch {
        return false;
      }
    }).map((p) => p.path);
  const packConsole = async (m: MarionetteClient) =>
    await m.executeScript(
      `return Services.console.getMessageArray()
        .map(e => e.message || e.errorMessage || "")
        .filter(t => t.includes("[hune-packs]"));`,
    );
  d.headed = headed;
  d.packs = list;
  d.before = onDisk();
  try {
    // 1. First start: every pack file fetched, checked, renamed.
    let s = await start(bin, { prefs, headed });
    const t0 = Date.now();
    while (onDisk().length < list.length && Date.now() - t0 < 180_000) {
      await sleep(1000);
    }
    const first: Record<string, unknown> = {
      seconds: (Date.now() - t0) / 1000,
      requests: [...requests],
      onDisk: onDisk(),
      console: await packConsole(s.m),
    };
    await quit(s);
    const hashes: Record<string, boolean> = {};
    for (const p of list) {
      try {
        const data = Deno.readFileSync(path.join(bin, p.path));
        const sha = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("");
        hashes[p.path] = sha === p.sha256;
      } catch {
        hashes[p.path] = false;
      }
    }
    first.sha256Match = hashes;
    d.firstStart = first;
    if (!Object.values(hashes).every(Boolean)) {
      f.push(finding(
        "packs-download",
        "the first start did not install every pack file",
        JSON.stringify(first).slice(0, 1500),
        "blocks daily use",
        "hune/chrome/modules/HunePacks.sys.mjs",
      ));
      return;
    }
    // 2. Second start: WebGPU found, no pack asked for.
    requests.length = 0;
    const gpuFile = path.join(
      Deno.makeTempDirSync({ prefix: "hune-qa-gpu-" }),
      "gpu.html",
    );
    Deno.writeTextFileSync(
      gpuFile,
      `<!doctype html><meta charset="utf-8"><title>gpu</title>`,
    );
    s = await start(bin, { prefs, headed });
    // browser-idle-startup has run by then (the first start fetched in
    // a few seconds); the probe below takes longer still.
    await sleep(20_000);
    const probe = await probeDlls(
      s.m,
      "packsSecondStart",
      path.toFileUrl(gpuFile).href,
      false,
    );
    const second = {
      requests: [...requests],
      console: await packConsole(s.m),
      probe,
      webgpu: webgpuWorks(probe),
    };
    await quit(s);
    d.secondStart = second;
    if (second.requests.length) {
      f.push(finding(
        "packs-download",
        "the second start asked for packs again",
        second.requests.join(", "),
        "visible bug",
        "hune/chrome/modules/HunePacks.sys.mjs",
      ));
    }
    if (!second.webgpu) {
      f.push(finding(
        "packs-download",
        "WebGPU not found after the pack was fetched and Hune restarted",
        JSON.stringify(probe).slice(0, 1500),
        "visible bug",
        "docs/light.md",
      ));
    }
  } finally {
    await server.shutdown();
  }
}

async function checkPacks(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const { copy } = await import("@std/fs");
  const work = Deno.makeTempDirSync({ prefix: "hune-qa-packs-" });
  const copyDir = path.join(work, "Hune");
  const stash = path.join(work, "stash");
  await copy(bin, copyDir);
  const gpuFile = path.join(work, "gpu.html");
  Deno.writeTextFileSync(
    gpuFile,
    `<!doctype html><meta charset="utf-8"><title>gpu</title>`,
  );
  const gpuUrl = path.toFileUrl(gpuFile).href;
  const jsonFile = path.join(work, "probe.json");
  Deno.writeTextFileSync(jsonFile, JSON.stringify({ hune: [1, 2, 3] }));
  const jsonUrl = path.toFileUrl(jsonFile).href;
  // On CI the DLL rounds open a real window: headless runs have no GPU
  // process, and WebGPU through the parent process returned nothing with
  // the compiler in place (runs 47331109330, 47335938102).
  const headed = Boolean(Deno.env.get("GITHUB_ACTIONS"));
  d.headed = headed;
  const prefs = {
    "browser.aboutwelcome.enabled": false,
    // No welcome tab opening over the probe's tab.
    "hune.onboarding.shown": true,
    "hune.onboarding.done": true,
    ...(headed ? {} : { "dom.webgpu.allow-in-parent": true }),
    "gfx.webgpu.ignore-blocklist": true,
  };
  const size = (p: string): number => {
    const st = Deno.statSync(p);
    if (!st.isDirectory) return st.size;
    let n = 0;
    for (const e of Deno.readDirSync(p)) n += size(path.join(p, e.name));
    return n;
  };
  const bytes: Record<string, number> = {};
  const takeOut = (pack: string) => {
    for (const piece of PACK_PIECES[pack]) {
      const from = path.join(copyDir, piece);
      bytes[piece] = size(from);
      const to = path.join(stash, pack, piece);
      Deno.mkdirSync(path.dirname(to), { recursive: true });
      Deno.renameSync(from, to);
    }
  };
  const putBack = async (pack: string) => {
    for (const piece of PACK_PIECES[pack]) {
      await copy(path.join(stash, pack, piece), path.join(copyDir, piece), {
        overwrite: true,
      });
    }
  };

  // A. The DLLs, through Marionette: whole build, then without them on a
  //    new profile, the files put back while it runs, then a restart.
  const dllRound = async (
    label: string,
    profile: string | undefined,
    between?: () => Promise<void>,
    folder = copyDir,
  ): Promise<string | undefined> => {
    const t0 = Date.now();
    let s: Session;
    try {
      s = await start(folder, {
        prefs,
        headed,
        ...(profile ? { profile } : {}),
      });
    } catch (e) {
      d[label] = { started: false, error: String(e) };
      return undefined;
    }
    const startSeconds = (Date.now() - t0) / 1000;
    const errors = await consoleErrors(s.m, 0);
    const r: Record<string, unknown> = {
      started: true,
      startSeconds,
      consoleErrorsAtStart: errors.length,
      errorsAtStart: errors.slice(0, 15).map((e) =>
        `${e.source}: ${e.message}`.slice(0, 300)
      ),
      ...(await probeDlls(s.m, label, gpuUrl)),
    };
    if (between) {
      await between();
      r.afterRestore = await probeDlls(s.m, `${label}-restored`, gpuUrl);
    }
    d[label] = r;
    await quit(s);
    return s.profile;
  };
  // Without the DLLs first: run 47339382446 started the whole build first
  // and every later real window of the run lost its GPU process, with or
  // without the DLLs; this order tells the DLLs from the run's history.
  // The installed folder itself closes the round as a control.
  takeOut("webgpu");
  takeOut("ai");
  const dllProfile = await dllRound("withoutDlls", undefined, async () => {
    await putBack("webgpu");
    await putBack("ai");
  });
  if (!dllProfile) {
    f.push(finding(
      "packs",
      "the build does not start without the WebGPU and AI DLLs",
      JSON.stringify(d.withoutDlls).slice(0, 1500),
      "blocks daily use",
      "docs/light.md",
    ));
  } else {
    // A new start of the same files; a new profile, because a second
    // Marionette session on that profile timed out (run 47331109330).
    await dllRound("dllsRestarted", undefined);
  }
  await dllRound("installedFolder", undefined, undefined, bin);

  // B. DevTools, through the startup probe (no Marionette): without them on
  //    a new profile, put back while it runs, then a restart. The autoconfig
  //    prefs go in both default pref folders Gecko reads.
  for (
    const dir of [["defaults", "pref"], ["browser", "defaults", "preferences"]]
  ) {
    Deno.mkdirSync(path.join(copyDir, ...dir), { recursive: true });
    Deno.writeTextFileSync(
      path.join(copyDir, ...dir, "hune-qa-probe.js"),
      [
        'pref("general.config.filename", "hune-qa-probe.cfg");',
        'pref("general.config.obscure_value", 0);',
        'pref("general.config.sandbox_enabled", false);',
        "",
      ].join("\n"),
    );
  }
  Deno.writeTextFileSync(
    path.join(copyDir, "hune-qa-probe.cfg"),
    DEVTOOLS_PROBE_CFG,
  );
  const devRound = async (
    label: string,
    restore: boolean,
    devProfile: string,
  ) => {
    const outFile = path.join(work, `${label}.json`);
    const env: Record<string, string> = {
      MOZ_CRASHREPORTER_DISABLE: "1",
      MOZ_HEADLESS: "1",
      HUNE_PROBE_OUT: outFile,
      HUNE_PROBE_JSON: jsonUrl,
      ...(restore
        ? {
          HUNE_PROBE_STASH: path.join(
            stash,
            "devtools",
            ...PACK_PIECES
              .devtools[0].split("/"),
          ),
          HUNE_PROBE_DEST: path.join(
            copyDir,
            ...PACK_PIECES.devtools[0].split("/"),
          ),
        }
        : {}),
    };
    if (!IS_WINDOWS) env.HOME = Deno.makeTempDirSync();
    Deno.writeTextFileSync(
      path.join(devProfile, "user.js"),
      prefLine("browser.aboutwelcome.enabled", false) + "\n",
    );
    const t0 = Date.now();
    const child = new Deno.Command(exeOf(copyDir), {
      args: ["--headless", "--no-remote", "-profile", devProfile],
      env,
      stdout: "null",
      stderr: "null",
    }).spawn();
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch { /* gone */ }
    }, 120_000);
    const status = await child.status;
    clearTimeout(timer);
    let result: unknown = null;
    try {
      result = JSON.parse(Deno.readTextFileSync(outFile));
    } catch { /* the probe wrote nothing */ }
    d[label] = {
      exitCode: status.code,
      seconds: (Date.now() - t0) / 1000,
      result,
    };
    return result;
  };
  const newProfile = () =>
    Deno.makeTempDirSync({ prefix: "hune-qa-packs-dev-" });
  // The probe itself, with DevTools in place.
  const baseline = await devRound("devtoolsBaseline", false, newProfile());
  if (!(baseline as { started?: boolean } | null)?.started) {
    f.push(finding(
      "packs",
      "the startup probe saw no first window on the whole build",
      JSON.stringify(d.devtoolsBaseline).slice(0, 1500),
      "visible bug",
      "hune/qa.ts",
    ));
  }
  takeOut("devtools");
  // Does Marionette (the QA's own driver) start without DevTools?
  try {
    const s = await start(copyDir, { prefs });
    d.marionetteWithoutDevtools = { session: true };
    await quit(s);
  } catch (e) {
    // start() has already ended that browser.
    d.marionetteWithoutDevtools = { session: false, error: String(e) };
  }
  const devProfile = newProfile();
  const withoutDev = await devRound("withoutDevtools", true, devProfile);
  // Known since run 47335938102: without DevTools the first window never
  // finishes its startup, so they stay in the package (docs/light.md).
  // Recorded, not a finding; a runtime that changes it shows up here.
  d.devtoolsRemovable = Boolean(
    (withoutDev as { started?: boolean } | null)?.started,
  );
  if (d.devtoolsRemovable) {
    await devRound("devtoolsRestarted", false, devProfile);
  }
  d.bytes = bytes;
  try {
    Deno.removeSync(work, { recursive: true });
  } catch { /* best effort */ }
}

// ---------------------------------------------------------------------------
// New tab after the first run (bugs-coeur B1, B3), media in a tab left
// (B7), first web page with and without a spare process (B5).

/**
 * A Zen-like profile written by hand (no real profile is ever read): a
 * profiles.ini, places.sqlite with bookmarks and history, cookies.sqlite,
 * and a session with pinned tabs and Zen's space fields. Hune's importer is
 * pointed at it by replacing the AppData folder of the directory service in
 * this session only. Returns the fake AppData folder.
 */
export const ZEN_FIXTURE = `return (async () => {
  const root = PathUtils.join(PathUtils.tempDir, "hune-qa-appdata-" + Date.now());
  const zen = PathUtils.join(root, "zen");
  const dir = PathUtils.join(zen, "Profiles", "qa.Default (release)");
  await IOUtils.makeDirectory(dir, { createAncestors: true });
  await IOUtils.writeUTF8(PathUtils.join(zen, "profiles.ini"),
    "[Profile0]\\nName=Default (release)\\nIsRelative=1\\nPath=Profiles/qa.Default (release)\\nDefault=1\\n\\n[General]\\nStartWithLastProfile=1\\nVersion=2\\n");
  const { Sqlite } = ChromeUtils.importESModule("resource://gre/modules/Sqlite.sys.mjs");
  const db = await Sqlite.openConnection({ path: PathUtils.join(dir, "places.sqlite") });
  await db.execute("CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT)");
  await db.execute("CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, guid TEXT, dateAdded INTEGER)");
  await db.execute("CREATE TABLE moz_historyvisits (id INTEGER PRIMARY KEY, place_id INTEGER, visit_date INTEGER, visit_type INTEGER)");
  const now = Date.now() * 1000;
  const urls = ["https://example.com/", "https://example.org/a", "https://example.net/b", "https://example.edu/c"];
  for (let i = 0; i < urls.length; i++) {
    await db.execute("INSERT INTO moz_places (id, url, title) VALUES (?, ?, ?)", [i + 1, urls[i], "Page " + i]);
    await db.execute("INSERT INTO moz_historyvisits (place_id, visit_date, visit_type) VALUES (?, ?, 1)", [i + 1, now - i * 1e9]);
  }
  await db.execute("INSERT INTO moz_bookmarks VALUES (1, 2, NULL, 0, 0, '', 'root________', ?)", [now]);
  await db.execute("INSERT INTO moz_bookmarks VALUES (2, 2, NULL, 1, 0, 'toolbar', 'toolbar_____', ?)", [now]);
  await db.execute("INSERT INTO moz_bookmarks VALUES (3, 1, 1, 2, 0, 'Example', 'qabookmark01', ?)", [now]);
  await db.execute("INSERT INTO moz_bookmarks VALUES (4, 1, 2, 2, 1, 'Org', 'qabookmark02', ?)", [now]);
  await db.close();
  const c = await Sqlite.openConnection({ path: PathUtils.join(dir, "cookies.sqlite") });
  await c.execute("CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER, schemeMap INTEGER)");
  await c.execute("INSERT INTO moz_cookies (name, value, host, path, expiry, isSecure, isHttpOnly, sameSite, schemeMap) VALUES ('qa', 'x', '.example.com', '/', ?, 1, 1, 0, 2)", [Date.now() + 864e5 * 30]);
  await c.close();
  const tab = (url, extra = {}) => ({ entries: [{ url, title: url }], index: 1, ...extra });
  const state = { version: ["sessionrestore", 1], windows: [{ selected: 3, tabs: [
    tab("https://example.com/", { pinned: true, zenEssential: true, zenWorkspace: "{w1}" }),
    tab("https://example.org/a", { pinned: true, zenWorkspace: "{w1}" }),
    tab("https://example.net/b", { zenWorkspace: "{w1}" }),
    tab("https://example.edu/c", { zenWorkspace: "{w2}" }),
  ] }], spaces: [{ uuid: "{w1}", name: "Perso" }, { uuid: "{w2}", name: "Travail" }] };
  await IOUtils.writeJSON(PathUtils.join(dir, "sessionstore.jsonlz4"), state, { compress: true });
  await IOUtils.writeJSON(PathUtils.join(dir, "zen-sessions.jsonlz4"), state, { compress: true });
  const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  f.initWithPath(root);
  try { Services.dirsvc.undefine("AppData"); } catch (_) { /* not cached yet */ }
  Services.dirsvc.set("AppData", f);
  return root;
})();`;

/** Ctrl+T as the keyboard sends it (through the window's key handling). */
const CTRL_T = `
  window.focus();
  gBrowser.selectedBrowser.focus();
  const tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
  if (!tip.beginInputTransactionForTests(window)) return false;
  const ctrl = new KeyboardEvent("", { key: "Control", code: "ControlLeft", keyCode: KeyboardEvent.DOM_VK_CONTROL });
  const t = new KeyboardEvent("", { key: "t", code: "KeyT", keyCode: KeyboardEvent.DOM_VK_T });
  tip.keydown(ctrl); tip.keydown(t); tip.keyup(t); tip.keyup(ctrl);
  return true;
`;

/** The sidebar's "New tab" button, clicked. */
const NEW_TAB_BUTTON = `
  const b = ["vertical-tabs-newtab-button", "tabs-newtab-button"]
    .map((id) => document.getElementById(id))
    .find((e) => e && e.getBoundingClientRect().width > 0);
  if (!b) return "";
  b.click();
  return b.id;
`;

/** Opens a new tab with Ctrl+T, then with the button; what each did. */
async function newTabBothWays(
  m: MarionetteClient,
): Promise<Record<string, unknown>> {
  await m.setContext("chrome");
  const since = await chromeNow(m);
  const count = () => m.executeScript("return gBrowser.tabs.length;");
  const before = await count();
  const sent = await m.executeScript(CTRL_T);
  const afterKey = await poll(count, (n: number) => n > before, 5);
  // Back to the first tab: the launcher steps aside (and closes its tab).
  await m.executeScript("gBrowser.selectedTab = gBrowser.tabs[0];");
  await sleep(800);
  const beforeButton = await count();
  const button = await m.executeScript(NEW_TAB_BUTTON);
  const afterButton = await poll(count, (n: number) => n > beforeButton, 5);
  const errors = (await consoleErrors(m, since)).filter((e) =>
    /getIntPref|openTab|BrowserCommands|Workspaces/i.test(
      `${e.source} ${e.message}`,
    )
  );
  return {
    keySent: sent,
    key: afterKey > before,
    button: Boolean(button) && afterButton > beforeButton,
    buttonId: button,
    tabs: [before, afterKey, beforeButton, afterButton],
    errors,
  };
}

async function checkNewTab(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  // The first launch window (T8), day and night: it opens alone, before
  // any browser window, and Hune then opens on one tab. Under Marionette it
  // opens only when asked, and is closed as with its own close button after
  // a picture of it: the choices stay (uBlock Origin ticked by default is
  // installed), no space is made. By night Hune is started from a link
  // (`hune.exe <url>`): the page opens once the window has closed.
  const linkPage = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    () =>
      new Response("<!doctype html><title>from a link</title>", {
        headers: { "content-type": "text/html" },
      }),
  );
  const link = `http://127.0.0.1:${linkPage.addr.port}/from-a-link`;
  const firstRunWindow: Record<string, unknown> = {};
  for (const theme of ["day", "night"]) {
    const fromLink = theme === "night";
    const shot = path.join(OUT, "shots", `firstrun-window-${theme}.png`);
    try {
      Deno.removeSync(shot);
    } catch { /* first run */ }
    const w = await start(bin, {
      prefs: {
        "intl.locale.requested": "fr",
        "hune.theme.mode": theme,
        "hune.firstrun.window": "always",
        "hune.firstrun.testCloseMs": 2000,
        "hune.firstrun.testShot": shot,
      },
      args: fromLink ? [link] : [],
    });
    const run = await w.m.executeScript(`
      const { lastRun } = ChromeUtils.importESModule("resource://hune-modules/HuneFirstRun.sys.mjs");
      return { ...lastRun,
        tabs: [...gBrowser.tabs].map((t) => t.linkedBrowser.currentURI?.spec ?? ""),
        done: Services.prefs.getBoolPref("hune.onboarding.done", false) };
    `);
    await sleep(2500); // the tour would open in a tab 1.5 s after the window
    run.tabsLater = await w.m.executeScript(
      "return [...gBrowser.tabs].map((t) => t.linkedBrowser.currentURI?.spec ?? '');",
    );
    run.spaces = await w.m.executeScript(
      "return [...(document.getElementById('hune-spaces')?.querySelectorAll('[aria-label]') ?? [])].map((e) => e.getAttribute('aria-label'));",
    );
    if (!fromLink) {
      run.adblock = await poll(
        () =>
          w.m.executeScript(`return (async () => {
            const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
            const a = await AddonManager.getAddonByID("uBlock0@raymondhill.net");
            return a ? { active: a.isActive } : null;
          })();`),
        (v: { active?: boolean } | null) => Boolean(v?.active),
        90,
      );
    }
    run.picture = (() => {
      try {
        return Deno.statSync(shot).size > 0;
      } catch {
        return false;
      }
    })();
    firstRunWindow[theme] = run;
    await quit(w);
    const tabs: string[] = run.tabsLater;
    const why = !run.opened
      ? "did not open"
      : run.browserWindowsAtOpen !== 0 || run.browserWindowsAtClose !== 0
      ? "a browser window was open beside it"
      : tabs.some((u) => u.startsWith("about:welcome"))
      ? "the welcome opened again in a tab"
      : fromLink && !tabs.includes(link)
      ? "the link Hune was started with did not open"
      : !fromLink && tabs.length !== 1
      ? "Hune did not open on one tab"
      : !run.done
      ? "not marked done"
      : !fromLink && !run.adblock?.active
      ? "closed with its button: uBlock Origin (ticked by default) not installed"
      : (run.spaces as string[]).some((s) => /travail|work/i.test(s))
      ? "closed with its button: spaces made though their step was not confirmed"
      : "";
    if (why) {
      f.push(finding(
        "newtab",
        `first launch window (${theme}): ${why}`,
        JSON.stringify(run),
        "visible bug",
        "hune/chrome/modules/HuneFirstRun.sys.mjs",
      ));
    }
  }
  await linkPage.shutdown();
  d.firstRunWindow = firstRunWindow;

  // A first start in French, as on Thomas's PC, under Marionette: no window,
  // the welcome opens in the first tab instead (the page the window shows).
  let s = await start(bin, { prefs: { "intl.locale.requested": "fr" } });
  let m = s.m;
  const profile = s.profile;
  const firstTabs = await poll(
    () =>
      m.executeScript(
        "return [...gBrowser.tabs].map((t) => t.linkedBrowser.currentURI?.spec ?? '');",
      ),
    (v: string[]) => v.some((u) => u.startsWith("about:welcome")),
    15,
  );
  await sleep(2000); // the empty first tab is removed after the tour opens
  const tabs: string[] = await m.executeScript(
    "return [...gBrowser.tabs].map((t) => t.linkedBrowser.currentURI?.spec ?? '');",
  );
  d.firstRun = { seen: firstTabs, settled: tabs };
  if (tabs.length !== 1 || !tabs[0].startsWith("about:welcome")) {
    f.push(finding(
      "newtab",
      "first start does not open exactly one tab, the welcome tour",
      JSON.stringify(tabs),
      "visible bug",
      "browser-features/chrome/common/hune-theme/index.ts",
    ));
  }

  // The tour, with an import from a Zen-like profile written by hand.
  const appData = await m.executeScript(ZEN_FIXTURE);
  await m.executeScript(
    "gBrowser.selectedTab = [...gBrowser.tabs].find((t) => t.linkedBrowser.currentURI.spec.startsWith('about:welcome')) ?? gBrowser.selectedTab;",
  );
  const handles: string[] = await m.send("WebDriver:GetWindowHandles");
  await m.send("WebDriver:SwitchToWindow", {
    handle: handles[handles.length - 1],
  });
  await m.setContext("content");
  await poll(
    () => m.executeScript("return !!document.getElementById('next');"),
    Boolean,
  );
  // Theme, language, then the import step.
  await m.executeScript(
    "document.getElementById('next').click(); document.getElementById('next').click();",
  );
  await poll(
    () =>
      m.executeScript(
        "return [...document.querySelectorAll('.ob-import .browser')].some((b) => /Zen/.test(b.textContent));",
      ),
    Boolean,
    30,
  );
  await m.executeScript(
    "[...document.querySelectorAll('.ob-import .browser')].find((b) => /Zen/.test(b.textContent))?.click();",
  );
  await sleep(300);
  // "Import and continue": what is ticked (passwords are not).
  await m.executeScript("document.getElementById('next').click();");
  const imported = await poll(
    () =>
      m.executeScript(
        "return [...document.querySelectorAll('.ob-import .what .srow')].filter((r) => r.querySelector('input').checked).map((r) => r.dataset.state ?? '');",
      ),
    (v: string[]) => v.length > 0 && !v.includes("running") && !v.includes(""),
    60,
  );
  d.import = { appData, steps: imported };
  if (!imported?.length || imported.some((x: string) => x !== "done")) {
    f.push(finding(
      "newtab",
      "import from the hand-made Zen profile did not finish",
      JSON.stringify(imported),
      "visible bug",
      "hune/chrome/pages/import.js",
    ));
  }
  for (let i = 0; i < 8; i++) {
    const step = await m.executeScript(
      "return document.querySelector('.step:not([hidden])')?.dataset.step ?? '';",
    );
    if (step === "adblock") {
      // No download from addons.mozilla.org in this check.
      await m.executeScript(
        "document.getElementById('adblock').checked = false;",
      );
    }
    if (step === "spaces") break;
    await m.executeScript("document.getElementById('next').click();");
    await sleep(500);
  }
  // "Open Hune", with the suggested spaces (Personal and Work, in French).
  await m.executeScript("document.getElementById('next').click();");
  await sleep(2500);
  d.afterTour = await newTabBothWays(m);
  await quit(s);

  // The same profile started again.
  s = await start(bin, { profile, prefs: { "intl.locale.requested": "fr" } });
  m = s.m;
  await sleep(1500);
  d.afterRestart = await newTabBothWays(m);
  await quit(s);

  for (
    const [when, r] of [["after the tour", d.afterTour], [
      "after a restart",
      d.afterRestart,
    ]] as const
  ) {
    const x = r as { key: boolean; button: boolean };
    if (!x.key || !x.button) {
      f.push(finding(
        "newtab",
        `${when}: ${
          [!x.key && "Ctrl+T", !x.button && "the New tab button"].filter(
            Boolean,
          ).join(" and ")
        } opened no tab`,
        JSON.stringify(r),
        "blocks daily use",
        "hune/prefs/hune.js (hune.browser.tabs.openNewTabPosition)",
      ));
    }
  }
}

/** A short tone, so quiet it is silence to the ear (20 s, mono, 8 kHz). */
export function quietWav(seconds = 20): Uint8Array<ArrayBuffer> {
  const rate = 8000;
  const n = rate * seconds;
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (o: number, t: string) =>
    [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, i % 2 ? 2 : -2, true);
  return new Uint8Array(v.buffer as ArrayBuffer);
}

/** A page that plays a video (a canvas stream, no file) and says so in its title. */
const VIDEO_PAGE =
  '<!doctype html><title>loading</title><canvas id="c" width="64" height="48"></canvas><video id="v"></video><script>const c = document.getElementById("c"); const x = c.getContext("2d"); let n = 0; const draw = () => { x.fillStyle = "hsl(" + (n++ * 30 % 360) + ",60%,50%)"; x.fillRect(0, 0, 64, 48); }; draw(); setInterval(draw, 100); const v = document.getElementById("v"); v.srcObject = c.captureStream(10); v.muted = true; v.onplaying = () => document.title = "playing"; v.onpause = () => document.title = "paused"; v.play();</script>';

/** A page that plays music (an <audio>, inaudible) and says so in its title. */
const AUDIO_PAGE =
  '<!doctype html><title>loading</title><audio id="a" src="/a.wav" loop autoplay></audio><script>const a = document.getElementById("a"); a.volume = 0.05; a.onplaying = () => document.title = "playing"; a.onpause = () => document.title = "paused";</script>';

/**
 * B7 as Thomas decided it: switching tab leaves a video alone (Firefox's
 * picture-in-picture on tab switch stays off by default); switching space
 * pauses the videos of the space left while music keeps playing; with
 * Settings' "Pause videos when you change space" off, videos keep playing.
 */
async function checkMedia(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const wav = quietWav();
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    (req) => {
      const p = new URL(req.url).pathname;
      if (p === "/a.wav") {
        return new Response(wav, { headers: { "content-type": "audio/wav" } });
      }
      return new Response(p === "/video" ? VIDEO_PAGE : AUDIO_PAGE, {
        headers: { "content-type": "text/html" },
      });
    },
  );
  const base = `http://127.0.0.1:${server.addr.port}`;
  const video = `${base}/video`;
  const music = `${base}/audio`;
  const s = await start(bin, {
    prefs: {
      "media.autoplay.default": 0,
      "hune.onboarding.done": true,
      "hune.onboarding.shown": true,
    },
  });
  const { m } = s;
  const where = "browser-features/chrome/common/hune-media/index.ts";
  try {
    await m.setContext("chrome");
    const title = (url: string) =>
      m.executeScript(
        "const t = [...gBrowser.tabs].find((t) => t.linkedBrowser.currentURI?.spec === arguments[0]); return t?.linkedBrowser.contentTitle ?? '';",
        [url],
      );
    const both = async () => ({
      video: await title(video),
      music: await title(music),
    });
    const spaceA = await poll(
      () =>
        m.executeScript(
          "return window.workspacesFuncs?.getSelectedWorkspaceID?.() ?? '';",
        ),
      Boolean,
      30,
    );
    d.pipOnTabSwitchDefault = await m.executeScript(
      "return Services.prefs.getBoolPref('media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled', true);",
    );
    if (d.pipOnTabSwitchDefault !== false) {
      f.push(finding(
        "media",
        "the floating player on tab switch is on by default",
        String(d.pipOnTabSwitchDefault),
        "visible bug",
        "hune/prefs/hune.js",
      ));
    }
    // Each page in front once: a tab opened in the background does not
    // start its media until it is shown.
    await m.executeScript(
      "gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);",
      [music],
    );
    await poll(() => title(music), (t) => t === "playing", 15);
    await m.executeScript(
      "gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);",
      [video],
    );
    d.started = await poll(
      both,
      (v: { video: string; music: string }) =>
        v.video === "playing" && v.music === "playing",
      20,
    );

    // 1. Another tab of the same space: nothing changes.
    await m.executeScript(
      "gBrowser.selectedTab = gBrowser.addTrustedTab('about:blank');",
    );
    await sleep(2000);
    d.tabSwitch = await both();

    // 2. Another space: the video pauses, the music goes on.
    const spaceB = await m.executeScript(
      "return window.workspacesFuncs.createNoNameWorkspace();",
    );
    await sleep(2500);
    d.spaceSwitch = await both();

    // 3. The setting off: back to the first space, the video playing again,
    // then away: it keeps playing.
    await m.executeScript(
      "Services.prefs.setBoolPref('hune.media.pauseVideosOnSpaceSwitch', false); window.workspacesFuncs.changeWorkspace(arguments[0]);",
      [spaceA],
    );
    await sleep(1000);
    await m.executeScript(
      "[...gBrowser.tabs].find((t) => t.linkedBrowser.currentURI?.spec === arguments[0])?.linkedBrowser.reload();",
      [video],
    );
    const again = await poll(() => title(video), (t) => t === "playing", 20);
    await m.executeScript(
      "window.workspacesFuncs.changeWorkspace(arguments[0]);",
      [spaceB],
    );
    await sleep(2500);
    d.settingOff = { before: again, ...(await both()) };
    await m.executeScript(
      "Services.prefs.clearUserPref('hune.media.pauseVideosOnSpaceSwitch');",
    );

    const started = d.started as { video: string; music: string };
    const tab = d.tabSwitch as { video: string; music: string };
    const space = d.spaceSwitch as { video: string; music: string };
    const off = d.settingOff as { before: string; video: string };
    if (started.video !== "playing" || started.music !== "playing") {
      f.push(finding(
        "media",
        "the test video or music never started",
        JSON.stringify(d),
        "visible bug",
      ));
      return;
    }
    if (tab.video !== "playing" || tab.music !== "playing") {
      f.push(finding(
        "media",
        "switching tab paused a video or music",
        JSON.stringify(tab),
        "visible bug",
        where,
      ));
    }
    if (space.video !== "paused") {
      f.push(finding(
        "media",
        "a video kept playing in the space left",
        JSON.stringify(space),
        "visible bug",
        where,
      ));
    }
    if (space.music !== "playing") {
      f.push(finding(
        "media",
        "music stopped when the space changed",
        JSON.stringify(space),
        "visible bug",
        where,
      ));
    }
    if (off.before !== "playing" || off.video !== "playing") {
      f.push(finding(
        "media",
        '"Pause videos when you change space" off: the video paused anyway',
        JSON.stringify(off),
        "visible bug",
        where,
      ));
    }
  } finally {
    await quit(s);
    await server.shutdown();
  }
}

/** Memory of every process of the browser, in MB. */
const MEMORY = `return (async () => {
  const info = await ChromeUtils.requestProcInfo();
  const all = [info, ...info.children];
  return { processes: all.length,
    types: info.children.map((c) => c.type).join(","),
    mb: Math.round(all.reduce((n, p) => n + (p.memory || 0), 0) / 1048576) };
})();`;

/**
 * B5 and #49: a first web page with Firefox's spare content process
 * (dom.ipc.processPrelaunch.enabled) on and off, in French where #49 was
 * seen. Each mode gets `rounds` fresh sessions: how long the first local
 * page takes to be drawn, whether it stays blank, the memory once idle,
 * and once per mode the first load of youtube.com (network: details only).
 * A finding only when the mode Hune ships leaves a first page blank.
 */
async function checkPrelaunch(
  bin: string,
  rounds: number,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const page = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen() {} },
    () =>
      new Response("<!doctype html><title>first page</title><p>Hune", {
        headers: { "content-type": "text/html" },
      }),
  );
  const url = `http://127.0.0.1:${page.addr.port}/`;
  const modes: Record<string, unknown> = {};
  let shipped: boolean | null = null;
  try {
    for (const prelaunch of [false, true]) {
      const runs = [];
      for (let i = 0; i < rounds; i++) {
        const s = await start(bin, {
          prefs: {
            "intl.locale.requested": "fr",
            "dom.ipc.processPrelaunch.enabled": prelaunch,
            "hune.onboarding.done": true,
            "hune.onboarding.shown": true,
          },
        });
        const { m } = s;
        try {
          await m.setContext("chrome");
          shipped ??= await m.executeScript(
            "return Services.prefs.getDefaultBranch('').getBoolPref('dom.ipc.processPrelaunch.enabled', false);",
          );
          await sleep(1500);
          const t0 = Date.now();
          await m.executeScript(
            "gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);",
            [url],
          );
          const drawn = await poll(
            () =>
              m.executeScript(
                "return gBrowser.selectedBrowser.contentTitle === 'first page' && !gBrowser.selectedTab.hasAttribute('busy');",
              ),
            Boolean,
            30,
          );
          const ms = Date.now() - t0;
          await sleep(3000);
          const memory = await m.executeScript(MEMORY);
          let youtube: number | null = null;
          if (i === 0) {
            const y0 = Date.now();
            await m.executeScript(
              "gBrowser.selectedTab = gBrowser.addTrustedTab('https://www.youtube.com/');",
            );
            const done = await poll(
              () =>
                m.executeScript(
                  "return /youtube/i.test(gBrowser.selectedBrowser.currentURI?.spec ?? '') && !gBrowser.selectedTab.hasAttribute('busy');",
                ),
              Boolean,
              60,
            );
            youtube = done ? Date.now() - y0 : null;
          }
          runs.push({
            drawn: Boolean(drawn),
            ms: drawn ? ms : null,
            ...memory,
            youtubeMs: youtube,
          });
        } finally {
          await quit(s);
        }
      }
      const drawnMs = runs.filter((r) => r.ms !== null).map((r) => r.ms!);
      const median = (xs: number[]) =>
        xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : null;
      modes[prelaunch ? "on" : "off"] = {
        runs,
        blank: runs.filter((r) => !r.drawn).length,
        medianMs: median(drawnMs),
        medianMB: median(runs.map((r) => r.mb)),
      };
    }
  } finally {
    await page.shutdown();
  }
  d.shippedPrelaunch = shipped;
  d.modes = modes;
  const mine = modes[shipped ? "on" : "off"] as { blank: number };
  if (mine.blank) {
    f.push(finding(
      "prelaunch",
      `with the spare process ${
        shipped ? "on" : "off"
      } (Hune's default), ${mine.blank} first web page(s) stayed blank`,
      JSON.stringify(modes),
      "blocks daily use",
      "hune/prefs/hune.js (dom.ipc.processPrelaunch.enabled)",
    ));
  }
}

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
    "pages,onboarding,bookmarks,features,sleeping-titles,routes,offline,reminder,network,prefs,migration,newtab,media,prelaunch",
  ).split(",");
  const langs = arg("--langs", "en-US,fr,de").split(",");
  const themes = arg("--themes", "day,night").split(",");
  Deno.mkdirSync(path.join(OUT, "shots"), { recursive: true });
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
