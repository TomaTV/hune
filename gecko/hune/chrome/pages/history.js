// SPDX-License-Identifier: MPL-2.0
//
// Hune's history page (about:history): every visit, newest first, grouped
// by day, one row per page and day; search by title or address; remove a
// page; clear recent history through Firefox's own dialog. Reads Places
// (the history database) read-only; removals go through PlacesUtils.

"use strict";

(async () => {
  const { t, open, nav, entry, onSearch, chromeWindow } = globalThis.HuneLibrary;
  const { PlacesUtils } = ChromeUtils.importESModule(
    "resource://gre/modules/PlacesUtils.sys.mjs",
  );
  const lang = globalThis.HuneI18n?.lang ?? "en";

  nav("about:history");
  const list = document.getElementById("list");
  const more = document.getElementById("more");
  const filter = document.getElementById("filter");
  const PAGE = 400;
  let offset = 0;
  let query = "";
  let lastDay = "";
  let group = null;
  const seen = new Set();

  const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  function dayLabel(d) {
    const today = new Date();
    const yesterday = new Date(today.getTime() - 86400000);
    if (dayKey(d) === dayKey(today)) return t("Today");
    if (dayKey(d) === dayKey(yesterday)) return t("Yesterday");
    return d.toLocaleDateString(lang, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: d.getFullYear() === today.getFullYear() ? undefined : "numeric",
    });
  }
  const time = (d) =>
    d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });

  // Each reset starts a new turn; a load from an older turn drops its rows.
  let turn = 0;
  let loading = null;

  // One load at a time: "Load more" clicked twice waits for the first.
  function load() {
    loading = (loading ?? Promise.resolve())
      .then(() => loadPage(turn))
      .catch((e) => console.error("[HuneHistory]", e));
    return loading;
  }

  async function loadPage(myTurn) {
    const db = await PlacesUtils.promiseDBConnection();
    const like = query
      ? "%" + query.replace(/[/%_]/g, (c) => "/" + c) + "%"
      : null;
    const rows = await db.executeCached(
      `SELECT p.url, p.title, v.visit_date
         FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id
        WHERE p.hidden = 0 AND v.visit_type NOT IN (0, 4, 7, 8, 9)
          ${like ? "AND (p.title LIKE :like ESCAPE '/' OR p.url LIKE :like ESCAPE '/')" : ""}
        ORDER BY v.visit_date DESC LIMIT :limit OFFSET :offset`,
      like
        ? { like, limit: PAGE, offset }
        : { limit: PAGE, offset },
    );
    if (myTurn !== turn) return;
    offset += rows.length;
    for (const r of rows) {
      const url = r.getResultByName("url");
      const date = new Date(r.getResultByName("visit_date") / 1000);
      const day = dayKey(date);
      if (seen.has(day + " " + url)) continue;
      seen.add(day + " " + url);
      if (day !== lastDay) {
        lastDay = day;
        const section = document.createElement("section");
        const h = document.createElement("h2");
        h.textContent = dayLabel(date);
        group = document.createElement("div");
        group.className = "group";
        section.append(h, group);
        list.append(section);
      }
      group.append(entry({
        title: r.getResultByName("title"),
        url,
        when: time(date),
        onOpen: (e) => open(url, e),
        tools: [
          ["Open in a new tab", "open", () => open(url, { ctrlKey: true })],
          ["Remove from history", "remove", async (row) => {
            await PlacesUtils.history.remove(url);
            const g = row.parentNode;
            row.remove();
            if (g && !g.children.length) {
              g.parentNode.remove();
              // The next page may hold more of that day: a new heading.
              if (g === group) {
                group = null;
                lastDay = "";
              }
            }
            document.getElementById("nothing").hidden = list.children.length > 0;
          }],
        ],
      }));
    }
    more.hidden = rows.length < PAGE;
    document.getElementById("nothing").hidden = list.children.length > 0;
  }

  function reset(q) {
    turn++;
    query = q;
    offset = 0;
    lastDay = "";
    group = null;
    seen.clear();
    list.textContent = "";
    load();
  }

  onSearch(filter, reset);
  more.addEventListener("click", () => load());
  document.getElementById("clear").addEventListener("click", () => {
    // Firefox's "Clear recent history" dialog (time range, what to clear).
    const win = chromeWindow();
    const { Sanitizer } = ChromeUtils.importESModule(
      "resource:///modules/Sanitizer.sys.mjs",
    );
    Sanitizer.showUI(win);
  });
  reset("");
})();
