// SPDX-License-Identifier: MPL-2.0
//
// QA module of hune/qa.ts: shared helpers: report types, browser sessions, polling, runCheck.

import * as path from "@std/path";
import { launchHune } from "./qa-sandbox.ts";
import { MarionetteClient } from "../tools/src/browser_connector.ts";

export const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);

export function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : fallback;
}

export const OUT = path.resolve(
  arg("--out", path.join(ROOT, "_dist", "hune-qa")),
);
export const IS_WINDOWS = Deno.build.os === "windows";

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

/** A QA run (the CI job, installer step included) lasts well under this. */
export const RUN_MAX_AGE_MS = 6 * 3600_000;

/** Merges qa-*.json and step-*.json of a folder into one report. */
export function mergeReport(
  dir: string,
  opts: { now?: number; maxAgeMs?: number } = {},
): {
  generated: string;
  ok: boolean;
  checks: CheckResult[];
  findings: Finding[];
} {
  const checks: CheckResult[] = [];
  const now = opts.now ?? Date.now();
  const maxAge = opts.maxAgeMs ?? RUN_MAX_AGE_MS;
  for (
    const e of [...Deno.readDirSync(dir)].sort((a, b) =>
      a.name.localeCompare(b.name)
    )
  ) {
    if (!e.isFile || !/^(qa|step)-.+\.json$/.test(e.name)) continue;
    // A file left by an earlier run in the same folder is not this run's.
    const written = Deno.statSync(path.join(dir, e.name)).mtime?.getTime() ?? 0;
    if (e.name !== "qa-report.json" && now - written > maxAge) continue;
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

export interface Session {
  m: MarionetteClient;
  child: Deno.ChildProcess;
  profile: string;
  started: number;
  /** The temporary USERPROFILE, APPDATA, LOCALAPPDATA... it runs in. */
  sandbox: Record<string, string>;
}

export let nextPort = 2900;

export function exeOf(bin: string): string {
  return path.join(bin, IS_WINDOWS ? "hune.exe" : "hune-bin");
}

export async function waitPort(port: number, seconds = 90): Promise<void> {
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

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function prefLine(
  name: string,
  value: string | number | boolean,
): string {
  return `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});`;
}

export async function start(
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
  const started = Date.now();
  const { child, sandbox } = launchHune(exeOf(bin), {
    args: [
      ...(opts.headed ? [] : ["--headless"]),
      "--marionette",
      "--no-remote",
      "-profile",
      profile,
      ...(opts.args ?? []),
    ],
    env,
  });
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
    return { m, child, profile, started, sandbox };
  } catch (e) {
    try {
      child.kill();
    } catch { /* gone */ }
    await child.status;
    throw e;
  }
}

export async function quit(s: Session): Promise<boolean> {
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

export async function poll<T>(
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

export const CONSOLE_ERRORS = `
  const since = arguments[0];
  return Services.console.getMessageArray()
    .filter(e => e instanceof Ci.nsIScriptError &&
      !(e.flags & Ci.nsIScriptError.warningFlag) &&
      !(e.flags & Ci.nsIScriptError.infoFlag) &&
      e.timeStamp >= since)
    .map(e => ({ source: (e.sourceName || "") + (e.lineNumber ? ":" + e.lineNumber : ""),
      message: e.errorMessage, time: e.timeStamp }));
`;

export async function consoleErrors(
  m: MarionetteClient,
  since: number,
): Promise<ConsoleError[]> {
  await m.setContext("chrome");
  return await m.executeScript(CONSOLE_ERRORS, [since]);
}

export async function chromeNow(m: MarionetteClient): Promise<number> {
  await m.setContext("chrome");
  return await m.executeScript("return Date.now();");
}

/**
 * Opens url in a new selected tab and switches Marionette to it. The handle
 * is the new tab's own browsing context id: the last handle of the window is
 * not always the new tab while an old one is still closing (issue #49).
 */
export async function openTab(m: MarionetteClient, url: string): Promise<void> {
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

export async function closeOtherTabs(m: MarionetteClient): Promise<void> {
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
export const STARTS_A_PROCESS = ["certerror", "pdf"];

/** What a tab looks like when it is not drawn (evidence for #49). */
export async function tabState(m: MarionetteClient): Promise<string> {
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

export function finding(
  check: string,
  what: string,
  error: string,
  severity: Severity,
  where?: string,
): Finding {
  return { check, what, error, severity, ...(where ? { where } : {}) };
}

export async function runCheck(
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
