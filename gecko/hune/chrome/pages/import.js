// SPDX-License-Identifier: MPL-2.0
//
// Import from the other browsers on this computer, for Hune's settings
// (about:settings#import) and welcome pages. Everything is read on this
// device and written into this profile; nothing is sent anywhere.
//
// Two families:
//  - Chromium browsers (Chrome, Edge, Brave, Opera, Vivaldi...) and Safari
//    go through Firefox's own migrators (MigrationUtils): bookmarks,
//    history, passwords where the system lets them be read and form data.
//  - Gecko browsers (Firefox, LibreWolf, Zen, Waterfox): Firefox only
//    imports these at the start of a new profile, by copying the files, so
//    Hune reads them itself, from copies in a temporary folder that is
//    deleted afterwards: bookmarks, history (the last 90 days, or all of it
//    when asked, in chunks so the interface stays usable), cookies (sites
//    stay signed in) and the open tabs (as sleeping tabs). Their extensions
//    are offered as a list to install from addons.mozilla.org; nothing
//    installs without a click. Chromium extensions are listed by name only.
//
// Passwords that cannot be read directly (all Gecko browsers, Chrome on
// Windows) come through the browser's own CSV export, read by Firefox's
// LoginCSVImport. That file holds every password in clear text, so once
// it is read Hune offers to delete it. The file picker opens only when the
// user clicks "Choose the passwords file". Passwords and cookies are never
// logged.

"use strict";

