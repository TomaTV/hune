// SPDX-License-Identifier: MPL-2.0
//
// Checks that every default in hune/prefs/*.js is the value the running
// browser actually has on its default branch. Firefox's pref parser stops
// at the first syntax error in a file and keeps going silently, so a typo
// can drop every Hune pref below it (this happened: G9, JOURNAL.md).
//
// Needs a running Hune with Marionette (see HANDOFF.md, "Live inspection").
//
//   deno run -A hune/prefcheck.ts            # exit 1 on any mismatch

import * as path from "@std/path";
import { huneprefs } from "./apply.ts";

const HUNE_DIR = path.dirname(path.fromFileUrl(import.meta.url));

// Every pref file, in the order apply.ts appends them.
const text = huneprefs();

type Value = string | number | boolean;

/**
 * Prefs a check cannot see as Hune sets them, with the reason. Marionette
 * (which this check needs) writes its own defaults over these, from
 * chrome/remote/content/shared/RecommendedPreferences.sys.mjs.
 */
const EXPECTED_DIFFERENCES: Record<string, string> = {
  "browser.tabs.unloadOnLowMemory": "Marionette sets false while it runs",
  "dom.push.connection.enabled": "Marionette sets false while it runs",
  "privacy.trackingprotection.enabled": "Marionette sets false while it runs",
  "toolkit.telemetry.server": "Marionette points it at a dummy server",
  "browser.toolbars.bookmarks.visibility":
    "Marionette sets never while it runs",
  "toolkit.telemetry.enabled":
    "computed by the build from the release channel; telemetry is off " +
    "through the DisableTelemetry policy and the upload prefs",
};
const expected: Record<string, Value> = {};
const problems: string[] = [];

// One pref per line: pref("name", value);
const lines = text.split("\n");
lines.forEach((line, i) => {
  if (!line.startsWith("pref")) return;
  const m = /^pref\("([^"]+)",\s*(.+)\);\s*(\/\/.*)?$/.exec(line);
  if (!m) {
    problems.push(`prefs:${i + 1}: not a one-line pref("name", value);`);
    return;
  }
  const raw = m[2].trim();
  let value: Value;
  if (raw === "true" || raw === "false") value = raw === "true";
  else if (/^-?\d+$/.test(raw)) value = Number(raw);
  else if (/^'.*'$/.test(raw)) value = raw.slice(1, -1).replace(/\\'/g, "'");
  else if (/^".*"$/.test(raw)) value = JSON.parse(raw);
  else {
    problems.push(`prefs:${i + 1}: value not understood: ${raw}`);
    return;
  }
  expected[m[1]] = value; // the last definition wins, as in Firefox
});

const expr = `[(() => {
  const want = ${JSON.stringify(expected)};
  const b = Services.prefs.getDefaultBranch(null);
  const out = [];
  for (const [name, value] of Object.entries(want)) {
    let got;
    try {
      const t = b.getPrefType(name);
      got = t === 32 ? b.getStringPref(name)
        : t === 64 ? b.getIntPref(name)
        : t === 128 ? b.getBoolPref(name) : "(missing)";
    } catch (e) { got = "(unreadable)"; }
    if (got !== value) out.push(name + " = " + JSON.stringify(got) + ", want " + JSON.stringify(value));
  }
  return JSON.stringify(out);
})()]`;

const cmd = new Deno.Command("deno", {
  args: ["task", "dev-tool", "eval", expr],
  cwd: path.join(HUNE_DIR, ".."),
  stdout: "piped",
  stderr: "piped",
});
const res = await cmd.output();
const out = new TextDecoder().decode(res.stdout);
const start = out.indexOf("[");
let mismatches: string[] = [];
try {
  mismatches = JSON.parse(JSON.parse(out.slice(start))[0]);
} catch {
  console.error(
    "could not read the browser's answer:\n" + out +
      new TextDecoder().decode(res.stderr),
  );
  Deno.exit(2);
}

const total = Object.keys(expected).length;
const known = mismatches.filter((m) =>
  m.split(" = ")[0] in EXPECTED_DIFFERENCES
);
mismatches = mismatches.filter((m) => !known.includes(m));
for (const p of problems) console.log("syntax  " + p);
for (const m of known) {
  console.log(`known   ${m} (${EXPECTED_DIFFERENCES[m.split(" = ")[0]]})`);
}
for (const m of mismatches) console.log("differs " + m);
console.log(
  `${total} Hune prefs, ${total - mismatches.length - known.length} applied, ` +
    `${known.length} known exception(s), ${mismatches.length} differ, ` +
    `${problems.length} syntax problem(s)`,
);
Deno.exit(mismatches.length || problems.length ? 1 : 0);
