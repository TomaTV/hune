// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck
//
// The parts of the importer (pages/import.js) that need no browser API, so
// they are tested on the host (hune/import_test.ts): the history in chunks,
// the extensions of a Firefox-family or Chromium profile, and the passwords
// step that never opens a file picker on its own. Everything read here is
// secret-adjacent: nothing is logged.

export const HISTORY_DAYS_DEFAULT = 90;
export const HISTORY_PAGE_ROWS = 4000;
export const MAX_VISITS_PER_PAGE = 20;
const INSERT_BATCH = 500;

/** Microseconds (the unit of Places) of the oldest visit to import; 0 for all. */
export function historySince(days, now = Date.now()) {
  if (days === null || days === undefined || days === Infinity) return 0;
  return (now - days * 864e5) * 1000;
}

const VALID_URL = /^(https?|ftp):/i;

/**
 * Imports the visits of a source's history without ever holding the whole
 * of it: it asks for `HISTORY_PAGE_ROWS` rows at a time, newest first,
 * inserts them in batches and gives the thread back (`yieldNow`) between
 * every step, so the interface keeps drawing.
 *
 *  - fetchRows(since, after, limit): [{ id, url, title, date, type }], in
 *    the order (date, id) descending, date in microseconds, strictly after
 *    the cursor `after` = { date, id } in that order. Paging on the pair
 *    keeps every visit, even when several share the date at a page's edge.
 *  - insertMany(pages) / insert(page): Places' history insertion.
 *  - transitions: the valid visit types and the one to use for the others.
 *  - onProgress(addedSoFar)
 * Resolves to the number of pages added.
 */
/** @param {{ days?: number | null, onProgress?: (n: number) => void, [k: string]: any }} options */
export async function importHistory({
  days = HISTORY_DAYS_DEFAULT,
  now = Date.now(),
  fetchRows,
  insertMany,
  insert,
  transitions,
  yieldNow = () => new Promise((r) => setTimeout(r, 0)),
  onProgress = () => {},
}) {
  const since = historySince(days, now);
  const valid = new Set(Object.values(transitions.all));
  const seen = new Map();
  const counted = new Set();
  let after = { date: Number.MAX_SAFE_INTEGER, id: Number.MAX_SAFE_INTEGER };
  let added = 0;
  for (;;) {
    const rows = await fetchRows(since, after, HISTORY_PAGE_ROWS);
    if (!rows.length) break;
    const pages = new Map();
    for (const r of rows) {
      const url = r.url;
      if (!VALID_URL.test(url) || url.length > 65536 || !URL.canParse(url)) continue;
      const n = seen.get(url) ?? 0;
      if (n >= MAX_VISITS_PER_PAGE) continue;
      seen.set(url, n + 1);
      let page = pages.get(url);
      if (!page) {
        page = { url, title: r.title ?? undefined, visits: [] };
        pages.set(url, page);
      }
      page.visits.push({
        date: new Date(Math.min(Math.floor(r.date / 1000), now)),
        transition: valid.has(r.type) ? r.type : transitions.link,
      });
    }
    const list = [...pages.values()];
    for (let i = 0; i < list.length; i += INSERT_BATCH) {
      const batch = list.slice(i, i + INSERT_BATCH);
      try {
        await insertMany(batch);
        for (const page of batch) if (!counted.has(page.url)) counted.add(page.url);
        added = counted.size;
      } catch (_) {
        // One bad page rejects its whole batch: put them in one by one.
        for (const page of batch) {
          try {
            await insert(page);
            counted.add(page.url);
            added = counted.size;
          } catch (_) { /* skipped */ }
        }
      }
      onProgress(added);
      await yieldNow();
    }
    const last = rows[rows.length - 1];
    after = { date: last.date, id: last.id };
    if (rows.length < HISTORY_PAGE_ROWS) break;
    await yieldNow();
  }
  return added;
}

// ---------------------------------------------------------- extensions

const AMO_HOSTS = new Set(["addons.mozilla.org", "addons.cdn.mozilla.net"]);

/**
 * The extensions a Firefox-family profile's extensions.json lists that the
 * user installed (not the browser's own, not themes, not disabled ones):
 * [{ id, name }].
 */
export function firefoxExtensions(jsonText) {
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch (_) {
    return [];
  }
  const out = [];
  const seen = new Set();
  for (const a of Array.isArray(data?.addons) ? data.addons : []) {
    if (a?.type !== "extension" || a.location !== "app-profile") continue;
    if (a.userDisabled || a.hidden || a.temporary) continue;
    const id = typeof a.id === "string" ? a.id : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = a.defaultLocale?.name || a.name || id;
    out.push({ id, name: String(name) });
  }
  return out.sort((x, y) => x.name.localeCompare(y.name));
}

