// SPDX-License-Identifier: MPL-2.0
//
// Visual bench: a capture of every screen of Hune, day and night, at 100 %
// and 200 %, and one page to look at them all (visual-report.html).
//
//   deno run -A hune/visual.ts --bin <Hune folder> [--out _dist/hune-visual]
//       [--themes day,night] [--scales 1,2] [--only pages,window,popups]
//       [--lang fr]
//       [--baseline <folder of a previous run>] [--fail-on-change]
//   deno run -A hune/visual.ts --merge <run folder>... --out <folder>
//       [--baseline <folder>] [--fail-on-change]
//
// --merge joins runs made on separate machines (one per theme and scale, in
// parallel on the CI) into one visual.json and one visual-report.html.
//
// Each screen is a full window capture (the interface and the page), taken
// on a new profile with nothing but local pages (a small server on
// 127.0.0.1) and about: pages: no personal data, no real profile. The
// profile names the importer finds on the computer are replaced before each
// capture ("Profile 1"), so no capture shows a real profile.
//
// Groups:
//   pages   Hune's pages and the main about: pages (each background of the
//           new tab, each step of the welcome tour, each section of the
//           settings).
//   window  the window: tabs, folders, spaces, compact mode, split view,
//           Glance, the palette, the bookmarks bar, reminders.
//   popups  menus and panels. Headless Gecko draws no popup in a window
//           capture, so these need a real window and a screen: they run
//           with --popups (on by default when GITHUB_ACTIONS is set, on
//           Windows) and are captured from the screen. Elsewhere they are
//           listed as not captured, with the reason.
//
// Results: <out>/shots/<screen>-<theme>-<scale>x.png, visual.json and
// visual-report.html. With --baseline, every capture is compared with the
// same name in the folder (pixel diff, visual-diff.ts), written to
// <out>/diff/ and marked in red in the report.

import * as path from "@std/path";
import { sessionKit } from "./qa.ts";
import { endGuard, startGuard } from "./qa-sandbox.ts";
import { diffPngs, encodePng, MIN_CHANGED_PIXELS } from "./visual-diff.ts";

const { start, quit, poll, sleep, openTab, closeOtherTabs, consoleErrors } =
  sessionKit;

const ROOT = path.resolve(
  path.dirname(path.fromFileUrl(import.meta.url)),
  "..",
);
const IS_WINDOWS = Deno.build.os === "windows";
/** Interface language of every capture (--lang, English by default). */
let lang = "en-US";

// ---------------------------------------------------------------------------
// Types

export type Group = "pages" | "window" | "popups";

export interface Shot {
  screen: string;
  title: string;
  group: Group;
  theme: string;
  scale: number;
  /** Relative to the output folder; empty when nothing was captured. */
  file: string;
  /** Why nothing was captured. */
  error?: string;
  huneErrors: string[];
  otherErrors: string[];
}

export interface Change {
  name: string;
  status: "same" | "changed" | "new" | "removed";
  ratio?: number;
  changed?: number;
  sizeDiffers?: boolean;
  diff?: string;
}

export interface Uncovered {
  screen: string;
  why: string;
}

export interface Run {
  generated: string;
  bin: string;
  shots: Shot[];
  uncovered: Uncovered[];
  changes: Record<string, Change>;
  baseline?: string;
}

// ---------------------------------------------------------------------------
// Comparison and report (pure, tested in visual_test.ts)

export function shotName(s: Pick<Shot, "screen" | "theme" | "scale">): string {
  return `${s.screen}-${s.theme}-${s.scale}x.png`;
}

/**
 * Compares every PNG of `current` with the one of the same name in
 * `baseline`. A capture of the baseline that `current` lacks is "removed"
 * (a screen gone, or one that failed this time); `inScope` limits that to
 * the captures this run was meant to take (`--only`, `--themes`...).
 */
export async function compareFolders(
  baseline: string,
  current: string,
  diffDir: string,
  inScope: (name: string) => boolean = () => true,
): Promise<Record<string, Change>> {
  const out: Record<string, Change> = {};
  Deno.mkdirSync(diffDir, { recursive: true });
  for (const e of Deno.readDirSync(current)) {
    if (!e.isFile || !e.name.endsWith(".png")) continue;
    const before = path.join(baseline, e.name);
    let exists = true;
    try {
      Deno.statSync(before);
    } catch {
      exists = false;
    }
    if (!exists) {
      out[e.name] = { name: e.name, status: "new" };
      continue;
    }
    const d = await diffPngs(
      Deno.readFileSync(before),
      Deno.readFileSync(path.join(current, e.name)),
    );
    const changed = d.changed > MIN_CHANGED_PIXELS || d.sizeDiffers;
    const change: Change = {
      name: e.name,
      status: changed ? "changed" : "same",
      ratio: d.ratio,
      changed: d.changed,
      sizeDiffers: d.sizeDiffers,
    };
    if (changed) {
      const file = path.join(diffDir, e.name);
      Deno.writeFileSync(file, await encodePng(d.image));
      change.diff = path.join(path.basename(diffDir), e.name);
    }
    out[e.name] = change;
  }
  for (const e of Deno.readDirSync(baseline)) {
    if (!e.isFile || !e.name.endsWith(".png") || out[e.name]) continue;
    if (inScope(e.name)) out[e.name] = { name: e.name, status: "removed" };
  }
  return out;
}

function esc(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );
}

const GROUP_TITLES: Record<Group, string> = {
  pages: "Pages",
  window: "Window",
  popups: "Menus and panels",
};

