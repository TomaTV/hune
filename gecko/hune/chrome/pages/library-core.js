// SPDX-License-Identifier: MPL-2.0
//
// The logic of Hune's history, bookmarks, downloads and passwords pages
// that needs no browser: day headings, history periods, selecting a range of
// lines, the plain wording of a download's state, byte sizes, counting
// bookmarks, spotting reused passwords. Plain functions, so the host tests
// (hune/library_test.ts) run the same file the pages load.

"use strict";

(() => {
  const DAY = 86400000;

  const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  /**
   * Heading of a day: Today, Yesterday, or the weekday and date.
   * Returns [name, date]: "Today" and "jeudi 5 décembre".
   */
  function dayHeading(d, now, lang, t) {
    const date = d.toLocaleDateString(lang, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
    });
    const today = startOfDay(now);
    const day = startOfDay(d);
    if (day.getTime() === today.getTime()) return [t("Today"), date];
    if (day.getTime() === today.getTime() - DAY) return [t("Yesterday"), date];
    return [date, ""];
  }

  /**
   * [begin, end] in ms of a history period, null for no limit. `end` is the
   * end of the period; "all" has neither.
   */
  function periodRange(period, now) {
    const today = startOfDay(now).getTime();
    switch (period) {
      case "today":
        return [today, null];
      case "yesterday":
        return [today - DAY, today];
      case "week":
        return [today - 6 * DAY, null];
      case "month":
        return [today - 29 * DAY, null];
      default:
        return [null, null];
    }
  }

  /** The ids from `anchor` to `target` in the order of `ids`, both included. */
  function selectRange(ids, anchor, target) {
    const a = ids.indexOf(anchor);
    const b = ids.indexOf(target);
    if (b < 0) return [];
    if (a < 0) return [target];
    return ids.slice(Math.min(a, b), Math.max(a, b) + 1);
  }

  /** "2,4 Mo", "184 Mo", "640 Ko": sizes in the page's language. */
  function formatBytes(n, lang, t) {
    const units = [t("B"), t("KB"), t("MB"), t("GB")];
    let i = 0;
    let v = Math.max(0, n);
    while (v >= 1000 && i < units.length - 1) {
      v /= 1000;
      i++;
    }
    const digits = i === 0 || v >= 100 ? 0 : v >= 10 ? 0 : 1;
    const num = v.toLocaleString(lang, {
      maximumFractionDigits: digits,
      minimumFractionDigits: 0,
    });
    return `${num} ${units[i]}`;
  }

  /** "12 s", "3 min" left at `speed` bytes per second. */
  function remaining(left, speed, t) {
    if (!(speed > 0)) return "";
    const s = Math.ceil(left / speed);
    if (s < 60) return t("{n} s left").replace("{n}", String(s));
    return t("{n} min left").replace("{n}", String(Math.ceil(s / 60)));
  }

  function host(url) {
    try {
      const u = new URL(url);
      return u.host || u.protocol.replace(":", "");
    } catch (_) {
      return url ?? "";
    }
  }

  /** The file name of a path, either kind of separator. */
  function baseName(path) {
    return String(path ?? "").split(/[\\/]/).pop();
  }

  /**
   * What the page says about a download (an object like Downloads.sys.mjs's):
   * `state` is running, paused, done, failed, blocked or canceled; `detail`
   * is the line under the name, in plain words; `bad` marks a problem.
   */
  function describeDownload(d, lang, t) {
    const name = baseName(d.target?.path);
    const where = host(d.source?.url);
    const total = d.hasProgress ? d.totalBytes : 0;
    const size = total > 0
      ? formatBytes(total, lang, t)
      : d.currentBytes > 0
      ? formatBytes(d.currentBytes, lang, t)
      : "";
    const join = (...p) => p.filter(Boolean).join(" · ");
    const e = d.error;
    if (e) {
      if (
        e.becauseBlockedByReputationCheck || e.becauseBlockedByParentalControls ||
        e.becauseBlockedByContentAnalysis
      ) {
        const why = e.reputationCheckVerdict === "PotentiallyUnwanted"
          ? t("Blocked: this file may change how your computer behaves")
          : e.reputationCheckVerdict === "Uncommon"
          ? t("Blocked: this file is rarely downloaded and may be unsafe")
          : e.becauseBlockedByParentalControls
          ? t("Blocked: parental controls do not allow this download")
          : t("Blocked: this file is known to be dangerous");
        return { state: "blocked", name, detail: why, bad: true };
      }
      const at = total > 0 && d.currentBytes > 0
        ? Math.min(99, Math.floor(d.currentBytes / total * 100))
        : 0;
      const detail = e.becauseTargetFailed
        ? t("Failed: the file could not be saved to your computer")
        : at > 0
        ? t("Failed: the connection was lost at {n} %").replace("{n}", String(at))
        : t("Failed: the connection was lost");
      return { state: "failed", name, detail, bad: true };
    }
    if (d.canceled) {
      return { state: "canceled", name, detail: t("Canceled"), bad: false };
    }
    if (d.succeeded) {
      return { state: "done", name, detail: join(size, where), bad: false };
    }
    if (d.stopped) {
      return {
        state: "paused",
        name,
        detail: join(t("Paused"), size),
        bad: false,
      };
    }
    const of = total > 0
      ? t("{a} of {b}")
        .replace("{a}", formatBytes(d.currentBytes ?? 0, lang, t))
        .replace("{b}", formatBytes(total, lang, t))
      : d.currentBytes > 0
      ? formatBytes(d.currentBytes, lang, t)
      : t("Starting");
    return {
      state: "running",
      name,
      detail: join(of, total > 0 ? remaining(total - d.currentBytes, d.speed, t) : "", where),
      bad: false,
      percent: total > 0 ? Math.min(100, d.currentBytes / total * 100) : null,
    };
  }

  /** Bookmarks under a Places tree node, folders not counted. */
  function countBookmarks(node) {
    if (!node.children) return node.uri ? 1 : 0;
    let n = 0;
    for (const c of node.children) n += countBookmarks(c);
    return n;
  }

  /** Every bookmark under a node, in tree order. */
  function flattenBookmarks(node, out = []) {
    if (node.children) for (const c of node.children) flattenBookmarks(c, out);
    else if (node.uri) out.push(node);
    return out;
  }

  /** The node with this guid in a tree, or null. */
  function findNode(node, guid) {
    if (node.guid === guid) return node;
    for (const c of node.children ?? []) {
      const found = findNode(c, guid);
      if (found) return found;
    }
    return null;
  }

  /** Guids of the logins that share their password with another login. */
  function reusedLogins(logins) {
    const byPassword = new Map();
    for (const l of logins) {
      if (!l.password) continue;
      const list = byPassword.get(l.password) ?? [];
      list.push(l.guid);
      byPassword.set(l.password, list);
    }
    const reused = new Set();
    for (const list of byPassword.values()) {
      if (list.length > 1) for (const g of list) reused.add(g);
    }
    return reused;
  }

  /** The site a login belongs to: its address without scheme and "www.". */
  function siteOf(origin) {
    return host(origin).replace(/^www\./, "");
  }

  /**
   * Re-authentication before a password is shown, copied, edited or exported.
   * `authenticate()` asks the operating system and resolves true only when the
   * user proved who they are; anything else (false, a throw) refuses. A
   * success is kept for `ttlMs` (Firefox keeps about five minutes), and calls
   * made while a prompt is open share it.
   */
  function createReauth(
    { authenticate, now = Date.now, ttlMs = 5 * 60 * 1000, onExpire, setTimer = setTimeout, clearTimer = clearTimeout },
  ) {
    let until = 0;
    let pending = null;
    let timer = null;
    async function ensure() {
      if (now() < until) return true;
      if (!pending) {
        pending = (async () => {
          try {
            return (await authenticate()) === true;
          } catch (_) {
            return false;
          }
        })().finally(() => {
          pending = null;
        });
      }
      const ok = await pending;
      if (ok) {
        until = now() + ttlMs;
        if (onExpire) {
          if (timer !== null) clearTimer(timer);
          timer = setTimer(() => {
            timer = null;
            until = 0;
            onExpire();
          }, ttlMs);
        }
      }
      return ok;
    }
    function forget() {
      until = 0;
      if (timer !== null) clearTimer(timer);
      timer = null;
    }
    return { ensure, forget };
  }

  /**
   * Clears the clipboard `delay` ms after a copy, only if it still holds the
   * copied text. The text is held in the timer's closure and dropped after.
   * A clipboard that cannot be read is left alone.
   */
  function scheduleClipboardClear(
    text,
    { read, clear, setTimer = setTimeout, clearTimer = clearTimeout, delay = 30000 },
  ) {
    let held = text;
    let timer = null;
    function run() {
      if (held === null) return;
      try {
        if (held !== "" && read() === held) clear();
      } catch (_) {
        // unreadable: do not wipe something that may not be ours
      } finally {
        held = null;
      }
    }
    timer = setTimer(run, delay);
    /** Clears now (the page is closing) and cancels the timer. */
    return {
      flush() {
        if (timer !== null) clearTimer(timer);
        timer = null;
        run();
      },
    };
  }

  globalThis.HuneLibraryCore = {
    createReauth,
    scheduleClipboardClear,
    dayKey,
    dayHeading,
    periodRange,
    selectRange,
    formatBytes,
    describeDownload,
    countBookmarks,
    flattenBookmarks,
    findNode,
    reusedLogins,
    siteOf,
    host,
    baseName,
  };
})();