/** The addons.mozilla.org API address of an extension, by its id. */
export function amoApiUrl(id) {
  return `https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(id)}/`;
}

/** True for an https address on addons.mozilla.org or its CDN. */
export function isAmoUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && AMO_HOSTS.has(u.hostname);
  } catch (_) {
    return false;
  }
}

/** The .xpi address in an AMO API answer, or null if it is not from AMO. */
export function amoPackageUrl(answer) {
  const url = answer?.current_version?.file?.url;
  return typeof url === "string" && isAmoUrl(url) ? new URL(url).href : null;
}

// Installing the ticked extensions (HuneImportExtensions.sys.mjs runs this).
const XPI_MIME = "application/x-xpinstall";

/**
 * "installed", "already", "unavailable" (not on addons.mozilla.org),
 * "refused" (an address outside addons.mozilla.org), "mismatch" (the
 * package is another add-on: cancelled), "cancelled" (the user said no in
 * the panel) or "failed".
 *
 * deps: AddonManager, fetch, browser (the tab that shows the panel) and
 * principal (the installing principal).
 */
export async function installOne(id, deps) {
  if (await deps.AddonManager.getAddonByID(id)) return "already";

  const res = await deps.fetch(amoApiUrl(id), { credentials: "omit" });
  if (!res.ok) return "unavailable";
  if (!isAmoUrl(res.url)) return "refused";
  const packageUrl = amoPackageUrl(await res.json());
  if (!packageUrl) return "unavailable";

  // The package address may redirect (to the CDN): follow it here and keep
  // the final address, which has to be Mozilla's too.
  const head = await deps.fetch(packageUrl, {
    method: "HEAD",
    credentials: "omit",
  });
  if (!head.ok) return "unavailable";
  if (!isAmoUrl(head.url)) return "refused";

  const install = await deps.AddonManager.getInstallForURL(head.url, {
    telemetryInfo: { source: "hune-import" },
  });
  if (!install) return "failed";

  return await new Promise((resolve) => {
    let mismatch = false;
    const cancelled = () => resolve(mismatch ? "mismatch" : "cancelled");
    install.addListener({
      // The add-on is known once downloaded, before the panel and before
      // anything is installed.
      onDownloadEnded(inst) {
        if (inst.addon?.id !== id) {
          mismatch = true;
          inst.cancel();
        }
      },
      onDownloadCancelled: cancelled,
      onInstallCancelled: cancelled,
      onDownloadFailed: () => resolve("failed"),
      onInstallFailed: () => resolve(mismatch ? "mismatch" : "failed"),
      onInstallEnded: () => resolve("installed"),
    });
    deps.AddonManager.installAddonFromWebpage(
      XPI_MIME,
      deps.browser,
      deps.principal,
      install,
    );
  });
}

/**
 * A Chromium extension's display name from its manifest and, when the name
 * is a message key (__MSG_appName__), its _locales/<lang>/messages.json.
 * Null when it has no readable name or is a theme.
 */
export function chromiumExtensionName(manifest, messages) {
  if (!manifest || typeof manifest !== "object" || manifest.theme) return null;
  const raw = manifest.name;
  if (typeof raw !== "string") return null;
  const m = /^__MSG_(.+)__$/.exec(raw);
  if (!m) return raw.trim() || null;
  if (!messages || typeof messages !== "object") return null;
  const key = Object.keys(messages).find((k) => k.toLowerCase() === m[1].toLowerCase());
  const text = key ? messages[key]?.message : null;
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

/** Names, sorted and without doubles. */
export function uniqueNames(names) {
  return [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

// ---------------------------------------------------------- passwords

/**
 * The passwords that come from a CSV export. Building it opens nothing:
 * the step starts as "skipped" and the picker opens only when the user
 * clicks the button that calls `choose()`.
 *
 *  - pick(): path of the chosen file, or null if none was chosen.
 *  - importCsv(path): { added, updated }
 *  - report(kind, state, detail): state is "skipped", null (running), true
 *    or false.
 */
export function createPasswordStep({ pick, importCsv, report, text }) {
  report("passwords", "skipped", text.skipped);
  return {
    async choose() {
      const path = await pick();
      if (!path) {
        report("passwords", "skipped", text.skipped);
        return null;
      }
      report("passwords", null);
      try {
        const r = await importCsv(path);
        report("passwords", true, r.added + r.updated);
        return { path, ...r };
      } catch (_) {
        report("passwords", false, text.unreadable);
        return null;
      }
    },
  };
}