(() => {
  const t = globalThis.HuneI18n?.t ?? ((s) => s);
  const fmt = (s, values) => t(s).replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ""));
  const load = (uri) => ChromeUtils.importESModule(uri);
  const MIGRATION = "moz-src:///browser/components/migration/MigrationUtils.sys.mjs";

  const OS = Services.appinfo.OS; // WINNT, Darwin, Linux
  const core = load("resource://hune-modules/HuneImportCore.mjs");
  const firstRun = load("resource://hune-modules/HuneFirstRun.sys.mjs");
  const MAX_TABS = firstRun.MAX_TABS;

  // What can be imported, in the order shown.
  const KINDS = [
    ["bookmarks", "Bookmarks"],
    ["history", "History"],
    ["tabs", "Open tabs"],
    ["cookies", "Cookies (stay signed in)"],
    ["passwords", "Passwords"],
    ["formdata", "Form data"],
  ];

  // ---------------------------------------------------------- Chromium

  const CHROMIUM_NAMES = {
    chrome: "Chrome",
    "chrome-beta": "Chrome Beta",
    "chrome-dev": "Chrome Dev",
    canary: "Chrome Canary",
    chromium: "Chromium",
    "chromium-edge": "Edge",
    "chromium-edge-beta": "Edge Beta",
    "chromium-360se": "360 Secure Browser",
    brave: "Brave",
    vivaldi: "Vivaldi",
    opera: "Opera",
    "opera-gx": "Opera GX",
    safari: "Safari",
  };

  // Where each Chromium browser keeps its password manager, to explain the
  // CSV export.
  const EXPORT_STEPS = {
    gecko: "In {name}: Passwords (about:logins), the ⋯ menu, Export passwords.",
    chromium: "In {name}: Settings, Passwords, Export passwords (a .csv file).",
    safari: "In Safari: File, Export, Passwords (a .csv file).",
  };

  function chromiumTypes(MigrationUtils, bits) {
    const R = MigrationUtils.resourceTypes;
    const kinds = [];
    if (bits & R.BOOKMARKS) kinds.push("bookmarks");
    if (bits & R.HISTORY) kinds.push("history");
    if (bits & R.PASSWORDS) kinds.push("passwords");
    if (bits & R.FORMDATA) kinds.push("formdata");
    return kinds;
  }

  // Where each Chromium browser keeps its profiles, from the folder named
  // below (LocalAppData on Windows, Application Support, ~/.config).
  const CHROMIUM_DATA = {
    chrome: { win: "Google/Chrome/User Data", mac: "Google/Chrome", linux: "google-chrome" },
    "chromium-edge": { win: "Microsoft/Edge/User Data", mac: "Microsoft Edge", linux: "microsoft-edge" },
    brave: {
      win: "BraveSoftware/Brave-Browser/User Data",
      mac: "BraveSoftware/Brave-Browser",
      linux: "BraveSoftware/Brave-Browser",
    },
    vivaldi: { win: "Vivaldi/User Data", mac: "Vivaldi", linux: "vivaldi" },
  };

  // Names of the extensions of a Chromium profile: only names, never
  // installed (they are not Firefox extensions).
  async function chromiumExtensionNames(key, profileId) {
    const entry = CHROMIUM_DATA[key];
    if (!entry) return [];
    try {
      const platform = OS === "WINNT" ? "win" : OS === "Darwin" ? "mac" : "linux";
      const root = OS === "WINNT"
        ? Services.dirsvc.get("LocalAppData", Ci.nsIFile).path
        : OS === "Darwin"
        ? baseDir()
        : PathUtils.join(baseDir(), ".config");
      const dir = PathUtils.join(join(root, entry[platform]), profileId || "Default", "Extensions");
      const names = [];
      for (const ext of (await IOUtils.getChildren(dir)).slice(0, 300)) {
        try {
          const versions = (await IOUtils.getChildren(ext)).sort();
          const vdir = versions[versions.length - 1];
          if (!vdir) continue;
          const manifest = await IOUtils.readJSON(PathUtils.join(vdir, "manifest.json"));
          let messages = null;
          if (/^__MSG_/.test(manifest?.name ?? "")) {
            for (const lang of [manifest.default_locale, "en", "en_US"]) {
              if (!lang) continue;
              try {
                messages = await IOUtils.readJSON(
                  PathUtils.join(vdir, "_locales", lang, "messages.json"),
                );
                break;
              } catch (_) { /* next language */ }
            }
          }
          names.push(core.chromiumExtensionName(manifest, messages));
        } catch (_) { /* an unreadable extension is left out */ }
      }
      return core.uniqueNames(names);
    } catch (_) {
      return [];
    }
  }

  async function chromiumSources() {
    const out = [];
    let MigrationUtils;
    try {
      ({ MigrationUtils } = load(MIGRATION));
    } catch (e) {
      console.error("[HuneImport] migration", e);
      return out;
    }
    for (const key of MigrationUtils.availableMigratorKeys) {
      if (!(key in CHROMIUM_NAMES)) continue;
      try {
        const migrator = await MigrationUtils.getMigrator(key);
        if (!migrator) continue;
        const raw = (await migrator.getSourceProfiles()) ?? [null];
        const profiles = [];
        for (const p of raw) {
          const bits = await migrator.getMigrateData(p ?? "");
          let kinds = chromiumTypes(MigrationUtils, bits);
          const csv = migrator.showsManualPasswordImport;
          if (csv && !kinds.includes("passwords")) kinds.push("passwords");
          kinds = KINDS.map(([k]) => k).filter((k) => kinds.includes(k));
          const extensionNames = await chromiumExtensionNames(key, p?.id);
          if (!kinds.length && !extensionNames.length) continue;
          profiles.push({
            extensionNames,
            id: p?.id ?? "",
            name: p?.name ?? "",
            raw: p ?? "",
            kinds,
            csvPasswords: csv || !(bits & MigrationUtils.resourceTypes.PASSWORDS),
          });
        }
        if (!profiles.length) continue;
        out.push({
          family: key === "safari" ? "safari" : "chromium",
          key,
          name: CHROMIUM_NAMES[key],
          migrator,
          profiles,
        });
      } catch (e) {
        console.error("[HuneImport] source", key, e);
      }
    }
    return out;
  }

  // ---------------------------------------------------------- Gecko

  const GECKO = [
    {
      key: "firefox",
      name: "Firefox",
      win: ["Mozilla/Firefox"],
      mac: ["Firefox"],
      linux: [
        ".mozilla/firefox",
        ".config/mozilla/firefox",
        "snap/firefox/common/.mozilla/firefox",
        ".var/app/org.mozilla.firefox/.mozilla/firefox",
      ],
    },
    {
      key: "librewolf",
      name: "LibreWolf",
      win: ["librewolf"],
      mac: ["librewolf"],
      linux: [".librewolf", ".var/app/io.gitlab.librewolf-community/.librewolf"],
    },
    {
      key: "zen",
      name: "Zen",
      win: ["zen"],
      mac: ["zen"],
      linux: [".zen", ".var/app/app.zen_browser.zen/.zen"],
    },
    {
      key: "waterfox",
      name: "Waterfox",
      win: ["Waterfox"],
      mac: ["Waterfox"],
      linux: [".waterfox"],
    },
  ];

  function baseDir() {
    if (OS === "WINNT") return Services.dirsvc.get("AppData", Ci.nsIFile).path;
    const home = Services.dirsvc.get("Home", Ci.nsIFile).path;
    if (OS === "Darwin") return PathUtils.join(home, "Library", "Application Support");
    return home;
  }

  // Firefox from the Microsoft Store keeps its profiles in its package
  // folder: %LOCALAPPDATA%\Packages\Mozilla.Firefox_<id>\LocalCache\
  // Roaming\Mozilla\Firefox.
  async function storeFirefoxRoots() {
    try {
      const local = Services.dirsvc.get("LocalAppData", Ci.nsIFile).path;
      const packages = PathUtils.join(local, "Packages");
      const out = [];
      for (const dir of await IOUtils.getChildren(packages)) {
        if (!/^Mozilla\.Firefox/i.test(PathUtils.filename(dir))) continue;
        out.push(PathUtils.join(dir, "LocalCache", "Roaming", "Mozilla", "Firefox"));
      }
      return out;
    } catch (_) {
      return [];
    }
  }

  function join(base, rel) {
    return PathUtils.join(base, ...rel.split("/"));
  }

  /** profiles.ini as a list of sections: [{name, values}]. */
  function parseIni(text) {
    const sections = [];
    let current = null;
    for (const line of text.split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith(";") || s.startsWith("#")) continue;
      const head = /^\[(.+)\]$/.exec(s);
      if (head) {
        current = { name: head[1], values: {} };
        sections.push(current);
      } else if (current) {
        const eq = s.indexOf("=");
        if (eq > 0) current.values[s.slice(0, eq).trim()] = s.slice(eq + 1).trim();
      }
    }
    return sections;
  }

  async function exists(path) {
    try {
      return await IOUtils.exists(path);
    } catch (_) {
      return false;
    }
  }

  async function mtime(path) {
    try {
      return (await IOUtils.stat(path)).lastModified ?? 0;
    } catch (_) {
      return 0;
    }
  }

  async function sessionFile(dir) {
    // recovery.jsonlz4 while the browser runs, sessionstore.jsonlz4 once it
    // has closed cleanly: the newer one wins.
    const candidates = [
      PathUtils.join(dir, "sessionstore-backups", "recovery.jsonlz4"),
      PathUtils.join(dir, "sessionstore.jsonlz4"),
    ];
    let best = null;
    let bestTime = 0;
    for (const c of candidates) {
      const m = await mtime(c);
      if (m > bestTime) {
        best = c;
        bestTime = m;
      }
    }
    return best;
  }

  // The extensions the user installed in a Firefox-family profile.
  async function geckoExtensions(dir) {
    try {
      return core.firefoxExtensions(await IOUtils.readUTF8(PathUtils.join(dir, "extensions.json")));
    } catch (_) {
      return [];
    }
  }

  async function geckoSources() {
    const out = [];
    const own = PathUtils.profileDir;
    const platform = OS === "WINNT" ? "win" : OS === "Darwin" ? "mac" : "linux";
    const base = baseDir();
    const storeRoots = OS === "WINNT" ? await storeFirefoxRoots() : [];
    for (const browser of GECKO) {
      const profiles = [];
      const seen = new Set();
      const roots = browser[platform].map((rel) => join(base, rel));
      if (browser.key === "firefox") roots.push(...storeRoots);
      for (const root of roots) {
        const ini = PathUtils.join(root, "profiles.ini");
        if (!(await exists(ini))) continue;
        let sections;
        try {
          sections = parseIni(await IOUtils.readUTF8(ini));
        } catch (_) {
          continue;
        }
        for (const s of sections) {
          if (!/^Profile\d+$/.test(s.name) || !s.values.Path) continue;
          const relative = s.values.IsRelative !== "0";
          const dir = relative ? join(root, s.values.Path) : s.values.Path;
          if (dir === own || seen.has(dir)) continue;
          seen.add(dir);
          const places = PathUtils.join(dir, "places.sqlite");
          if (!(await exists(places))) continue;
          const kinds = ["bookmarks", "history"];
          const session = await sessionFile(dir);
          if (session) kinds.push("tabs");
          if (await exists(PathUtils.join(dir, "cookies.sqlite"))) kinds.push("cookies");
          if (
            await exists(PathUtils.join(dir, "logins.json")) ||
            await exists(PathUtils.join(dir, "logins.db"))
          ) kinds.push("passwords");
          profiles.push({
            id: dir,
            name: s.values.Name ?? PathUtils.filename(dir),
            dir,
            session,
            used: await mtime(places),
            kinds,
            extensions: await geckoExtensions(dir),
            csvPasswords: true,
          });
        }
      }
      if (!profiles.length) continue;
      // The profile used last first.
      profiles.sort((a, b) => b.used - a.used);
      out.push({ family: "gecko", key: browser.key, name: browser.name, profiles });
    }
    return out;
  }

  const TMP_PREFIX = "hune-import-";

  // Removes a copy folder; on Windows a file can stay locked a moment
  // (antivirus, a closing handle), so it tries again once.
  async function removeCopies(tmp) {
    for (let i = 0; i < 2; i++) {
      try {
        await IOUtils.remove(tmp, { recursive: true, ignoreAbsent: true });
        return;
      } catch (_) {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    console.error("[HuneImport] a temporary copy could not be removed yet");
  }

  // Copies left by an import that was cut short (the browser closed or
  // crashed mid-way) hold cookies: remove them. Only copies older than an
  // hour: a younger one may belong to an import still running in another
  // page (welcome and settings both draw the importer).
  const SWEEP_AGE_MS = 60 * 60 * 1000;
  async function sweepCopies() {
    try {
      for (const path of await IOUtils.getChildren(PathUtils.tempDir)) {
        if (!PathUtils.filename(path).startsWith(TMP_PREFIX)) continue;
        const { lastModified } = await IOUtils.stat(path);
        if (Date.now() - lastModified > SWEEP_AGE_MS) await removeCopies(path);
      }
    } catch (_) { /* nothing to sweep */ }
  }

  // Copies of the files to read, in a folder of their own, removed after.
  // A file that cannot be copied (the browser holds it, the disk is full)
  // is left out: the steps that need it say so, the others go on.
  async function withCopies(dir, names, fn) {
    const tmp = PathUtils.join(
      PathUtils.tempDir,
      `${TMP_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    );
    await IOUtils.makeDirectory(tmp, { permissions: 0o700 });
    try {
      for (const name of names) {
        try {
          for (const suffix of ["", "-wal"]) {
            const src = PathUtils.join(dir, name + suffix);
            if (await exists(src)) {
              await IOUtils.copy(src, PathUtils.join(tmp, name + suffix));
            }
          }
        } catch (_) {
          await IOUtils.remove(PathUtils.join(tmp, name), { ignoreAbsent: true }).catch(() => {});
        }
      }
      return await fn(tmp);
    } finally {
      await removeCopies(tmp);
    }
  }

  async function openCopy(path) {
    const { Sqlite } = load("resource://gre/modules/Sqlite.sys.mjs");
    return Sqlite.openConnection({ path, readOnly: true });
  }

  async function bookmarkedUrls() {
    const { PlacesUtils } = load("resource://gre/modules/PlacesUtils.sys.mjs");
    const db = await PlacesUtils.promiseDBConnection();
    const rows = await db.execute(
      `SELECT h.url FROM moz_bookmarks b JOIN moz_places h ON h.id = b.fk`,
    );
    return new Set(rows.map((r) => r.getResultByName("url")));
  }

  // Bookmarks: the toolbar goes to Hune's bookmarks bar, the menu and
  // "other bookmarks" to the same places, each in a folder named after the
  // browser when Hune already has bookmarks there. Addresses Hune already
  // has are skipped, so importing twice does not double anything.
  async function geckoBookmarks(db, browserName) {
    const { PlacesUtils } = load("resource://gre/modules/PlacesUtils.sys.mjs");
    const B = PlacesUtils.bookmarks;
    const rows = await db.execute(
      `SELECT b.id, b.type, b.parent, b.position, b.title, b.guid,
              b.dateAdded, h.url
         FROM moz_bookmarks b LEFT JOIN moz_places h ON h.id = b.fk
        ORDER BY b.parent, b.position`,
    );
    const byId = new Map();
    const children = new Map();
    for (const r of rows) {
      const node = {
        id: r.getResultByName("id"),
        type: r.getResultByName("type"),
        parent: r.getResultByName("parent"),
        title: r.getResultByName("title") ?? "",
        guid: r.getResultByName("guid"),
        added: r.getResultByName("dateAdded"),
        url: r.getResultByName("url"),
      };
      byId.set(node.id, node);
      if (!children.has(node.parent)) children.set(node.parent, []);
      children.get(node.parent).push(node);
    }
    const known = await bookmarkedUrls();
    let count = 0;
    const tree = (node) => {
      const date = node.added ? new Date(Math.floor(node.added / 1000)) : new Date();
      if (node.type === 1) {
        if (!node.url || !/^(https?|ftp|file):/i.test(node.url) || known.has(node.url)) {
          return null;
        }
        known.add(node.url);
        count++;
        return { type: B.TYPE_BOOKMARK, url: node.url, title: node.title, dateAdded: date };
      }
      if (node.type === 2) {
        const kids = (children.get(node.id) ?? []).map(tree).filter(Boolean);
        if (!kids.length) return null;
        return { type: B.TYPE_FOLDER, title: node.title, dateAdded: date, children: kids };
      }
      return null; // separators are left behind
    };
    const ROOTS = [
      ["toolbar_____", B.toolbarGuid],
      ["menu________", B.menuGuid],
      ["unfiled_____", B.unfiledGuid],
    ];
    const fromName = fmt("From {name}", { name: browserName });
    for (const [sourceGuid, targetGuid] of ROOTS) {
      const root = [...byId.values()].find((n) => n.guid === sourceGuid);
      if (!root) continue;
      const kids = (children.get(root.id) ?? []).map(tree).filter(Boolean);
      if (!kids.length) continue;
      const existing = await PlacesUtils.promiseBookmarksTree(targetGuid);
      const empty = !(existing?.children?.length);
      await B.insertTree({
        guid: targetGuid,
        children: empty
          ? kids
          : [{ type: B.TYPE_FOLDER, title: fromName, children: kids }],
      });
    }
    return count;
  }

  async function geckoHistory(db, days, onProgress) {
    const { PlacesUtils } = load("resource://gre/modules/PlacesUtils.sys.mjs");
    const T = PlacesUtils.history.TRANSITIONS;
    return core.importHistory({
      days,
      transitions: { all: T, link: T.LINK },
      fetchRows: async (since, after, limit) => {
        const rows = await db.execute(
          `SELECT v.id, h.url, h.title, v.visit_date, v.visit_type
             FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id
            WHERE v.visit_date > :since
              AND (v.visit_date < :date OR (v.visit_date = :date AND v.id < :id))
            ORDER BY v.visit_date DESC, v.id DESC LIMIT :limit`,
          { since, date: after.date, id: after.id, limit },
        );
        return rows.map((r) => ({
          url: r.getResultByName("url"),
          title: r.getResultByName("title"),
          id: r.getResultByName("id"),
          date: r.getResultByName("visit_date"),
          type: r.getResultByName("visit_type"),
        }));
      },
      insertMany: (pages) => PlacesUtils.history.insertMany(pages),
      insert: (page) => PlacesUtils.history.insert(page),
      // The page's timer: a system module has no setTimeout of its own.
      yieldNow: () => new Promise((r) => setTimeout(r, 0)),
      onProgress,
    });
  }

  // Cookies of the default container that have not expired. Expiry is in
  // seconds in older profiles, milliseconds in newer ones; Hune's cookie
  // service takes milliseconds from Firefox 141 on.
  async function geckoCookies(db) {
    const rows = await db.execute(
      `SELECT name, value, host, path, expiry, isSecure, isHttpOnly, sameSite,
              schemeMap, originAttributes
         FROM moz_cookies`,
    );
    const now = Date.now();
    const msService = Services.vc.compare(Services.appinfo.platformVersion, "141") >= 0;
    let count = 0;
    for (const r of rows) {
      if (r.getResultByName("originAttributes")) continue;
      let expiry = Number(r.getResultByName("expiry"));
      const ms = expiry > 1e11 ? expiry : expiry * 1000;
      if (ms <= now) continue;
      expiry = msService ? ms : Math.floor(ms / 1000);
      try {
        const cv = Services.cookies.add(
          r.getResultByName("host"),
          r.getResultByName("path"),
          r.getResultByName("name"),
          r.getResultByName("value"),
          !!r.getResultByName("isSecure"),
          !!r.getResultByName("isHttpOnly"),
          false,
          expiry,
          {},
          r.getResultByName("sameSite") ?? Ci.nsICookie.SAMESITE_NONE,
          r.getResultByName("schemeMap") ?? Ci.nsICookie.SCHEME_HTTPS,
          false,
        );
        if (!cv || cv.result === undefined || cv.result === Ci.nsICookieValidation.eOK) {
          count++;
        }
      } catch (_) {
        // A cookie the service refuses (bad host, too big) is skipped;
        // its value is never logged.
      }
    }
    return count;
  }

  // The tabs a session file held (HuneFirstRun.tabsFromSession).
  async function sessionTabs(sessionPath) {
    if (!sessionPath) return [];
    const state = await IOUtils.readJSON(sessionPath, { decompress: true });
    return firstRun.tabsFromSession(state, MAX_TABS);
  }

  // The tabs that were open, as sleeping tabs (they load when selected),
  // pinned ones pinned: in this window, or, from the first launch window,
  // in the browser window once it has opened.
  async function geckoTabs(sessionPath, win) {
    const tabs = await sessionTabs(sessionPath);
    if (!tabs.length) return 0;
    return win?.gBrowser ? firstRun.openTabs(win, tabs) : firstRun.addTabs(tabs);
  }

  async function runGecko(source, profile, kinds, win, report, options = {}) {
    const files = ["places.sqlite"];
    if (kinds.includes("cookies")) files.push("cookies.sqlite");
    await withCopies(profile.dir, files, async (tmp) => {
      if (kinds.includes("bookmarks") || kinds.includes("history")) {
        let db;
        try {
          db = await openCopy(PathUtils.join(tmp, "places.sqlite"));
        } catch (e) {
          for (const k of ["bookmarks", "history"]) {
            if (kinds.includes(k)) report(k, false, t("Could not be read. Close the browser and try again."));
          }
          db = null;
        }
        if (db) {
          try {
            if (kinds.includes("bookmarks")) {
              await step("bookmarks", report, () => geckoBookmarks(db, source.name));
            }
            if (kinds.includes("history")) {
              await step("history", report, () =>
                geckoHistory(db, options.historyDays, (n) => report("history", null, n)));
            }
          } finally {
            await db.close();
          }
        }
      }
      if (kinds.includes("cookies")) {
        let db;
        try {
          db = await openCopy(PathUtils.join(tmp, "cookies.sqlite"));
          await step("cookies", report, () => geckoCookies(db));
        } catch (_) {
          report("cookies", false, t("Could not be read. Close the browser and try again."));
        } finally {
          await db?.close();
        }
      }
    });
    if (kinds.includes("tabs")) {
      await step("tabs", report, async () =>
        geckoTabs(await sessionFile(profile.dir) ?? profile.session, win));
    }
  }

  async function step(kind, report, fn) {
    report(kind, null);
    try {
      const n = await fn();
      report(kind, true, n);
    } catch (e) {
      console.error("[HuneImport]", kind, e?.name ?? "error");
      report(kind, false, t("Something went wrong."));
    }
  }

  async function runChromium(source, profile, kinds, report) {
    const { MigrationUtils } = load(MIGRATION);
    const R = MigrationUtils.resourceTypes;
    const map = {
      bookmarks: R.BOOKMARKS,
      history: R.HISTORY,
      passwords: R.PASSWORDS,
      formdata: R.FORMDATA,
    };
    let bits = 0;
    const direct = kinds.filter((k) => !(k === "passwords" && profile.csvPasswords));
    for (const k of direct) bits |= map[k] ?? 0;
    if (!bits) return;
    const byBit = new Map(direct.map((k) => [map[k], k]));
    for (const k of direct) report(k, null);
    const done = new Set();
    try {
      await source.migrator.migrate(bits, false, profile.raw, (type, success, _details, count) => {
      const kind = byBit.get(type);
      if (!kind) return;
      done.add(kind);
      // The count is what the source held, not what came in: not shown.
      report(kind, !!success, success ? "" : t("Something went wrong."));
    });
    } catch (e) {
      console.error("[HuneImport] migrate", e?.name ?? "error");
      for (const k of direct) {
        if (!done.has(k)) report(k, false, t("Something went wrong."));
      }
      done.clear();
      for (const k of direct) done.add(k);
    }
    for (const k of direct) if (!done.has(k)) report(k, true, "");
  }

  // ---------------------------------------------------------- files

  function pickFile(win, title, filters) {
    return new Promise((resolve) => {
      const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
      fp.init(win.browsingContext, title, Ci.nsIFilePicker.modeOpen);
      for (const [name, pattern] of filters) fp.appendFilter(name, pattern);
      fp.open((result) => {
        resolve(result === Ci.nsIFilePicker.returnOK ? fp.file.path : null);
      });
    });
  }

  const pickPasswordFile = (win) =>
    pickFile(win, t("Choose the exported passwords"), [
      ["CSV", "*.csv"],
      ["TSV", "*.tsv"],
    ]);

  async function importPasswordFile(win) {
    const path = await pickPasswordFile(win);
    if (!path) return null;
    return importPasswordPath(path);
  }

  async function importPasswordPath(path) {
    const { LoginCSVImport } = load("resource://gre/modules/LoginCSVImport.sys.mjs");
    const summary = await LoginCSVImport.importFromCSV(path);
    let added = 0;
    let updated = 0;
    for (const entry of summary) {
      if (entry.result === "added") added++;
      else if (entry.result === "modified") updated++;
    }
    return { path, added, updated };
  }

  async function importBookmarksFile(win) {
    const path = await pickFile(win, t("Choose a bookmarks file"), [
      ["HTML", "*.html;*.htm"],
      ["JSON", "*.json"],
    ]);
    if (!path) return null;
    const before = (await bookmarkedUrls()).size;
    if (/\.json$/i.test(path)) {
      const { BookmarkJSONUtils } = load("resource://gre/modules/BookmarkJSONUtils.sys.mjs");
      await BookmarkJSONUtils.importFromFile(path, { replace: false });
    } else {
      const { BookmarkHTMLUtils } = load("resource://gre/modules/BookmarkHTMLUtils.sys.mjs");
      await BookmarkHTMLUtils.importFromURL(PathUtils.toFileURI(path), { replace: false });
    }
    return { path, added: (await bookmarkedUrls()).size - before };
  }

  // ---------------------------------------------------------- interface

  // The browser's own icon, read from its installed program at run time
  // (moz-icon:// asks Windows for the .exe's icon: nothing is copied into
  // Hune). Windows only; elsewhere, or when the program is not where the
  // browser installs by default, a neutral mark (below) stands in.
  const EXE = {
    firefox: ["%PF%\\Mozilla Firefox\\firefox.exe"],
    librewolf: ["%PF%\\LibreWolf\\librewolf.exe"],
    zen: ["%PF%\\Zen Browser\\zen.exe", "%LAD%\\Programs\\Zen Browser\\zen.exe"],
    waterfox: ["%PF%\\Waterfox\\waterfox.exe"],
    chrome: ["%PF%\\Google\\Chrome\\Application\\chrome.exe", "%PF86%\\Google\\Chrome\\Application\\chrome.exe", "%LAD%\\Google\\Chrome\\Application\\chrome.exe"],
    chromium: ["%LAD%\\Chromium\\Application\\chrome.exe"],
    "chromium-edge": ["%PF86%\\Microsoft\\Edge\\Application\\msedge.exe", "%PF%\\Microsoft\\Edge\\Application\\msedge.exe"],
    brave: ["%PF%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe", "%LAD%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"],
    vivaldi: ["%LAD%\\Vivaldi\\Application\\vivaldi.exe", "%PF%\\Vivaldi\\Application\\vivaldi.exe"],
    opera: ["%LAD%\\Programs\\Opera\\opera.exe"],
    "opera-gx": ["%LAD%\\Programs\\Opera GX\\opera.exe"],
  };
  async function browserIcon(key) {
    if (OS !== "WINNT") return null;
    const vars = {
      "%PF%": Services.env.get("ProgramFiles"),
      "%PF86%": Services.env.get("ProgramFiles(x86)"),
      "%LAD%": Services.env.get("LOCALAPPDATA"),
    };
    for (const template of EXE[key] ?? []) {
      const base = vars[template.match(/^%\w+%/)[0]];
      if (!base) continue;
      const path = base + template.replace(/^%\w+%/, "");
      try {
        if (!(await IOUtils.exists(path))) continue;
        const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
        file.initWithPath(path);
        return `moz-icon://${Services.io.newFileURI(file).spec}?size=32`;
      } catch (_) { /* try the next place */ }
    }
    return null;
  }
  /** A plain globe in the ink colour, for a browser whose icon is not found. */
  function neutralMark() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "22");
    svg.setAttribute("height", "22");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    for (const [tag, attrs] of [
      ["circle", { cx: 12, cy: 12, r: 9 }],
      ["path", { d: "M3 12h18" }],
      ["path", { d: "M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z" }],
    ]) {
      const n = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      svg.append(n);
    }
    return svg;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function chromeWindow() {
    try {
      return window.browsingContext?.topChromeWindow ??
        Services.wm.getMostRecentWindow("navigator:browser");
    } catch (_) {
      return Services.wm.getMostRecentWindow("navigator:browser");
    }
  }

  function ago(ms) {
    if (!ms) return "";
    const days = Math.floor((Date.now() - ms) / 864e5);
    if (days < 1) return t("used today");
    if (days < 2) return t("used yesterday");
    return fmt("used {n} days ago", { n: days });
  }

  // Draws the importer in `box`: the browsers found, a profile, what to
  // bring, then progress and what came in.
  async function mount(box) {
    sweepCopies();
    box.classList.add("hune-import");
    box.replaceChildren(el("p", "imp-wait", t("Looking for browsers…")));
    let sources = [];
    try {
      const [gecko, chromium] = await Promise.all([geckoSources(), chromiumSources()]);
      sources = [...gecko, ...chromium];
    } catch (e) {
      console.error("[HuneImport] list", e);
    }
    box.replaceChildren();

    const list = el("div", "imp-sources");
    list.setAttribute("role", "radiogroup");
    list.setAttribute("aria-label", t("Import from"));
    const detail = el("div", "imp-detail");
    box.append(list, detail);

    if (!sources.length) {
      list.append(el("p", "imp-none", t("No other browser found on this computer.")));
    }

    let chosen = null;
    const pick = (source, button) => {
      chosen = source;
      for (const b of list.querySelectorAll(".imp-source")) {
        b.setAttribute("aria-checked", String(b === button));
      }
      drawDetail(source);
    };
    sources.forEach((source, i) => {
      const b = el("button", "imp-source");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.family = source.family;
      const avatar = el("span", "imp-avatar");
      avatar.dataset.tone = String(i % 3);
      avatar.append(neutralMark());
      browserIcon(source.key).then((url) => {
        if (!url) return;
        const img = document.createElement("img");
        img.alt = "";
        img.width = img.height = 24;
        img.src = url;
        avatar.replaceChildren(img);
      });
      const text = el("span", "imp-text");
      text.append(el("span", "imp-name", source.name));
      const p = source.profiles[0];
      text.append(el(
        "span",
        "imp-sub",
        source.profiles.length > 1
          ? fmt("{n} profiles", { n: source.profiles.length })
          : ago(p.used) || t("Found on this computer"),
      ));
      b.append(avatar, text);
      b.addEventListener("click", () => pick(source, b));
      list.append(b);
    });

    // From files, for browsers elsewhere or exports.
    const files = el("div", "imp-files");
    files.append(el("span", "imp-files-label", t("Or from a file:")));
    const pw = el("button", "imp-link", t("Passwords (.csv)"));
    pw.type = "button";
    const bm = el("button", "imp-link", t("Bookmarks (.html)"));
    bm.type = "button";
    files.append(pw, bm);
    const fileResult = el("div", "imp-file-result");
    box.append(files, fileResult);
    pw.addEventListener("click", async () => {
      try {
        const r = await importPasswordFile(chromeWindow());
        if (r) showCsvResult(fileResult, r);
      } catch (e) {
        console.error("[HuneImport] csv", e?.name ?? "error");
        fileResult.replaceChildren(el("p", "imp-error", t("This file could not be read.")));
      }
    });
    bm.addEventListener("click", async () => {
      try {
        const r = await importBookmarksFile(chromeWindow());
        if (r) {
          fileResult.replaceChildren(el("p", "imp-ok", fmt("{n} bookmarks added.", { n: r.added })));
        }
      } catch (e) {
        console.error("[HuneImport] bookmarks file", e?.name ?? "error");
        fileResult.replaceChildren(el("p", "imp-error", t("This file could not be read.")));
      }
    });

    function drawDetail(source) {
      detail.replaceChildren();
      let profile = source.profiles[0];
      if (source.profiles.length > 1) {
        const row = el("label", "imp-profile");
        row.append(el("span", "", t("Profile")));
        const select = el("select");
        source.profiles.forEach((p, i) => {
          const o = el("option", "", [p.name, ago(p.used)].filter(Boolean).join(" · "));
          o.value = String(i);
          select.append(o);
        });
        select.addEventListener("change", () => {
          profile = source.profiles[Number(select.value)];
          drawKinds();
        });
        row.append(select);
        detail.append(row);
      }
      const kindsBox = el("div", "imp-kinds");
      const historyRow = el("label", "imp-history");
      historyRow.append(el("span", "", t("History to bring")));
      const historySelect = el("select");
      for (const [value, label] of [["90", "Last 90 days"], ["all", "Everything"]]) {
        const o = el("option", "", t(label));
        o.value = value;
        historySelect.append(o);
      }
      historyRow.append(historySelect);
      const note = el("p", "imp-note");
      const go = el("button", "imp-go", fmt("Import from {name}", { name: source.name }));
      go.type = "button";
      const progress = el("ul", "imp-progress");
      const extBox = el("div", "imp-ext");
      const passwordBox = el("div", "imp-password");
      detail.append(kindsBox, historyRow, extBox, note, go, progress, passwordBox);

      function selected() {
        return [...kindsBox.querySelectorAll("input:checked")].map((i) => i.value);
      }
      function updateNote() {
        const wantsCsv = selected().includes("passwords") && profile.csvPasswords;
        note.hidden = !wantsCsv;
        note.textContent = wantsCsv
          ? fmt("Passwords come from a file you export first. {steps} Once the rest is in, a button lets you choose the file.", {
            steps: fmt(EXPORT_STEPS[source.family], { name: source.name }),
          })
          : "";
        go.disabled = selected().length === 0;
        historyRow.hidden = source.family !== "gecko" || !selected().includes("history");
      }
      function drawKinds() {
        kindsBox.replaceChildren();
        for (const [kind, label] of KINDS) {
          if (!profile.kinds.includes(kind)) continue;
          const l = el("label", "imp-kind");
          const input = el("input");
          input.type = "checkbox";
          input.value = kind;
          // Everything but form data is on by default.
          input.checked = kind !== "formdata";
          input.addEventListener("change", updateNote);
          l.append(input, el("span", "", t(label)));
          kindsBox.append(l);
        }
        updateNote();
        drawExtensions();
      }

      // Extensions: Firefox-family profiles offer the same ones from
      // addons.mozilla.org, as a ticked list and one button; nothing is
      // installed before the click. Chromium extensions are not Firefox
      // extensions: their names only.
      async function drawExtensions() {
        extBox.replaceChildren();
        const mine = profile;
        if (source.family === "gecko" && profile.extensions?.length) {
          const installed = new Set(
            await load("resource://hune-modules/HuneImportExtensions.sys.mjs")
              .HuneImportExtensions.installedIds(profile.extensions.map((e) => e.id)),
          );
          if (mine !== profile) return;
          const offer = profile.extensions.filter((e) => !installed.has(e.id));
          if (!offer.length) return;
          extBox.append(
            el("h4", "imp-ext-title", t("Extensions")),
            el("p", "imp-note", t("Install the same ones from addons.mozilla.org. Nothing is installed until you click.")),
          );
          const ul = el("ul", "imp-ext-list");
          const rowsById = new Map();
          for (const ext of offer) {
            const li = el("li", "imp-ext-item");
            const l = el("label", "imp-kind");
            const input = el("input");
            input.type = "checkbox";
            input.value = ext.id;
            input.checked = true;
            l.append(input, el("span", "", ext.name));
            const state = el("span", "imp-count");
            li.append(l, state);
            ul.append(li);
            rowsById.set(ext.id, { input, state });
          }
          const install = el("button", "imp-go", t("Install the selected extensions"));
          install.type = "button";
          const updateInstall = () => {
            install.disabled = ![...rowsById.values()].some((r) => r.input.checked && !r.input.disabled);
          };
          ul.addEventListener("change", updateInstall);
          install.addEventListener("click", async () => {
            install.disabled = true;
            const { HuneImportExtensions } = load("resource://hune-modules/HuneImportExtensions.sys.mjs");
            for (const [id, row] of rowsById) {
              if (!row.input.checked || row.input.disabled) continue;
              row.input.disabled = true;
              row.state.textContent = t("Installing…");
              const result = await HuneImportExtensions.install(
                id,
                chromeWindow()?.gBrowser?.selectedBrowser,
              );
              row.state.textContent = t({
                installed: "Installed",
                already: "Installed",
                cancelled: "Skipped",
                unavailable: "Not on addons.mozilla.org",
              }[result] ?? "Something went wrong.");
            }
            updateInstall();
          });
          updateInstall();
          extBox.append(ul, install);
        } else if (profile.extensionNames?.length) {
          extBox.append(
            el("h4", "imp-ext-title", t("Extensions")),
            el("p", "imp-note", t("These Chromium extensions cannot move to Hune. Look for the same ones on addons.mozilla.org.")),
          );
          const ul = el("ul", "imp-ext-list");
          for (const name of profile.extensionNames) ul.append(el("li", "imp-ext-name", name));
          extBox.append(ul);
        }
      }
      drawKinds();

      const rows = new Map();
      let anyDone = false;
      const report = (kind, ok, detailText) => {
        let li = rows.get(kind);
        if (!li) {
          li = el("li", "imp-step");
          li.append(el("span", "imp-dot"), el("span", "imp-label", t(KINDS.find(([k]) => k === kind)?.[1] ?? kind)), el("span", "imp-count"));
          rows.set(kind, li);
          progress.append(li);
        }
        li.dataset.state = ok === null ? "running" : ok === "skipped" ? "skipped" : ok ? "done" : "failed";
        if (ok === true) anyDone = true;
        const count = li.querySelector(".imp-count");
        if (ok === null && typeof detailText !== "number") count.textContent = "";
        else if (typeof detailText === "number") count.textContent = detailText.toLocaleString();
        else count.textContent = detailText ?? "";
      };

      go.addEventListener("click", async () => {
        const kinds = selected();
        if (!kinds.length) return;
        go.disabled = true;
        kindsBox.inert = true;
        // One import at a time: the other sources wait.
        list.inert = true;
        progress.replaceChildren();
        rows.clear();
        anyDone = false;
        const win = chromeWindow();
        try {
          if (source.family === "gecko") {
            await runGecko(source, profile, kinds, win, report, {
              historyDays: historySelect.value === "all" ? null : core.HISTORY_DAYS_DEFAULT,
            });
          } else {
            await runChromium(source, profile, kinds, report);
          }
        } catch (e) {
          console.error("[HuneImport] run", e?.name ?? "error");
        }
        // Whatever happened above, no step stays spinning.
        for (const [kind, li] of rows) {
          if (li.dataset.state === "running") report(kind, false, t("Something went wrong."));
        }
        try {
          if (kinds.includes("passwords") && profile.csvPasswords) {
            // No file picker here: the step starts as skipped and the button
            // below opens it.
            passwordBox.replaceChildren();
            const step = core.createPasswordStep({
              pick: () => pickPasswordFile(win),
              importCsv: importPasswordPath,
              report,
              text: { skipped: t("Skipped"), unreadable: t("This file could not be read.") },
            });
            const choose = el("button", "imp-delete", t("Choose the passwords file"));
            choose.type = "button";
            choose.addEventListener("click", async () => {
              choose.disabled = true;
              let r = null;
              try {
                r = await step.choose();
              } finally {
                choose.disabled = false;
              }
              if (r) {
                choose.remove();
                showCsvResult(passwordBox, r);
                Services.prefs.setBoolPref("hune.import.done", true);
              }
            });
            passwordBox.append(choose);
          }
          if (anyDone) Services.prefs.setBoolPref("hune.import.done", true);
        } finally {
          go.disabled = false;
          kindsBox.inert = false;
          list.inert = false;
          go.textContent = t("Import again");
        }
      });
    }

    if (sources.length === 1) list.querySelector(".imp-source").click();
    else if (sources.length) {
      // The browser used last is the likely one.
      list.querySelector(".imp-source").click();
    }
    return { sources: sources.length, get chosen() { return chosen; } };
  }

  // The first launch window's step (design/refonte/02-first-launch.html):
  // the browsers as tiles with their own icon, then what to bring as ticked
  // rows. Nothing runs before run(): the welcome's "Import and continue".
  // History: 90 days unless the select says everything. Passwords: unticked;
  // ticked, a button asks for the exported file once the rest is in.
  // Extensions are offered in Settings, Import, where their install can
  // ask its permissions in a browser window.
  const WHAT = ["bookmarks", "history", "cookies", "tabs", "passwords"];
  const WHAT_LABELS = {
    bookmarks: "Bookmarks",
    history: "History",
    cookies: "Cookies, to stay signed in",
    tabs: "Open tabs",
    passwords: "Passwords",
  };

  async function mountWelcome(box) {
    sweepCopies();
    box.classList.add("hune-import", "ob-import");
    box.replaceChildren(el("p", "imp-wait", t("Looking for browsers…")));
    let sources = [];
    try {
      const [gecko, chromium] = await Promise.all([geckoSources(), chromiumSources()]);
      sources = [...gecko, ...chromium];
    } catch (e) {
      console.error("[HuneImport] list", e);
    }
    box.replaceChildren();
    const list = el("div", "browsers");
    list.setAttribute("role", "radiogroup");
    list.setAttribute("aria-label", t("Import from"));
    const profileRow = el("label", "imp-profile");
    profileRow.hidden = true;
    const what = el("div", "what imp-kinds");
    const passwordBox = el("div", "imp-password");
    box.append(list, profileRow, what, passwordBox);

    const state = { source: null, profile: null, running: false };
    const controller = {
      get sources() {
        return sources.length;
      },
      /** Kinds ticked for the chosen browser. */
      selected() {
        return [...what.querySelectorAll("input.check:checked")].map((i) => i.value);
      },
      run,
    };
    if (!sources.length) {
      list.append(el("p", "imp-none", t("No other browser found on this computer.")));
      return controller;
    }

    const rows = new Map();
    function report(kind, ok, detailText) {
      const row = rows.get(kind);
      if (!row) return;
      row.dataset.state = ok === null ? "running" : ok === "skipped" ? "skipped" : ok ? "done" : "failed";
      const count = row.querySelector(".imp-count");
      if (typeof detailText === "number") count.textContent = detailText.toLocaleString();
      else if (ok !== null || detailText !== undefined) count.textContent = detailText ?? "";
    }

    function drawWhat() {
      what.replaceChildren();
      rows.clear();
      passwordBox.replaceChildren();
      const { source, profile } = state;
      for (const kind of WHAT) {
        if (!profile.kinds.includes(kind)) continue;
        const row = el("label", "srow imp-kind");
        const input = el("input", "check");
        input.type = "checkbox";
        input.value = kind;
        input.checked = kind !== "passwords";
        const main = el("span", "main");
        main.append(el("span", "t", t(WHAT_LABELS[kind])));
        if (kind === "passwords") {
          main.append(el("span", "d", t("From a CSV file exported from the browser, asked only if ticked")));
        }
        row.append(input, main);
        if (kind === "history" && source.family === "gecko") {
          const select = el("select", "select history-days");
          for (const [value, label] of [["90", "Last 90 days"], ["all", "Everything"]]) {
            const o = el("option", "", t(label));
            o.value = value;
            select.append(o);
          }
          row.append(select);
        }
        const count = el("span", "meta imp-count");
        row.append(count);
        if (kind === "tabs") {
          const mine = profile;
          sessionTabs(profile.session).then((tabs) => {
            if (state.profile === mine && !row.dataset.state) count.textContent = tabs.length.toLocaleString();
          }).catch(() => {});
        }
        rows.set(kind, row);
        what.append(row);
      }
    }

    function pick(source, button) {
      if (state.running) return;
      state.source = source;
      state.profile = source.profiles[0];
      for (const b of list.querySelectorAll(".browser")) {
        b.setAttribute("aria-checked", String(b === button));
      }
      profileRow.replaceChildren();
      profileRow.hidden = source.profiles.length < 2;
      if (source.profiles.length > 1) {
        profileRow.append(el("span", "", t("Profile")));
        const select = el("select", "select");
        source.profiles.forEach((p, i) => {
          const o = el("option", "", [p.name, ago(p.used)].filter(Boolean).join(" · "));
          o.value = String(i);
          select.append(o);
        });
        select.addEventListener("change", () => {
          state.profile = source.profiles[Number(select.value)];
          drawWhat();
        });
        profileRow.append(select);
      }
      drawWhat();
    }

    for (const source of sources) {
      const b = el("button", "browser");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.family = source.family;
      const logo = el("span", "logo lg");
      logo.append(neutralMark());
      browserIcon(source.key).then((url) => {
        if (!url) return;
        const img = document.createElement("img");
        img.alt = "";
        img.src = url;
        logo.replaceChildren(img);
      });
      b.append(
        logo,
        el("span", "name", source.name),
        el("span", "s", source.profiles.length > 1
          ? fmt("{n} profiles", { n: source.profiles.length })
          : t("Main profile")),
      );
      b.addEventListener("click", () => pick(source, b));
      list.append(b);
    }
    // The browser used last is the likely one.
    pick(sources[0], list.querySelector(".browser"));

    /**
     * Imports what is ticked. Resolves to { passwords: true } when the
     * passwords file is still to be chosen (the step stays open for it).
     */
    async function run() {
      const kinds = controller.selected();
      const { source, profile } = state;
      if (!kinds.length || !source || state.running) return { passwords: false };
      state.running = true;
      list.inert = true;
      what.inert = true;
      for (const row of rows.values()) delete row.dataset.state;
      const win = window.browsingContext?.isContent ? chromeWindow() : null;
      try {
        if (source.family === "gecko") {
          const days = what.querySelector(".history-days")?.value;
          await runGecko(source, profile, kinds.filter((k) => k !== "passwords"), win, report, {
            historyDays: days === "all" ? null : core.HISTORY_DAYS_DEFAULT,
          });
        } else {
          await runChromium(source, profile, kinds, report);
        }
      } catch (e) {
        console.error("[HuneImport] run", e?.name ?? "error");
      }
      for (const [kind, row] of rows) {
        if (row.dataset.state === "running") report(kind, false, t("Something went wrong."));
      }
      if ([...rows.values()].some((r) => r.dataset.state === "done")) {
        Services.prefs.setBoolPref("hune.import.done", true);
      }
      state.running = false;
      list.inert = false;
      what.inert = false;
      if (!kinds.includes("passwords") || !profile.csvPasswords) return { passwords: false };
      passwordBox.replaceChildren();
      passwordBox.append(el("p", "imp-note", fmt(
        "Passwords come from a file you export first. {steps}",
        { steps: fmt(EXPORT_STEPS[source.family], { name: source.name }) },
      )));
      const step = core.createPasswordStep({
        pick: () => pickPasswordFile(win ?? window),
        importCsv: importPasswordPath,
        report,
        text: { skipped: t("Skipped"), unreadable: t("This file could not be read.") },
      });
      const choose = el("button", "btn sm", t("Choose the passwords file"));
      choose.type = "button";
      choose.addEventListener("click", async () => {
        choose.disabled = true;
        let r = null;
        try {
          r = await step.choose();
        } finally {
          choose.disabled = false;
        }
        if (r) {
          choose.remove();
          showCsvResult(passwordBox, r);
          Services.prefs.setBoolPref("hune.import.done", true);
        }
      });
      passwordBox.append(choose);
      return { passwords: true };
    }
    return controller;
  }

  // The exported file holds every password in clear text: offer to delete it.
  function showCsvResult(box, r) {
    box.querySelector(".imp-csv")?.remove();
    const p = el("div", "imp-csv");
    p.append(el(
      "p",
      "imp-ok",
      fmt("{added} passwords added, {updated} updated.", { added: r.added, updated: r.updated }),
    ));
    const warn = el("p", "imp-warn", t("The exported file still holds your passwords in clear text."));
    const del = el("button", "imp-delete", t("Delete the file"));
    del.type = "button";
    del.addEventListener("click", async () => {
      try {
        await IOUtils.remove(r.path, { ignoreAbsent: true });
        warn.textContent = t("File deleted.");
        del.remove();
      } catch (_) {
        warn.textContent = t("It could not be deleted; remove it yourself.");
      }
    });
    p.append(warn, del);
    box.append(p);
  }

  globalThis.HuneImport = { mount, mountWelcome, geckoSources, chromiumSources, parseIni };
})();
