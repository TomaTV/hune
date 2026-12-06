// SPDX-License-Identifier: MPL-2.0
//
// QA module of hune/qa.ts: checks `pages` and `routes`: Hune's pages and about: addresses.

import * as path from "@std/path";
import {
  chromeNow,
  closeOtherTabs,
  consoleErrors,
  type Finding,
  finding,
  huneErrors,
  openTab,
  OUT,
  poll,
  quit,
  type Session,
  sleep,
  start,
  STARTS_A_PROCESS,
  tabState,
} from "./qa-core.ts";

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

export interface PageSpec {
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

/** about:logins is Hune's passwords page: drawn, nothing about Sync or breach alerts. */
export const LOGINS_CHECK = `
  if (!document.querySelector(".hp-head h1")) return "Hune's passwords page is not drawn";
  const text = document.body.textContent.replace(/\\s+/g, " ");
  const bad = text.match(/breach|firefox|mozilla|floorp|sign in|turn on sync|lockwise/i);
  if (bad) return "the page still says '" + bad[0] + "'";
  // The run seeds one login (SEED_LOGIN): listed, shown, password still hidden.
  if (!document.querySelector("#logins .row")) return "the seeded login is not listed";
  if (!text.includes("qa.example.org") || !text.includes("qa-user")) return "the login is not shown";
  if (text.includes("qa-pass")) return "the password is shown before sign-in";
  return "";
`;

/**
 * One login for the passwords page, and the test pref that stands in for the
 * Windows prompt (the runner has nobody to type a Windows password).
 */
export const SEED_LOGIN = `
  Services.prefs.setStringPref("hune.test.reauth", "allow");
  const o = "https://qa.example.org";
  const i = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
  i.init(o, o, null, "qa-user", "qa-pass", "", "");
  return Services.logins.addLoginAsync(i).then(() => "");
`;

export function pageList(pdfUrl: string): PageSpec[] {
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
      ready:
        "return document.querySelectorAll('#sections section').length > 0;",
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

export async function checkPages(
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
          if (p.name === "passwords") {
            await m.setContext("chrome");
            await m.executeScript(SEED_LOGIN);
          }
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

/**
 * hune:// addresses and the Firefox pages that lead to Hune's (redesign T0,
 * browser-features/chrome/common/hune-pages/url.ts): each hune:// address
 * typed in the address bar (Enter through the keyboard path) and each
 * about: address loaded opens its page, and the bar shows hune://<name>.
 */
export async function checkRoutes(
  bin: string,
  d: Record<string, unknown>,
  f: Finding[],
): Promise<void> {
  const s = await start(bin, {
    prefs: { "browser.aboutwelcome.enabled": false },
  });
  const { m } = s;
  // [what is typed or loaded, the about: page it must open, what the bar
  // must show].
  const cases: [string, string, string][] = [
    ["hune://settings", "about:settings", "hune://settings"],
    [
      "hune://settings/privacy",
      "about:settings#privacy",
      "hune://settings/privacy",
    ],
    ["hune://history", "about:history", "hune://history"],
    ["hune://bookmarks", "about:bookmarks", "hune://bookmarks"],
    ["hune://downloads", "about:hune-downloads", "hune://downloads"],
    ["hune://passwords", "about:hune-passwords", "hune://passwords"],
    ["hune://extensions", "about:hune-extensions", "hune://extensions"],
    ["hune://memory", "about:usage", "hune://memory"],
    ["hune://config", "about:config", "hune://config"],
    ["hune://hub", "about:settings", "hune://settings"],
    ["about:hub", "about:hub", "hune://settings"],
    ["about:usage", "about:usage", "hune://memory"],
    ["about:logins", "about:logins", "hune://passwords"],
    ["about:addons", "about:addons", "hune://extensions"],
    ["about:downloads", "about:downloads", "hune://downloads"],
    // Hune's settings take about:preferences over (redesign T4): the page
    // moves to about:settings, on the matching section.
    ["about:preferences", "about:settings", "hune://settings"],
    [
      "about:preferences#privacy",
      "about:settings#privacy",
      "hune://settings/privacy",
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