/** One page with every capture, day and night side by side. */
export function renderReport(run: Run): string {
  const themes = [...new Set(run.shots.map((s) => s.theme))];
  const scales = [...new Set(run.shots.map((s) => s.scale))].sort();
  const changes = run.changes;
  const changedNames = Object.values(changes).filter((c) =>
    c.status === "changed"
  );
  const captured = run.shots.filter((s) => s.file);
  const failed = run.shots.filter((s) => !s.file || s.error);
  const withErrors = run.shots.filter((s) => s.huneErrors.length);

  const screens: Array<{ id: string; title: string; group: Group }> = [];
  for (const s of run.shots) {
    if (!screens.some((x) => x.id === s.screen)) {
      screens.push({ id: s.screen, title: s.title, group: s.group });
    }
  }

  const cell = (id: string, theme: string, scale: number): string => {
    const s = run.shots.find((x) =>
      x.screen === id && x.theme === theme && x.scale === scale
    );
    if (!s) return `<div class="cell empty">not run</div>`;
    if (!s.file) {
      return `<div class="cell empty">not captured<br><small>${
        esc(s.error ?? "")
      }</small></div>`;
    }
    const c = changes[shotName(s)];
    const mark = c?.status === "changed"
      ? ` changed" title="changed: ${
        ((c.ratio ?? 0) * 100).toFixed(2)
      } % of pixels`
      : c?.status === "new"
      ? ` isnew`
      : "";
    const errs = s.huneErrors.length
      ? `<div class="errs">${s.huneErrors.map(esc).join("<br>")}</div>`
      : "";
    const diff = c?.diff
      ? ` <a href="${esc(c.diff)}">diff (${
        ((c.ratio ?? 0) * 100).toFixed(2)
      } %)</a>`
      : "";
    return `<div class="cell${mark}"><a href="${
      esc(s.file)
    }"><img loading="lazy" src="${esc(s.file)}" alt="${
      esc(s.title)
    }, ${theme}, ${scale}x"></a><div class="cap">${theme}${diff}</div>${errs}</div>`;
  };

  const sections = (["pages", "window", "popups"] as Group[]).map((g) => {
    const list = screens.filter((s) => s.group === g);
    if (!list.length) return "";
    const rows = list.map((s) => {
      const shown = scales.map((scale) =>
        `<div class="scale"><div class="scale-name">${
          scale * 100
        } %</div><div class="pair">${
          themes.map((t) => cell(s.id, t, scale)).join("")
        }</div></div>`
      ).join("");
      return `<article id="${esc(s.id)}"><h3>${esc(s.title)} <code>${
        esc(s.id)
      }</code></h3><div class="scales">${shown}</div></article>`;
    }).join("");
    return `<section><h2>${GROUP_TITLES[g]}</h2>${rows}</section>`;
  }).join("");

  const uncovered = run.uncovered.length
    ? `<section><h2>Not captured by design</h2><ul>${
      run.uncovered.map((u) =>
        `<li><b>${esc(u.screen)}</b>: ${esc(u.why)}</li>`
      ).join("")
    }</ul></section>`
    : "";
  const failures = failed.length
    ? `<section><h2>Failed captures (${failed.length})</h2><ul>${
      failed.map((s) =>
        `<li><b>${esc(s.screen)}</b> (${s.theme}, ${s.scale}x): ${
          esc(s.error ?? "")
        }</li>`
      ).join("")
    }</ul></section>`
    : "";
  const base = run.baseline
    ? `<p class="${changedNames.length ? "bad" : "ok"}">Compared with <code>${
      esc(run.baseline)
    }</code>: ${changedNames.length} changed, ${
      Object.values(changes).filter((c) => c.status === "new").length
    } new, ${
      Object.values(changes).filter((c) => c.status === "removed").length
    } removed, ${
      Object.values(changes).filter((c) => c.status === "same").length
    } unchanged.${
      changedNames.length
        ? ` Changed: ${
          changedNames.map((c) =>
            `<a href="#${esc(c.name.replace(/-(day|night)-\d+x\.png$/, ""))}">${
              esc(c.name)
            }</a>`
          ).join(", ")
        }`
        : ""
    }</p>`
    : "";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Hune visual report</title>
<style>
  :root { color-scheme: light dark; font: 15px/1.45 system-ui, sans-serif; }
  body { margin: 0 auto; max-width: 1500px; padding: 24px; background: Canvas; color: CanvasText; }
  h1 { margin: 0 0 4px; } h2 { margin: 36px 0 8px; } h3 { margin: 0 0 8px; font-size: 15px; }
  code { font-size: 12px; opacity: .65; }
  .ok { color: #1a7f37; } .bad { color: #cf222e; font-weight: 600; }
  article { margin: 0 0 22px; padding-bottom: 14px; border-bottom: 1px solid #8884; }
  .scales { display: flex; gap: 20px; flex-wrap: wrap; }
  .scale-name { font-size: 12px; opacity: .6; margin-bottom: 2px; }
  .pair { display: flex; gap: 8px; }
  .cell { width: 360px; } .cell img { width: 100%; display: block; border: 2px solid #8883; border-radius: 6px; }
  .cell.changed img { border-color: #e5302a; box-shadow: 0 0 0 2px #e5302a55; }
  .cell.isnew img { border-color: #d29922; }
  .cell.empty { min-height: 60px; padding: 8px; border: 1px dashed #8886; border-radius: 6px; font-size: 13px; opacity: .8; }
  .cap { font-size: 12px; opacity: .7; } .errs { font-size: 12px; color: #cf222e; word-break: break-word; }
</style></head><body>
<h1>Hune visual report</h1>
<p>${esc(run.generated)}. ${captured.length} captures (${
    themes.join(" and ")
  }, ${
    scales.map((s) => `${s * 100} %`).join(" and ")
  }), ${failed.length} failed, ${withErrors.length} with console errors from Hune.</p>
${base}
${failures}
${sections}
${uncovered}
</body></html>
`;
}

// ---------------------------------------------------------------------------
// Local pages (the only sites the bench visits)

/** A fixed port (the address bar shows it: captures compare from run to run), any port when it is taken. */
function localServer(): Deno.HttpServer<Deno.NetAddr> {
  try {
    return serveLocal(47813);
  } catch {
    return serveLocal(0);
  }
}

function serveLocal(port: number): Deno.HttpServer<Deno.NetAddr> {
  const page = (title: string, body = "") =>
    `<!doctype html><meta charset="utf-8"><title>${title}</title>` +
    `<style>body{font:16px system-ui;margin:48px auto;max-width:640px;line-height:1.6}` +
    `a{color:#2a6fdb}</style><h1>${title}</h1>${body}`;
  return Deno.serve(
    { hostname: "127.0.0.1", port, onListen() {} },
    async (req) => {
      const p = new URL(req.url).pathname;
      // A page that answers late: the card while nothing is painted (#56).
      if (p === "/slow") {
        await new Promise((done) => {
          const timer = setTimeout(done, 40_000);
          req.signal.addEventListener("abort", () => {
            clearTimeout(timer);
            done(null);
          });
        });
      }
      const titles: Record<string, string> = {
        "/": "Local page",
        "/docs": "Docs",
        "/inbox": "Inbox",
        "/notes": "Notes",
        "/reading": "Reading list",
        "/recipes": "Recipes",
        "/slow": "Slow page",
      };
      const body = p === "/"
        ? `<p>Some text to read.</p><p><a id="link" href="/docs">A link to the docs</a></p><input id="field" placeholder="A field">`
        : "<p>Some text to read.</p>";
      return new Response(page(titles[p] ?? "Not found", body), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  );
}

/** Rejects when a step hangs (a page that never answers must not stop the bench). */
function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`no answer after ${ms} ms`)),
        ms,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------------------
// Screens

interface Ctx {
  m: Awaited<ReturnType<typeof start>>["m"];
  theme: string;
  scale: number;
  base: string;
  popups: boolean;
  /** Runs a script in the chrome context. */
  chrome: (script: string, args?: unknown[]) => Promise<unknown>;
  /** Opens a page in a new tab (content context) and waits until it is drawn. */
  open: (url: string, ready?: string) => Promise<void>;
  /** Script to run once the screen is set; the capture waits for it. */
  settle: number;
}

/**
 * What a screen must show to count as right. A screen of the `pages` group
 * is always checked for an error page, a dev-server address and an empty
 * page; `expect` adds what that screen needs. A failed expectation fails
 * the bench like a crash does (the capture is kept to look at).
 */
export interface Expect {
  /** Selector that must match in the page (content context). */
  selector?: string;
  /** Regular expression the matched element's text must satisfy. */
  text?: string;
  /** Regular expression the page's address must satisfy. */
  url?: string;
  /** Selector that must not match. */
  absent?: string;
  /** The screen is an error page on purpose. */
  errorPage?: boolean;
  /** No console error from Hune's own files while the screen is prepared. */
  consoleClean?: boolean;
}

/** Content-context script: "" when the page is as expected, else why not. */
export const EXPECT_SCRIPT = `
  const e = arguments[0];
  const why = [];
  const href = location.href;
  if (!e.errorPage && /^about:(neterror|certerror)/.test(href)) why.push("an error page: " + href);
  if (/(localhost|127\\.0\\.0\\.1):51\\d\\d/.test(href)) why.push("a dev-server address: " + href);
  if (e.url && !new RegExp(e.url).test(href)) why.push("address " + href + " does not match " + e.url);
  if (!(document.body ?? document.documentElement).childElementCount) why.push("an empty page");
  if (e.selector) {
    const el = document.querySelector(e.selector);
    if (!el) why.push("nothing matches " + e.selector);
    else {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) why.push(e.selector + " has no size");
      if (e.text && !new RegExp(e.text).test(el.textContent ?? "")) why.push(e.selector + " text does not match " + e.text);
    }
  }
  if (e.absent && document.querySelector(e.absent)) why.push("found " + e.absent);
  return why.join("; ");
`;

interface Screen {
  id: string;
  title: string;
  group: Group;
  prep: (c: Ctx) => Promise<void>;
  expect?: Expect;
}

const DRAWN = "return document.readyState === 'complete' && " +
  "(document.body ?? document.documentElement).childElementCount > 0;";

/** A library page with its lines drawn (or its empty note). */
const LISTED = "return document.readyState === 'complete' && " +
  "!!document.querySelector('.hp-head h1') && " +
  "!!document.querySelector('.drow, .row, .empty-note:not([hidden])');";

// The importer has found its browsers and drawn the detail of the first.
const IMPORT_DRAWN =
  "return document.querySelector('.imp-none, .imp-kinds') !== null;";

/**
 * A hand-made Zen profile (no real data: an empty places.sqlite and a short
 * extensions.json) so the importer's extension offer shows in the captures.
 * It is written in a temporary folder that replaces this session's AppData
 * and LocalAppData, never in the real ones (issue 57: the bench once
 * overwrote a real Zen profiles.ini).
 */
async function plantImportFixture(c: Ctx): Promise<void> {
  await c.chrome(
    `return (async () => {
     const base = PathUtils.join(PathUtils.tempDir, "hune-visual-appdata-" + Date.now());
     const root = PathUtils.join(base, "Roaming", "zen");
     const local = PathUtils.join(base, "Local");
     await IOUtils.makeDirectory(local, { createAncestors: true });
     for (const [key, dirPath] of [["AppData", PathUtils.join(base, "Roaming")], ["LocalAppData", local]]) {
       const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
       f.initWithPath(dirPath);
       try { Services.dirsvc.undefine(key); } catch (_) { /* not cached yet */ }
       Services.dirsvc.set(key, f);
     }
     const dir = PathUtils.join(root, "Profiles", "hand.fixture");
     await IOUtils.makeDirectory(dir, { createAncestors: true });
     await IOUtils.writeUTF8(PathUtils.join(root, "profiles.ini"),
       ["[Profile0]", "Name=Hand-made", "IsRelative=1", "Path=Profiles/hand.fixture", "Default=1", ""].join(String.fromCharCode(10)));
     await IOUtils.write(PathUtils.join(dir, "places.sqlite"), new Uint8Array());
     const addon = (id, name) => ({ id, type: "extension", location: "app-profile",
       defaultLocale: { name } });
     await IOUtils.writeJSON(PathUtils.join(dir, "extensions.json"), {
       schemaVersion: 36,
       addons: [
         addon("{446900e4-71c2-419f-a6a7-df9c091e268b}", "Password manager"),
         addon("addon@darkreader.org", "Dark mode for sites"),
         addon("sponsorblocker@ajay.app", "Skip video sponsors"),
       ],
     });
     })();`,
  );
}

const setPref = (c: Ctx, name: string, value: string | number | boolean) =>
  c.chrome(
    `const p = Services.prefs, [n, v] = arguments;
     if (typeof v === "boolean") p.setBoolPref(n, v);
     else if (typeof v === "number") p.setIntPref(n, v);
     else p.setStringPref(n, v);`,
    [name, value],
  );

const clearPref = (c: Ctx, name: string) =>
  c.chrome("Services.prefs.clearUserPref(arguments[0]);", [name]);

function pageScreen(
  id: string,
  title: string,
  url: string,
  ready = DRAWN,
  before?: (c: Ctx) => Promise<unknown>,
  expect?: Expect,
): Screen {
  return {
    id,
    title,
    group: "pages",
    expect,
    async prep(c) {
      await before?.(c);
      await c.open(url, ready);
    },
  };
}

/**
 * Handmade content for the library pages (history, bookmarks, passwords,
 * downloads), so the bench shows lines instead of empty states. Nothing is
 * read from a real profile; it is added once per bench profile.
 */
const seedLibrary = (c: Ctx) =>
  c.chrome(
    `return (async () => {
       const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
       const now = Date.now();
       const sites = [
         ["Why the dunes sing", "https://dunes.example/chant"],
         ["Test feedback of 5 December", "https://notes.example/feedback"],
         ["Roadmap for v1", "https://notes.example/roadmap"],
         ["Slow sourdough, the method", "https://bakery.example/sourdough"],
         ["Marine weather, northern coast", "https://weather.example/marine"],
         ["Tide times", "https://tides.example/times"],
         ["Customs path, map", "https://trails.example/customs"],
         ["Wind atlas, animated map", "https://winds.example/atlas"],
       ];
       await PlacesUtils.history.insertMany(sites.map(([title, url], i) => ({
         url, title, visits: [{ date: new Date(now - i * 47 * 60000 - (i > 4 ? 86400000 : 0)) }],
       })));
       const tints = ["#E0763A", "#4C8CC4", "#8C7BD6", "#6FA37F", "#C8728A", "#B8913E"];
       for (const [i, [, url]] of sites.entries()) {
         const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='" +
           tints[i % tints.length].replace("#", "%23") + "'/></svg>";
         try {
           await PlacesUtils.favicons.setFaviconForPage(
             Services.io.newURI(url),
             Services.io.newURI(new URL("/icon.svg", url).href),
             Services.io.newURI("data:image/svg+xml," + svg),
           );
         } catch (e) { console.error("[visual] favicon", e); }
       }
       const B = PlacesUtils.bookmarks;
       if (!(await B.search({ title: "Imported" })).length) {
         const folder = await B.insert({ parentGuid: B.unfiledGuid, type: B.TYPE_FOLDER, title: "Imported" });
         const folderIn = (parent, title) =>
           B.insert({ parentGuid: parent.guid, type: B.TYPE_FOLDER, title });
         const trips = await folderIn(folder, "Trips");
         const maps = await folderIn(trips, "Maps");
         const reading = await folderIn(folder, "Reading");
         const homes = [folder, folder, reading, reading, trips, trips, maps, maps];
         for (const [i, [title, url]] of sites.entries()) {
           await B.insert({ parentGuid: homes[i].guid, title, url });
         }
       }
       if (!(await Services.logins.getAllLogins()).length) {
         const mk = (origin, user, pass) => {
           const l = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
           l.init(origin, origin, null, user, pass, "", "");
           return l;
         };
         for (const [o, u, p] of [
           ["https://dunes.example", "ines@example.org", "one-long-passphrase-1"],
           ["https://mail.example", "toma@example.org", "another-passphrase-2"],
           ["https://bakery.example", "toma", "shared-passphrase-3"],
           ["https://trails.example", "toma.d", "shared-passphrase-3"],
         ]) await Services.logins.addLoginAsync(mk(o, u, p));
       }
       const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
       const list = await Downloads.getList(Downloads.ALL);
       if (!(await list.getAll()).length) {
         const dir = await Downloads.getPreferredDownloadsDirectory();
         for (const name of ["trail-map.pdf", "coast-photos.zip"]) {
           const d = await Downloads.createDownload({
             source: "http://127.0.0.1:9/" + name,
             target: PathUtils.join(dir, "hune-bench-" + name),
           });
           await list.add(d);
           try { await d.start(); } catch (_) {}
         }
       }
     })();`,
  );

/**
 * The sidebar of mock-up 01 with the bench's pages: three pinned sites, a
 * folder of two tabs, then loose tabs, the last one asleep, a page in the
 * card. `pinned` false leaves the pinned sites out (screens after these).
 */
async function sidebarMockup(c: Ctx, pinned = true): Promise<void> {
  await c.chrome(
    `const [base, pinned] = arguments;
     const add = (p) => gBrowser.addTrustedTab(base + p);
     if (pinned) for (const p of ["inbox", "notes", "recipes"]) gBrowser.pinTab(add(p));
     const a = add("docs"), b = add("notes");
     gBrowser.addTabGroup([a, b], { label: "Reading", color: "orange" });
     const page = add("docs");
     add("inbox");
     const old = add("recipes");
     gBrowser.selectedTab = page;
     setTimeout(() => gBrowser.discardBrowser(old, true), 1500);`,
    [c.base, pinned],
  );
  await sleep(2500);
}

/** Opens the layout menu as a right click on the sidebar would. */
async function openLayoutMenu(c: Ctx): Promise<void> {
  await c.chrome(
    `const s = document.getElementById("sidebar-container").getBoundingClientRect();
     document.getElementById("hune-layout-menu")
       .openPopupAtScreen(window.screenX + s.x + 150, window.screenY + s.y + 300, true);`,
  );
  await sleep(1200);
}

// The first launch window's steps (design/refonte/02-first-launch.html).
const WELCOME_STEPS = [
  "theme",
  "language",
  "import",
  "search",
  "adblock",
  "spaces",
];

/** Opens the settings and shows each section (ids read from the page). */
async function settingsSections(c: Ctx): Promise<string[]> {
  await c.open(
    "about:settings",
    "return document.querySelectorAll('#sections section').length > 0;",
  );
  await c.m.setContext("content");
  const ids = await c.m.executeScript(
    "return [...document.querySelectorAll('#sections section')].map(s => s.id);",
  ) as string[];
  return ids;
}

/**
 * Rows of the settings that sit below the fold of their section's first
 * screen: one more capture each, scrolled to the row (the row's search text
 * names it). Each section is its own page (hune://settings/<id>).
 */
const SETTINGS_ROWS: Array<[string, string]> = [
  ["general-profile", "profile folder"],
  ["search-palette", "palette finds history"],
  ["tabs-memory", "sleep when memory passes"],
  ["tabs-links", "links that ask for a new window"],
  ["tabs-backup", "backup of tabs and spaces"],
];

/** Screen id, title, the space's icon and its theme, as kept in its look (hune-space-theme). */
const SPACE_THEMES: Array<[string, string, string, Record<string, unknown>]> = [
  ["space-theme-gradient", "Space theme, apricot gradient", "home", {
    fill: "gradient",
    c1: "apricot",
    c2: "#F1B48E/#150F1A",
    angle: 135,
    blur: 24,
    transparency: 16,
    glow: true,
    follow: true,
  }],
  ["space-theme-plain", "Space theme, plain sage", "briefcase", {
    fill: "plain",
    c1: "sage",
    c2: "sage",
    angle: 180,
    blur: 16,
    transparency: 10,
    glow: true,
    follow: true,
  }],
  ["space-theme-rose", "Space theme, rose to lavender", "book", {
    fill: "gradient",
    c1: "rose",
    c2: "lavender",
    angle: 200,
    blur: 32,
    transparency: 22,
    glow: true,
    follow: true,
  }],
];

/**
 * Gives the current space a theme and an icon, then opens the theme panel
 * on it (window event of hune-space-theme; the panel names its space).
 */
async function openSpaceTheme(
  c: Ctx,
  icon: string,
  theme: Record<string, unknown>,
): Promise<void> {
  const panelSpace = () =>
    c.chrome(
      `return document.getElementById("hune-space-theme")?.dataset.space ?? "";`,
    ) as Promise<string>;
  await c.chrome(
    `window.dispatchEvent(new CustomEvent("hune-space-theme-open"));`,
  );
  const id = await poll(panelSpace, Boolean, 8);
  await c.chrome(
    `const [id, icon, theme] = arguments;
     document.querySelector("#hune-space-theme .hst-head button")?.click();
     const p = Services.prefs;
     const looks = JSON.parse(p.getStringPref("hune.spaces.looks", "{}"));
     looks[id] = { icon, color: looks[id]?.color ?? "dusk", purpose: "other", theme };
     p.setStringPref("hune.spaces.looks", JSON.stringify(looks));
     window.dispatchEvent(new CustomEvent("hune-space-theme-open"));`,
    [id, icon, theme],
  );
  await poll(panelSpace, Boolean, 8);
  await sleep(600);
}

/** Sections of the component sheet (ids in hune-test.html). */
const HUNE_TEST_SECTIONS: Array<[string, string]> = [
  ["colours", "base colours and tints"],
  ["surfaces", "interface and space colours"],
  ["shapes", "radii, shadows, heights"],
  ["type", "type"],
  ["buttons", "buttons"],
  ["controls", "fields and controls"],
  ["lists", "header and lists"],
  ["dense", "dense lists"],
  ["menus", "menus and dialog"],
  ["cards", "cards"],
];

/**
 * Downloads in every state, set by hand on Download objects that are never
 * started (the page reads their fields): running, paused, blocked, done.
 * Nothing is fetched and nothing is written on disk.
 */
const seedDownloadStates = (c: Ctx) =>
  c.chrome(
    `return (async () => {
       const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
       const list = await Downloads.getList(Downloads.ALL);
       for (const d of await list.getAll()) await list.remove(d);
       const dir = await Downloads.getPreferredDownloadsDirectory();
       const MB = 1024 * 1024;
       const make = async (name, url, fields) => {
         const d = await Downloads.createDownload({
           source: url,
           target: PathUtils.join(dir, "hune-bench-" + name),
         });
         Object.assign(d, fields);
         await list.add(d);
       };
       await make("coast-photos.zip", "https://photos.example/coast-photos.zip",
         { hasProgress: true, totalBytes: 180 * MB, currentBytes: 74 * MB, speed: 6 * MB, stopped: false });
       await make("wind-atlas-data.csv", "https://winds.example/wind-atlas-data.csv",
         { hasProgress: true, totalBytes: 40 * MB, currentBytes: 12 * MB, stopped: true });
       await make("free-pdf-converter.exe", "https://downloads.example/free-pdf-converter.exe",
         { stopped: true, error: { becauseBlockedByReputationCheck: true, reputationCheckVerdict: "PotentiallyUnwanted" } });
       await make("trail-map.pdf", "https://trails.example/trail-map.pdf",
         { hasProgress: true, totalBytes: 3 * MB, currentBytes: 3 * MB, stopped: true, succeeded: true });
     })();`,
  );

/**
 * A hand-made extension (a few lines of manifest, no permission) loaded as
 * a temporary add-on, so the extensions page lists an installed one.
 */
const installBenchExtension = (c: Ctx) =>
  c.chrome(
    `return (async () => {
       const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
       if ((await AddonManager.getAddonByID("bench@hune.example"))) return;
       const dir = PathUtils.join(PathUtils.tempDir, "hune-bench-extension");
       await IOUtils.makeDirectory(dir, { ignoreExisting: true });
       await IOUtils.writeUTF8(PathUtils.join(dir, "manifest.json"), JSON.stringify({
         manifest_version: 2,
         name: "Bench extension",
         version: "1.0",
         description: "Made by hand for the visual bench: it does nothing.",
         browser_specific_settings: { gecko: { id: "bench@hune.example" } },
       }));
       const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
       file.initWithPath(dir);
       await AddonManager.installTemporaryAddon(file);
     })();`,
  );

const POPUP_WHY =
  "a headless window capture draws no popup; needs --popups on a machine with a screen (the Windows CI)";

const SCREENS: Screen[] = [
  // --- pages -------------------------------------------------------------
  ...(["dunes", "colour", "gradient", "photos"] as const).map((bg) =>
    pageScreen(
      `newtab-${bg}`,
      `New tab, ${bg} background`,
      "about:newtab",
      DRAWN,
      (c) => setPref(c, "hune.newtab.background", bg),
      {
        selector: "body.newtab main.home",
        url: "^about:newtab",
        consoleClean: true,
      },
    )
  ),
  ...WELCOME_STEPS.map((s) =>
    pageScreen(
      `welcome-${s}`,
      `Welcome, step "${s}"`,
      `about:welcome?step=${s}`,
      s === "import" ? IMPORT_DRAWN : DRAWN,
    )
  ),
  pageScreen("history", "History", "about:history", LISTED, seedLibrary, {
    selector: ".hp-head h1",
  }),
  pageScreen("bookmarks", "Bookmarks", "about:bookmarks", LISTED, seedLibrary, {
    selector: ".hp-head h1",
  }),
  pageScreen("memory", "Memory (hune://memory)", "about:usage"),
  pageScreen("config", "hune://config", "about:config"),
  pageScreen(
    "error-cert",
    "Error page, certificate",
    "about:certerror?e=nssBadCert&u=https%3A//expired.example.org/&c=UTF-8&d=%20",
    DRAWN,
    undefined,
    { errorPage: true },
  ),
  pageScreen(
    "error-network",
    "Error page, network",
    "about:neterror?e=dnsNotFound&u=https%3A//no-such-host.invalid/&c=UTF-8&d=%20",
    DRAWN,
    undefined,
    { errorPage: true },
  ),
  pageScreen(
    "passwords",
    "Passwords (about:logins)",
    "about:logins",
    LISTED,
    seedLibrary,
  ),
  pageScreen(
    "downloads-page",
    "Downloads page",
    "about:downloads",
    LISTED,
    seedLibrary,
  ),
  pageScreen("addons", "Extensions (about:addons)", "about:addons"),
  pageScreen(
    "preferences",
    "about:preferences (Hune's settings)",
    "about:preferences",
  ),
  ...HUNE_TEST_SECTIONS.map(([id, title]) => ({
    id: `hune-test-${id}`,
    title: `Components, ${title} (hune://test)`,
    group: "pages" as const,
    async prep(c: Ctx) {
      await c.open("about:hune-test");
      await c.m.setContext("content");
      await c.m.executeScript(
        "document.getElementById(arguments[0]).scrollIntoView({ block: 'start' });",
        [id],
      );
      await sleep(500);
      await c.m.setContext("chrome");
    },
  })),
  {
    id: "history-select",
    title: "History with lines selected",
    group: "pages",
    async prep(c) {
      await seedLibrary(c);
      await c.open("about:history", LISTED);
      await c.m.setContext("content");
      await c.m.executeScript(
        `const rows = [...document.querySelectorAll(".drow")];
         rows[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
         rows[3]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));`,
      );
      await sleep(500);
      await c.m.setContext("chrome");
    },
  },
  {
    id: "passwords-detail",
    title: "Passwords, a login open (a reused one)",
    group: "pages",
    async prep(c) {
      await seedLibrary(c);
      await c.open("about:logins", LISTED);
      await c.m.setContext("content");
      await c.m.executeScript(
        `const rows = [...document.querySelectorAll("#list .row, .row[role=option]")];
         (rows.find((r) => r.querySelector(".tag.warn")) ?? rows[0])?.click();`,
      );
      await sleep(600);
      await c.m.setContext("chrome");
    },
  },
  ...([
    [
      "passwords-signed-in",
      "Passwords, Windows sign-in accepted, password shown",
      "allow",
    ],
    ["passwords-refused", "Passwords, Windows sign-in refused", "deny"],
  ] as const).map(([id, title, stub]) => ({
    id,
    title,
    group: "pages" as const,
    async prep(c: Ctx) {
      // hune.test.reauth stands in for the Windows prompt (test builds only).
      await setPref(c, "hune.test.reauth", stub);
      await seedLibrary(c);
      await c.open("about:logins", LISTED);
      await c.m.setContext("content");
      await c.m.executeScript(
        `const rows = [...document.querySelectorAll("#list .row, .row[role=option]")];
         (rows.find((r) => r.querySelector(".tag.warn")) ?? rows[0])?.click();`,
      );
      await sleep(600);
      await c.m.executeScript(
        `document.querySelectorAll("#detail .kv")[1]?.querySelector(".field .ib")?.click();`,
      );
      await sleep(900);
      await c.m.setContext("chrome");
    },
  })),
  {
    id: "downloads-states",
    title: "Downloads: in progress, paused, blocked, done",
    group: "pages",
    async prep(c) {
      await seedDownloadStates(c);
      await c.open("about:downloads", LISTED);
      await sleep(600);
    },
  },
  {
    id: "extensions-installed",
    title: "Extensions with a hand-made extension installed",
    group: "pages",
    async prep(c) {
      await installBenchExtension(c);
      await c.open("about:addons");
      await sleep(800);
    },
  },

  // --- window ------------------------------------------------------------
  {
    id: "window-new",
    title: "Window on a new tab",
    group: "window",
    prep: (c) => c.open("about:newtab", DRAWN),
  },
  {
    id: "sidebar-tabs",
    title: "Tabs in the sidebar",
    group: "window",
    async prep(c) {
      for (const p of ["docs", "inbox", "notes", "reading", "recipes"]) {
        await c.chrome(
          "gBrowser.addTrustedTab(arguments[0] + arguments[1]);",
          [c.base, p],
        );
      }
      await c.chrome("gBrowser.selectedTab = gBrowser.tabs[2];");
      await sleep(2500);
    },
  },
  {
    id: "sidebar-pinned",
    title: "Pinned tabs",
    group: "window",
    async prep(c) {
      await c.chrome(
        `for (const p of ["docs", "inbox"]) gBrowser.pinTab(gBrowser.addTrustedTab(arguments[0] + p));`,
        [c.base],
      );
      await sleep(2500);
    },
  },
  {
    id: "sidebar-sleeping",
    title: "A sleeping tab",
    group: "window",
    async prep(c) {
      await c.chrome(
        `for (const p of ["docs", "notes"]) gBrowser.addTrustedTab(arguments[0] + p);`,
        [c.base],
      );
      await sleep(2500);
      await c.chrome(
        "gBrowser.discardBrowser(gBrowser.tabs[gBrowser.tabs.length - 1], true);",
      );
    },
  },
  {
    id: "folder",
    title: "A folder of tabs",
    group: "window",
    async prep(c) {
      await c.chrome(
        `const a = gBrowser.addTrustedTab(arguments[0] + "docs");
         const b = gBrowser.addTrustedTab(arguments[0] + "notes");
         gBrowser.addTabGroup([a, b], { label: "Reading", color: "orange" });
         gBrowser.addTrustedTab(arguments[0] + "inbox");`,
        [c.base],
      );
      await sleep(2500);
    },
  },
  {
    id: "folder-folded",
    title: "A folded folder",
    group: "window",
    async prep(c) {
      await c.chrome(
        `const a = gBrowser.addTrustedTab(arguments[0] + "docs");
         const b = gBrowser.addTrustedTab(arguments[0] + "notes");
         const g = gBrowser.addTabGroup([a, b], { label: "Reading", color: "orange" });
         g.collapsed = true;`,
        [c.base],
      );
      await sleep(2500);
    },
  },
  ...(["full", "top", "left"] as const).map((mode): Screen => ({
    id: `compact-${mode}`,
    title: `Compact mode, ${mode}`,
    group: "window",
    async prep(c) {
      await c.open(`${c.base}docs`);
      await setPref(c, "hune.compact.mode", mode);
      await setPref(c, "hune.compact.enabled", true);
      await sleep(1500);
    },
  })),
  {
    id: "split-view",
    title: "Split view",
    group: "window",
    async prep(c) {
      await c.chrome(
        `const a = gBrowser.addTrustedTab(arguments[0] + "docs");
         const b = gBrowser.addTrustedTab(arguments[0] + "notes");
         gBrowser.selectedTab = a;
         gBrowser.addTabSplitView([a, b]);`,
        [c.base],
      );
      await sleep(2500);
    },
  },
  {
    id: "glance",
    title: "Glance",
    group: "window",
    async prep(c) {
      await c.open(c.base);
      await c.chrome(
        `window.dispatchEvent(new CustomEvent("HuneGlance", { detail: {
           url: arguments[0] + "docs", from: gBrowser.selectedBrowser,
           principal: gBrowser.selectedBrowser.contentPrincipal } }));`,
        [c.base],
      );
      await sleep(2500);
    },
  },
  {
    id: "palette",
    title: "Command palette (Ctrl+K)",
    group: "window",
    async prep(c) {
      await c.open(c.base);
      await c.chrome(`document.getElementById("key_search").doCommand();`);
      await poll(
        () =>
          c.chrome(
            `return !!document.getElementById("command-palette-overlay");`,
          ),
        Boolean,
        8,
      );
    },
  },
  {
    id: "bookmarks-bar",
    title: "Bookmarks bar",
    group: "window",
    async prep(c) {
      await c.open(c.base);
      await c.chrome(
        `return (async () => {
           const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
           for (const [t, p] of [["Docs", "docs"], ["Inbox", "inbox"], ["Notes", "notes"], ["Recipes", "recipes"]]) {
             await PlacesUtils.bookmarks.insert({
               parentGuid: PlacesUtils.bookmarks.toolbarGuid, title: t, url: arguments[0] + p });
           }
           CustomizableUI.setToolbarVisibility("PersonalToolbar", true);
         })();`,
        [c.base],
      );
      await sleep(2000);
    },
  },
  {
    id: "find-bar",
    title: "Find bar",
    group: "window",
    async prep(c) {
      await c.open(c.base);
      await c.chrome(
        `return (async () => { const bar = await gBrowser.getFindBar();
           bar.onFindCommand(); bar._findField.value = "text"; })();`,
      );
      await sleep(1000);
    },
  },
  {
    id: "update-dot",
    title: "Update ready (dot on the main menu)",
    group: "window",
    async prep(c) {
      await c.open("about:newtab", DRAWN);
      await c.chrome(
        `document.getElementById("PanelUI-menu-button")?.toggleAttribute("hune-update", true);`,
      );
      await sleep(800);
    },
  },

  // Redesign T2 (design/refonte/shots/01-main-window-*): the sidebar as the
  // mock-up draws it, on the right, compact with the sidebar peeking, the
  // address in the sidebar.
  {
    id: "sidebar-mockup",
    title: "Sidebar: new tab, pinned sites, a folder, tabs, space bar",
    group: "window",
    prep: (c) => sidebarMockup(c),
  },
  {
    id: "sidebar-right",
    title: "Sidebar on the right",
    group: "window",
    async prep(c) {
      await setPref(c, "sidebar.position_start", false);
      await sidebarMockup(c);
    },
  },
  {
    id: "compact-peek",
    title: "Compact mode, the sidebar peeking over the page",
    group: "window",
    async prep(c) {
      await sidebarMockup(c);
      await setPref(c, "hune.compact.mode", "left");
      await setPref(c, "hune.compact.enabled", true);
      await sleep(800);
      await c.chrome(
        `document.documentElement.setAttribute("hune-sidebar-peek", "");`,
      );
      await sleep(800);
    },
  },
  {
    id: "address-side",
    title: "Address in the sidebar",
    group: "window",
    async prep(c) {
      await setPref(c, "hune.urlbar.position", "sidebar");
      await sidebarMockup(c);
    },
  },
  {
    id: "address-side-hidden",
    title: "Address in the sidebar, top bar hidden",
    group: "window",
    async prep(c) {
      await setPref(c, "hune.urlbar.position", "sidebar");
      await setPref(c, "hune.topbar.mode", "hidden");
      await sidebarMockup(c);
    },
  },

  {
    id: "address-side-reduced",
    title: "Address in the sidebar, reduced top bar",
    group: "window",
    async prep(c) {
      await setPref(c, "hune.urlbar.position", "sidebar");
      await setPref(c, "hune.topbar.mode", "reduced");
      await sidebarMockup(c);
    },
  },
  {
    id: "compact-hidden",
    title: "Compact mode, sidebar and top bar hidden",
    group: "window",
    async prep(c) {
      await sidebarMockup(c);
      await setPref(c, "hune.compact.mode", "left");
      await setPref(c, "hune.compact.enabled", true);
      await sleep(1000);
    },
  },

  // Last of the window: spaces change the switcher for the screens after.
  {
    id: "spaces",
    title: "Space switcher, three spaces",
    group: "window",
    async prep(c) {
      await c.chrome(
        `window.dispatchEvent(new CustomEvent("hune-spaces-setup",
           { detail: JSON.stringify(["Work", "Home", "Study"]) }));`,
      );
      await sleep(2500);
    },
  },
  {
    id: "spaces-tip",
    title: "Space bar: a dot's name and shortcut (hover)",
    group: "window",
    async prep(c) {
      await sidebarMockup(c, false);
      await c.chrome(
        `document.querySelectorAll(".hune-spaces-dot")[1]?.setAttribute("data-tip-shown", "");`,
      );
      await sleep(500);
    },
  },
  {
    id: "spaces-icons",
    title: "Space bar with icons instead of dots",
    group: "window",
    async prep(c) {
      await setPref(c, "hune.spaces.icons", true);
      await sidebarMockup(c, false);
    },
  },
  {
    id: "space-edit",
    title: "Edit space card (space menu, Rename and edit)",
    group: "window",
    async prep(c) {
      // Renaming lives in the space's menu since T2 (no double click).
      await c.chrome(
        `document.getElementById("hune-spaces-menu")?.dispatchEvent(
           new Event("popupshowing"));
         document.getElementById("hune-spaces-edit")?.doCommand();`,
      );
      await poll(
        () => c.chrome(`return !!document.getElementById("hune-space-card");`),
        Boolean,
        8,
      );
    },
  },
  {
    id: "space-new",
    title: "New space card",
    group: "window",
    async prep(c) {
      await c.chrome(
        `document.querySelector(".hune-spaces-add")?.click();`,
      );
      await poll(
        () => c.chrome(`return !!document.getElementById("hune-space-card");`),
        Boolean,
        8,
      );
    },
  },
  // The space theme panel, in the three states of design/refonte/
  // 07-space-theme.html (redesign T12), then the loading card (#56).
  ...SPACE_THEMES.map(([id, title, icon, theme]) => ({
    id,
    title,
    group: "window" as const,
    async prep(c: Ctx) {
      await openSpaceTheme(c, icon, theme);
    },
  })),
  {
    id: "loading",
    title: "A page still loading: the space's background and the gust line",
    group: "window",
    async prep(c) {
      await openSpaceTheme(c, "home", SPACE_THEMES[0][3]);
      await c.chrome(
        `document.querySelector("#hune-space-theme .hst-head button")?.click();
         gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0] + "slow");`,
        [c.base],
      );
      await sleep(2500);
    },
  },
  {
    id: "memory-spaces",
    title: "Memory page with three spaces and their tabs",
    group: "window",
    async prep(c) {
      await c.chrome(
        `window.dispatchEvent(new CustomEvent("hune-spaces-setup",
           { detail: JSON.stringify(["Work", "Home", "Study"]) }));`,
      );
      await sleep(2000);
      await c.chrome(
        `const store = JSON.parse(Services.prefs.getStringPref("hune.workspaces.v4.store", "{}"));
         const ids = store.order ?? [];
         ["docs", "inbox", "notes", "reading", "recipes", "docs"].forEach((p, i) => {
           const tab = gBrowser.addTrustedTab(arguments[0] + p);
           if (ids.length) tab.setAttribute("floorpWorkspaceId", ids[i % ids.length]);
         });`,
        [c.base],
      );
      await sleep(2500);
      await c.chrome(
        `gBrowser.selectedTab = gBrowser.addTrustedTab("about:usage");`,
      );
      await c.m.setContext("content");
      await poll(
        () => within(5000, c.m.executeScript(DRAWN)),
        Boolean,
        20,
      ).catch(() => {});
      await sleep(2500);
      await c.m.setContext("chrome");
    },
  },
  // --- popups (a real window and a screen) ------------------------------------
  {
    id: "menu-main",
    title: "Main menu",
    group: "popups",
    async prep(c) {
      await c.chrome(`PanelUI.show();`);
      await sleep(1500);
    },
  },
  {
    id: "menu-main-update",
    title: "Main menu with an update ready",
    group: "popups",
    async prep(c) {
      await c.chrome(
        `document.getElementById("PanelUI-menu-button")?.toggleAttribute("hune-update", true);
         PanelUI.show();`,
      );
      await sleep(1500);
    },
  },
  {
    id: "menu-main-history",
    title: "Main menu, History submenu",
    group: "popups",
    async prep(c) {
      await seedLibrary(c);
      await c.chrome(`PanelUI.show();`);
      await sleep(1500);
      await c.chrome(
        `PanelUI.showSubView("hune-appmenu-historyView",
           document.getElementById("hune-appmenu-history"));`,
      );
      await sleep(1500);
    },
  },
  {
    id: "menu-tab",
    title: "Tab context menu",
    group: "popups",
    async prep(c) {
      // Firefox loads the menu's strings on the first pointer over the tabs
      // (Tabbrowser, tabContextFTLInserter): without it, empty rows.
      await c.chrome("gBrowser.translateTabContextMenu();");
      await sleep(500);
      await c.chrome(
        `document.getElementById("tabContextMenu")
           .openPopup(gBrowser.selectedTab, "after_start", 0, 0, true);`,
      );
      await sleep(1200);
    },
  },
  {
    id: "menu-page",
    title: "Page context menu",
    group: "popups",
    async prep(c) {
      await c.open(c.base);
      await c.chrome(
        `const b = gBrowser.selectedBrowser.getBoundingClientRect();
         document.getElementById("contentAreaContextMenu")
           .openPopupAtScreen(window.screenX + b.x + 200, window.screenY + b.y + 200, true);`,
      );
      await sleep(1200);
    },
  },
  {
    id: "menu-spaces",
    title: "Space menu",
    group: "popups",
    async prep(c) {
      await c.chrome(
        `const n = document.querySelector(".hune-spaces-name");
         n?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true,
           screenX: window.screenX + 120, screenY: window.screenY + 860 }));`,
      );
      await sleep(1200);
    },
  },
  {
    id: "menu-layout",
    title: "Layout menu (right click on the sidebar)",
    group: "popups",
    async prep(c) {
      await sidebarMockup(c, false);
      await openLayoutMenu(c);
    },
  },
  {
    id: "menu-layout-address-side",
    title: "Layout menu, address in the sidebar (top bar row)",
    group: "popups",
    async prep(c) {
      await setPref(c, "hune.urlbar.position", "sidebar");
      await setPref(c, "hune.topbar.mode", "reduced");
      await sidebarMockup(c, false);
      await openLayoutMenu(c);
    },
  },
  {
    id: "panel-downloads",
    title: "Downloads panel",
    group: "popups",
    async prep(c) {
      await c.chrome(`DownloadsPanel.showPanel();`);
      await sleep(1500);
    },
  },
  {
    id: "panel-urlbar",
    title: "Address bar results",
    group: "popups",
    async prep(c) {
      await c.chrome(
        // startQuery on a value set by script opened no results (run
        // 47528573508); search() types the word and opens them.
        `gURLBar.focus(); gURLBar.search("doc");`,
      );
      await sleep(1500);
    },
  },
  {
    id: "panel-ctrl-tab",
    title: "Ctrl+Tab switcher",
    group: "popups",
    async prep(c) {
      await c.chrome(
        `for (const p of ["docs", "inbox"]) gBrowser.addTrustedTab(arguments[0] + p);
         ctrlTab.open();`,
        [c.base],
      );
      await sleep(1500);
    },
  },
];

/** Screens that cannot be captured by this bench, whatever the machine. */
export const NOT_COVERED: Uncovered[] = [
  {
    screen: "uBlock Origin popup, installed and not installed",
    why:
      "uBlock Origin comes from addons.mozilla.org: a bench with no network has no copy of it, and an extension popup has no hook to open it by script",
  },
  {
    screen: "Link context menu",
    why:
      "a trusted right click on a link needs the OS pointer; the page and tab menus are captured instead",
  },
  {
    screen: "Ctrl+Tab held down",
    why:
      "the switcher opens by script (panel-ctrl-tab) but its preview of every tab depends on a held key",
  },
  {
    screen: "New tab with a photo from the pack or a custom picture",
    why:
      "the photo pack is downloaded on demand and a custom picture is the user's file: the new tab with a photo background shows what the bench has (nothing before the pack is fetched)",
  },
  {
    screen: "Default browser reminder",
    why:
      "shown on the 3rd launch of a copy registered by the installer only: captured when the build is the installed copy, listed as not captured otherwise",
  },
  {
    screen: "Welcome tour animations and hover or focus states",
    why: "one still capture per step",
  },
];

// ---------------------------------------------------------------------------
// Capture

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The part of the screen that is the Hune window (menus open inside it),
 * never the whole desktop: the rectangle is clamped to the screen.
 */
function osScreenshot(file: string, r: Rect): Promise<boolean> {
  const script = `
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $v = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $w = New-Object System.Drawing.Rectangle ${Math.round(r.x)}, ${
    Math.round(r.y)
  }, ${Math.round(r.width)}, ${Math.round(r.height)}
    $c = [System.Drawing.Rectangle]::Intersect($w, $v)
    if ($c.Width -lt 100 -or $c.Height -lt 100) { exit 2 }
    $bmp = New-Object System.Drawing.Bitmap $c.Width, $c.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($c.Left, $c.Top, 0, 0, $bmp.Size)
    $bmp.Save('${
    file.replaceAll("'", "''")
  }', [System.Drawing.Imaging.ImageFormat]::Png)`;
  return new Deno.Command("powershell", {
    args: ["-NoProfile", "-NonInteractive", "-Command", script],
    stdout: "null",
    stderr: "null",
  }).output().then((o) => o.success);
}

/**
 * Body of the script that hides the names of the computer's browser
 * profiles in the importer (`.hune-import`, whatever the language) and
 * returns what it saw. Tested in visual_test.ts with a fake document.
 */
export const MASK_SCRIPT = `
  const box = document.querySelector(".hune-import");
  if (!box) return { importer: false, left: [] };
  let n = 0;
  for (const o of box.querySelectorAll(".imp-profile select option")) {
    o.textContent = "Profile " + (++n);
  }
  const left = [...box.querySelectorAll(".imp-profile select option")]
    .map((o) => o.textContent).filter((t) => !/^Profile \\d+$/.test(t));
  return { importer: true, masked: n, left };
`;

/**
 * Hides the profile names before a capture. Throws when the script cannot
 * run or leaves a name: a capture of the importer must never go out
 * unmasked.
 */
async function maskProfiles(c: Ctx): Promise<void> {
  // Only the importer's pages (the welcome tour and the settings) can show
  // a profile name: on any other page, and on the menu captures where a
  // popup holds the page's context, there is nothing to mask.
  try {
    const spec = await c.chrome(
      "return gBrowser.selectedBrowser.currentURI.spec;",
    ) as string;
    if (!/^(about:(welcome|settings)|hune:\/\/settings)/.test(spec)) return;
  } catch { /* unknown page: mask as before */ }
  try {
    // A popup can take the page's browsing context for a moment (the menu
    // captures on the CI): try again before giving up. Names left behind
    // are never retried.
    let r: { importer: boolean; left: string[] } | undefined;
    for (let attempt = 1;; attempt++) {
      try {
        await c.m.setContext("content");
        r = await within(5000, c.m.executeScript(MASK_SCRIPT)) as {
          importer: boolean;
          left: string[];
        };
        break;
      } catch (e) {
        if (attempt >= 4 || !/no such window|discarded/i.test(String(e))) {
          throw e;
        }
        await c.m.setContext("chrome");
        await sleep(700);
      }
    }
    if (r?.left?.length) {
      throw new Error("profile names left in the importer");
    }
  } catch (e) {
    await c.m.setContext("chrome");
    throw new Error(
      `the importer could not be masked, no capture taken (${
        e instanceof Error ? e.message : e
      })`,
    );
  }
  await c.m.setContext("chrome");
}

async function closeOverlays(c: Ctx): Promise<void> {
  await c.chrome(
    `for (const id of ["tabContextMenu", "contentAreaContextMenu", "hune-spaces-menu", "hune-layout-menu"]) {
       try { document.getElementById(id)?.hidePopup(); } catch {}
     }
     try { PanelUI.hide(); } catch {}
     try { DownloadsPanel.hidePanel(); } catch {}
     try { gURLBar.view.close(); gURLBar.blur(); } catch {}
     try { ctrlTab.panel?.hidePopup(); } catch {}
     const card = document.getElementById("hune-space-card");
     card?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
     card?.remove();
     document.querySelector("#hune-space-theme .hst-head button")?.click();
     document.getElementById("hune-glance-layer")?.dispatchEvent(new MouseEvent("mousedown"));
     if (document.getElementById("command-palette-overlay")) {
       window.dispatchEvent(new Event("floorp-command-palette-toggle"));
     }
     try { gBrowser.activeSplitView?.unsplitTabs(); } catch {}
     gBrowser.selectedBrowser.fixupAndLoadURIString("about:newtab", {
       triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
     document.getElementById("PanelUI-menu-button")?.removeAttribute("hune-update");
     try { gBrowser.getFindBar?.().then((b) => b.close()); } catch {}
     for (const t of [...gBrowser.tabs]) if (t.pinned) gBrowser.unpinTab(t);
     document.documentElement.removeAttribute("hune-sidebar-peek");
     try { CustomizableUI.setToolbarVisibility("PersonalToolbar", false); } catch {}
     for (const d of document.querySelectorAll("[data-tip-shown]")) d.removeAttribute("data-tip-shown");`,
  ).catch(() => {});
  await setPref(c, "hune.compact.enabled", false).catch(() => {});
  await clearPref(c, "hune.compact.mode").catch(() => {});
  for (
    const p of [
      "sidebar.position_start",
      "hune.urlbar.position",
      "hune.topbar.mode",
      "hune.spaces.icons",
      "hune.test.reauth",
    ]
  ) {
    await clearPref(c, p).catch(() => {});
  }
  await clearPref(c, "hune.newtab.background").catch(() => {});
  try {
    await closeOtherTabs(c.m);
  } catch { /* the next screen opens its own tab */ }
  await c.m.setContext("chrome");
  await sleep(300);
}

/** Why the screen is not what it should be ("" when it is). */
async function checkExpect(c: Ctx, screen: Screen): Promise<string> {
  if (screen.group !== "pages" && !screen.expect) return "";
  try {
    await c.m.setContext("content");
    return String(
      await c.m.executeScript(EXPECT_SCRIPT, [screen.expect ?? {}]),
    );
  } catch (e) {
    return `could not read the page: ${e}`;
  } finally {
    await c.m.setContext("chrome");
  }
}

async function capture(
  out: string,
  c: Ctx,
  screen: Screen,
  name: string,
  popupMode: boolean,
): Promise<Pick<Shot, "file" | "error" | "huneErrors" | "otherErrors">> {
  const since = await c.chrome("return Date.now();") as number;
  const file = path.join("shots", name);
  let error: string | undefined;
  let problem = "";
  let shot = false;
  try {
    await within(90_000, screen.prep(c));
    await c.m.setContext("chrome");
    // A capture waits for the tabs still loading (up to 20 s). A page
    // still "Waiting for 127.0.0.1" after that never got its content
    // process (issue #49, JOURNAL.md 2026-12-05 "final runs").
    const busy = () =>
      c.chrome(
        "return gBrowser.tabs.some((t) => t.hasAttribute('busy'));",
      ) as Promise<boolean>;
    // The loading screen is a page that is meant to stay loading.
    if (screen.id !== "loading" && await poll(busy, (b) => !b, 20)) {
      // Still waiting for its content process: one reload, logged.
      console.log(`[visual] ${name}: reload (page still waiting)`);
      await c.chrome("gBrowser.reload();");
      await poll(busy, (b) => !b, 20);
    }
    await sleep(c.settle);
    problem = await checkExpect(c, screen);
    await maskProfiles(c);
    if (popupMode) {
      const rect = await c.m.send("WebDriver:GetWindowRect") as Rect;
      if (!await osScreenshot(path.join(out, file), rect)) {
        throw new Error("the screen capture failed");
      }
    } else {
      await Deno.writeFile(
        path.join(out, file),
        await c.m.takeScreenshot({ full: false }),
      );
    }
    shot = true;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const errors = await consoleErrors(c.m, since).catch(() => []);
  const hune = errors.filter((e) =>
    /chrome:\/\/hune|resource:\/\/hune-|hune-(theme|spaces|pages|mods|glance|layout)|\/hune\/chrome\/|\[hune/i
      .test(`${e.source} ${e.message}`)
  );
  if (!problem && screen.expect?.consoleClean && hune.length) {
    problem = `console error from Hune: ${hune[0].message}`;
  }
  if (problem && !error) error = `expected: ${problem}`;
  return {
    file: shot ? file : "",
    ...(error ? { error } : {}),
    huneErrors: hune.map((e) => `${e.message} (${e.source})`),
    otherErrors: errors.filter((e) => !hune.includes(e)).slice(0, 5).map((e) =>
      `${e.message} (${e.source})`
    ),
  };
}

async function runSession(
  bin: string,
  out: string,
  theme: string,
  scale: number,
  groups: Group[],
  base: string,
  popupMode: boolean,
  only: string[],
): Promise<Shot[]> {
  const shots: Shot[] = [];
  // The window is 1440 x 900 CSS pixels at both scales: 200 % gives a 2880 x 1800 capture.
  const size = [1440, 900];
  const wanted = SCREENS.filter((s) =>
    groups.includes(s.group) && (!only.length || only.includes(s.id))
  );
  const fail = (error: string): Shot[] =>
    wanted.map((s) => ({
      screen: s.id,
      title: s.title,
      group: s.group,
      theme,
      scale,
      file: "",
      error,
      huneErrors: [],
      otherErrors: [],
    }));
  let s: Awaited<ReturnType<typeof start>>;
  const startOnce = () =>
    start(bin, {
      headed: popupMode,
      prefs: {
        "intl.locale.requested": lang,
        "hune.theme.mode": theme,
        "browser.aboutwelcome.enabled": false,
        // No welcome tour opening by itself in the first tab the bench drives
        // (its own screens open about:welcome by address).
        "hune.onboarding.shown": true,
        "layout.css.devPixelsPerPx": String(scale),
        "browser.shell.checkDefaultBrowser": false,
        // The clock and the date change at every run: off, so two passes compare.
        "hune.newtab.clock": false,
      },
      env: {
        MOZ_HEADLESS_WIDTH: String(size[0]),
        MOZ_HEADLESS_HEIGHT: String(size[1]),
      },
    });
  try {
    // Marionette sometimes never opens its port on the runner: a fresh
    // profile and one more try, then up to three.
    let last: unknown;
    s = undefined as unknown as typeof s;
    for (let attempt = 1; attempt <= 3 && !s; attempt++) {
      try {
        const started = await startOnce();
        // The web content process sometimes never comes up on a runner: every
        // local page then waits for ever ("Waiting for 127.0.0.1", issue
        // #49), for the whole session. Load one local page first; if it is
        // not drawn in 40 s, throw this session away and start another.
        await openTab(started.m, base);
        const drawn = await poll(
          () => within(5000, started.m.executeScript(DRAWN)),
          Boolean,
          40,
        );
        await started.m.setContext("chrome");
        if (!drawn) {
          await quit(started);
          throw new Error("the content process never drew a local page");
        }
        s = started;
      } catch (e) {
        last = e;
        console.log(`[visual] start ${attempt} failed: ${e}`);
      }
    }
    if (!s) throw last;
  } catch (e) {
    return fail(`start: ${e instanceof Error ? e.message : e}`);
  }
  const { m } = s;
  try {
    await m.send("WebDriver:SetWindowRect", {
      x: 0,
      y: 0,
      width: size[0],
      height: size[1],
    });
  } catch { /* the default size stays */ }
  const c: Ctx = {
    m,
    theme,
    scale,
    base,
    popups: popupMode,
    settle: 1200,
    async chrome(script, args = []) {
      await m.setContext("chrome");
      return await m.executeScript(script, args);
    },
    async open(url, ready = DRAWN) {
      await openTab(m, url);
      await poll(() => within(5000, m.executeScript(ready)), Boolean, 25);
      await sleep(600);
      await m.setContext("chrome");
    },
  };
  try {
    await sleep(3000);
    await plantImportFixture(c).catch((e) =>
      console.log(`[visual] import fixture not planted: ${e}`)
    );
    await closeOverlays(c);
    for (const sc of wanted) {
      const name = shotName({ screen: sc.id, theme, scale });
      const r = await capture(out, c, sc, name, popupMode);
      shots.push({
        screen: sc.id,
        title: sc.title,
        group: sc.group,
        theme,
        scale,
        ...r,
      });
      console.log(`[visual] ${theme} ${scale}x ${sc.id}: ${r.error ?? "ok"}`);
      await closeOverlays(c);
    }
    // The settings: one capture per section, ids read from the page.
    if (
      groups.includes("pages") && (!only.length || only.includes("settings"))
    ) {
      try {
        const ids = await settingsSections(c);
        const targets: Array<[string, string, string]> = [
          ...ids.map((id): [string, string, string] => [
            id,
            "location.hash = arguments[0]; setTimeout(() => window.scrollTo(0, 0), 300);",
            id,
          ]),
          ...SETTINGS_ROWS.map((
            [name, text],
          ): [string, string, string] => [
            name,
            "const r = [...document.querySelectorAll('#sections .row')].find((r) => r.dataset.search.includes(arguments[0])); if (r) { location.hash = r.closest('section').id; setTimeout(() => r.scrollIntoView({ block: 'center' }), 300); }",
            text,
          ]),
        ];
        for (const [id, scroll, arg] of targets) {
          const sid = `settings-${id}`;
          const name = shotName({ screen: sid, theme, scale });
          const since = await c.chrome("return Date.now();") as number;
          let error: string | undefined;
          try {
            await m.setContext("content");
            await m.executeScript(scroll, [arg]);
            await sleep(700);
            await maskProfiles(c);
            await Deno.writeFile(
              path.join(out, "shots", name),
              await m.takeScreenshot({ full: false }),
            );
          } catch (e) {
            error = e instanceof Error ? e.message : String(e);
          }
          const errs = await consoleErrors(m, since).catch(() => []);
          shots.push({
            screen: sid,
            title: `Settings, ${id}`,
            group: "pages",
            theme,
            scale,
            file: error ? "" : path.join("shots", name),
            ...(error ? { error } : {}),
            huneErrors: errs.filter((e) => /hune/i.test(e.source)).map((e) =>
              `${e.message} (${e.source})`
            ),
            otherErrors: [],
          });
          console.log(`[visual] ${theme} ${scale}x ${sid}: ${error ?? "ok"}`);
        }
      } catch (e) {
        shots.push({
          screen: "settings",
          title: "Settings",
          group: "pages",
          theme,
          scale,
          file: "",
          error: e instanceof Error ? e.message : String(e),
          huneErrors: [],
          otherErrors: [],
        });
      }
      await closeOverlays(c);
    }
  } finally {
    await quit(s);
  }
  return shots;
}

/** The default browser reminder: 3rd launch of a registered copy only. */
async function reminderShot(
  bin: string,
  out: string,
  theme: string,
): Promise<Shot> {
  const base = {
    screen: "default-reminder",
    title: "Default browser reminder",
    group: "window" as Group,
    theme,
    scale: 1,
    huneErrors: [],
    otherErrors: [],
  };
  const name = shotName(base);
  try {
    const s = await start(bin, {
      prefs: {
        "intl.locale.requested": lang,
        "hune.theme.mode": theme,
        "browser.aboutwelcome.enabled": false,
        // No welcome tour opening by itself in the first tab the bench drives
        // (its own screens open about:welcome by address).
        "hune.onboarding.shown": true,
        "hune.defaultReminder.launches": 2,
      },
    });
    try {
      const shown = await poll(
        () =>
          s.m.executeScript(
            "return !!document.getElementById('hune-default-reminder');",
          ),
        Boolean,
        25,
      );
      if (!shown) {
        return {
          ...base,
          file: "",
          error:
            "the reminder shows only on a copy registered by the installer (this one is a portable copy)",
        };
      }
      await sleep(800);
      await Deno.writeFile(
        path.join(out, "shots", name),
        await s.m.takeScreenshot({ full: false }),
      );
      return { ...base, file: path.join("shots", name) };
    } finally {
      await quit(s);
    }
  } catch (e) {
    return {
      ...base,
      file: "",
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

// ---------------------------------------------------------------------------

function arg(name: string, fallback: string): string {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : fallback;
}

/**
 * Joins the runs of several folders (visual.json and shots/) into `out`:
 * every shot of every run, with its capture copied next to the others.
 */
export function mergeRuns(dirs: string[], out: string): Shot[] {
  const shotsOut = path.join(out, "shots");
  Deno.mkdirSync(shotsOut, { recursive: true });
  const merged: Shot[] = [];
  for (const dir of dirs) {
    const run: Run = JSON.parse(
      Deno.readTextFileSync(path.join(dir, "visual.json")),
    );
    for (const s of run.shots) {
      // Shards run on Windows (backslashes); the merge may run anywhere.
      s.file = s.file.replaceAll("\\", "/");
      if (s.file) {
        const to = path.join(out, s.file);
        if (path.resolve(path.join(dir, s.file)) !== path.resolve(to)) {
          Deno.copyFileSync(path.join(dir, s.file), to);
        }
      }
      merged.push(s);
    }
  }
  return merged;
}

async function mergeMain(): Promise<void> {
  const i = Deno.args.indexOf("--merge");
  const dirs: string[] = [];
  for (const a of Deno.args.slice(i + 1)) {
    if (a.startsWith("--")) break;
    dirs.push(path.resolve(a));
  }
  if (!dirs.length) throw new Error("--merge <run folder>...");
  const out = path.resolve(arg("--out", ""));
  if (!Deno.args.includes("--out")) throw new Error("--out <folder>");
  const shots = mergeRuns(dirs, out);
  const themes = [...new Set(shots.map((s) => s.theme))];
  const scales = [...new Set(shots.map((s) => s.scale))].sort();
  await finish({
    shots,
    bin: "",
    out,
    themes,
    scales,
    screenIds: [],
    popupsOn: shots.some((s) => s.group === "popups" && s.file !== ""),
    baseline: arg("--baseline", ""),
  });
}

let guard: Awaited<ReturnType<typeof startGuard>> | undefined;

async function main(): Promise<void> {
  if (Deno.args.includes("--merge")) return await mergeMain();
  if (!Deno.args.includes("--bin")) throw new Error("--bin <Hune folder>");
  guard = await startGuard();
  const bin = path.resolve(arg("--bin", ""));
  const out = path.resolve(
    arg("--out", path.join(ROOT, "_dist", "hune-visual")),
  );
  lang = arg("--lang", "en-US");
  const themes = arg("--themes", "day,night").split(",");
  const scales = arg("--scales", "1,2").split(",").map(Number);
  // --only: group names and/or screen ids; no group named means all groups.
  const only = arg("--only", "").split(",").filter(Boolean);
  const GROUPS = ["pages", "window", "popups"];
  const groupsNamed = only.filter((o) => GROUPS.includes(o));
  const wantsGroup = (g: Group) =>
    !groupsNamed.length || groupsNamed.includes(g);
  const popupsOn = Deno.args.includes("--popups") ||
    (IS_WINDOWS && !!Deno.env.get("GITHUB_ACTIONS") &&
      !Deno.args.includes("--no-popups"));
  const baseline = arg("--baseline", "");
  const inCi = !!Deno.env.get("GITHUB_ACTIONS") ||
    Deno.env.get("CI") === "true";
  if (Deno.args.includes("--popups") && !inCi) {
    throw new Error(
      "--popups captures the screen of the machine: it runs on the CI only (CI=true), never on a desktop with your own windows",
    );
  }

  try {
    Deno.removeSync(path.join(out, "shots"), { recursive: true });
  } catch { /* first run */ }
  Deno.mkdirSync(path.join(out, "shots"), { recursive: true });
  const server = localServer();
  const base = `http://127.0.0.1:${server.addr.port}/`;
  const screenIds = only.filter((o) => !GROUPS.includes(o));
  const quiet: Group[] = (["pages", "window"] as Group[]).filter(wantsGroup);

  const shots: Shot[] = [];
  try {
    for (const scale of scales) {
      for (const theme of themes) {
        if (quiet.length) {
          shots.push(
            ...await runSession(
              bin,
              out,
              theme,
              scale,
              quiet,
              base,
              false,
              screenIds,
            ),
          );
        }
        if (scale === 1 && wantsGroup("popups")) {
          if (popupsOn) {
            shots.push(
              ...await runSession(
                bin,
                out,
                theme,
                scale,
                ["popups"],
                base,
                true,
                screenIds,
              ),
            );
          } else {
            for (const s of SCREENS.filter((x) => x.group === "popups")) {
              shots.push({
                screen: s.id,
                title: s.title,
                group: "popups",
                theme,
                scale,
                file: "",
                error: POPUP_WHY,
                huneErrors: [],
                otherErrors: [],
              });
            }
          }
        }
        if (scale === 1 && quiet.includes("window") && !screenIds.length) {
          shots.push(await reminderShot(bin, out, theme));
        }
      }
    }
  } finally {
    await server.shutdown();
  }

  await finish({
    shots,
    bin,
    out,
    themes,
    scales,
    screenIds,
    popupsOn,
    baseline,
  });
}

interface Finish {
  shots: Shot[];
  bin: string;
  out: string;
  themes: string[];
  scales: number[];
  screenIds: string[];
  popupsOn: boolean;
  baseline: string;
}

async function finish(
  { shots, bin, out, themes, scales, screenIds, popupsOn, baseline }: Finish,
): Promise<void> {
  const run: Run = {
    generated: new Date().toISOString(),
    bin,
    shots,
    uncovered: NOT_COVERED,
    changes: {},
  };
  if (baseline) {
    run.baseline = path.resolve(baseline);
    run.changes = await compareFolders(
      run.baseline,
      path.join(out, "shots"),
      path.join(out, "diff"),
      (name) => {
        const m = /^(.*)-(day|night)-(\d+)x\.png$/.exec(name);
        if (!m) return false;
        const [, screen, theme, scale] = m;
        if (!themes.includes(theme) || !scales.includes(Number(scale))) {
          return false;
        }
        const ran = shots.some((x) => x.screen === screen);
        return screenIds.length ? screenIds.includes(screen) || ran : true;
      },
    );
  }
  Deno.writeTextFileSync(
    path.join(out, "visual.json"),
    JSON.stringify(run, null, 2),
  );
  Deno.writeTextFileSync(
    path.join(out, "visual-report.html"),
    renderReport(run),
  );

  const captured = shots.filter((s) => s.file).length;
  const failed = shots.filter((s) =>
    (!s.file || s.error) && (s.group !== "popups" || popupsOn) &&
    s.screen !== "default-reminder"
  );
  const changed = Object.values(run.changes).filter((c) =>
    c.status === "changed" || c.status === "removed"
  );
  const summary = Deno.env.get("GITHUB_STEP_SUMMARY");
  if (summary) {
    Deno.writeTextFileSync(
      summary,
      `### Visual bench\n\n${captured} captures, ${failed.length} failed${
        failed.length
          ? ":\n" +
            failed.map((f) =>
              `- ${f.screen} (${f.theme} ${f.scale}x): ${f.error}`
            ).join("\n")
          : ""
      }${
        baseline
          ? `\n\n${changed.length} changed or removed against the baseline`
          : ""
      }\n\nThe report is \`visual-report.html\` in the \`visual\` artifact.\n`,
      { append: true },
    );
  }
  console.log(
    `[visual] ${captured} captures, ${failed.length} failed, ${changed.length} changed or removed -> ${
      path.join(out, "visual-report.html")
    }`,
  );
  for (const f of failed) {
    console.log(`  failed: ${f.screen} (${f.theme} ${f.scale}x): ${f.error}`);
  }
  for (const c of changed) {
    console.log(
      `  ${c.status}: ${c.name}${
        c.status === "changed"
          ? ` (${((c.ratio ?? 0) * 100).toFixed(2)} %)`
          : ""
      }`,
    );
  }
  Deno.exit(
    (guard ? await endGuard(guard) : 0) ||
      (failed.length ||
          (changed.length && Deno.args.includes("--fail-on-change"))
        ? 1
        : 0),
  );
}

if (import.meta.main) await main();
