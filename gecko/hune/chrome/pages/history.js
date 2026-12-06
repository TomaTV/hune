// SPDX-License-Identifier: MPL-2.0
//
// Hune's history page (hune://history, about:history): every visit, newest
// first, one 32 px line per page and day under the day's heading; search by
// title or address, a period, open and delete on hover, several lines at
// once, and a sheet to clear a period. Reads Places read-only; removals go
// through PlacesUtils.history. design/refonte/05-history.html.

"use strict";

(async () => {
  const { t, open, el, ibtn, icon, favicon, pageHead, searchField, select } =
    globalThis.HuneLibrary;
  const core = globalThis.HuneLibraryCore;
  const { PlacesUtils } = ChromeUtils.importESModule(
    "resource://gre/modules/PlacesUtils.sys.mjs",
  );
  const lang = globalThis.HuneI18n?.lang ?? "en";

  const list = document.getElementById("list");
  const more = document.getElementById("more");
  const nothing = document.getElementById("nothing");
  const PAGE = 400;
  const PERIODS = [
    ["all", "All time"],
    ["today", "Today"],
    ["yesterday", "Yesterday"],
    ["week", "Last 7 days"],
    ["month", "Last 30 days"],
  ];

  let offset = 0;
  let query = "";
  let period = "all";
  let lastDay = "";
  let group = null;
  const seen = new Set();
  /** Addresses of the lines drawn, in order (for Shift+click ranges). */
  let urls = [];
  let selecting = false;
  const picked = new Set();
  let anchor = null;

  const time = (d) =>
    d.toLocaleTimeString(lang, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });

  // Each reset starts a new turn; a load from an older turn drops its rows.
  let turn = 0;
  let loading = null;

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
    const [begin, end] = core.periodRange(period, new Date());
    const params = { limit: PAGE, offset };
    if (like) params.like = like;
    if (begin !== null) params.begin = begin * 1000;
    if (end !== null) params.end = end * 1000;
    const rows = await db.executeCached(
      `SELECT p.url, p.title, v.visit_date
         FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id
        WHERE p.hidden = 0 AND v.visit_type NOT IN (0, 4, 7, 8, 9)
          ${like ? "AND (p.title LIKE :like ESCAPE '/' OR p.url LIKE :like ESCAPE '/')" : ""}
          ${begin !== null ? "AND v.visit_date >= :begin" : ""}
          ${end !== null ? "AND v.visit_date < :end" : ""}
        ORDER BY v.visit_date DESC LIMIT :limit OFFSET :offset`,
      params,
    );
    if (myTurn !== turn) return;
    offset += rows.length;
    const now = new Date();
    for (const r of rows) {
      const url = r.getResultByName("url");
      const date = new Date(r.getResultByName("visit_date") / 1000);
      const day = core.dayKey(date);
      if (seen.has(day + " " + url)) continue;
      seen.add(day + " " + url);
      if (day !== lastDay) {
        lastDay = day;
        const [name, rest] = core.dayHeading(date, now, lang, t);
        const h = el("div", "dhead", name);
        if (rest) h.append(el("span", "", rest));
        group = el("div", "group");
        list.append(h, group);
      }
      urls.push(url);
      group.append(
        line(url, r.getResultByName("title"), time(date)),
      );
    }
    more.hidden = rows.length < PAGE;
    nothing.hidden = list.children.length > 0;
  }

  function line(url, title, when) {
    const row = el("div", "drow");
    row.tabIndex = 0;
    row.dataset.url = url;
    const box = el("span", "check");
    box.append(icon("check", "s14"));
    box.hidden = !selecting;
    const name = title || core.host(url) || url;
    const d = el("span", "d", core.host(url));
    d.title = url;
    row.append(
      box,
      el("span", "time", when),
      favicon(url),
      el("span", "t", name),
      d,
    );
    const acts = el("span", "acts");
    acts.append(
      ibtn("plus", "Open in a new tab", () => open(url, { ctrlKey: true }), "xs"),
      ibtn("trash", "Remove from history", async () => {
        await PlacesUtils.history.remove(url);
        picked.delete(url);
        reset();
      }, "xs"),
    );
    row.append(acts);
    paint(row);
    row.addEventListener("click", (e) => click(e, url));
    row.addEventListener("auxclick", (e) => {
      if (e.button === 1 && !selecting) open(url, e);
    });
    row.addEventListener("keydown", (e) => {
      if (e.target !== row) return;
      if (e.key === "Enter") click(e, url);
      if (e.key === " ") {
        e.preventDefault();
        toggle(url, e.shiftKey);
      }
    });
    return row;
  }

  function paint(row) {
    const on = picked.has(row.dataset.url);
    row.classList.toggle("sel", on);
    row.setAttribute("aria-selected", String(on));
    const box = row.querySelector(".check");
    box.classList.toggle("on", on);
    box.hidden = !selecting;
  }

  function paintAll() {
    for (const row of list.querySelectorAll(".drow")) paint(row);
    drawHead();
  }

  function click(e, url) {
    if (selecting) {
      toggle(url, e.shiftKey);
    } else if (e.ctrlKey || e.metaKey || e.shiftKey) {
      selecting = true;
      toggle(url, e.shiftKey);
    } else {
      open(url, e);
    }
  }

  function toggle(url, range) {
    if (range && anchor) {
      for (const u of core.selectRange(urls, anchor, url)) picked.add(u);
    } else if (picked.has(url)) {
      picked.delete(url);
      anchor = url;
    } else {
      picked.add(url);
      anchor = url;
    }
    if (range) anchor = url;
    paintAll();
  }

  function endSelecting() {
    selecting = false;
    picked.clear();
    anchor = null;
    paintAll();
  }

  // ----- The header: tools, or the selection bar.

  const head = document.getElementById("head");
  const search = searchField("Search history", (q) => {
    query = q;
    reset();
  });
  const periodSelect = select(PERIODS, period, (v) => {
    period = v;
    reset();
  });

  function drawHead() {
    head.textContent = "";
    let tools;
    if (selecting && picked.size > 0) {
      const bar = el("span", "selbar");
      bar.append(
        el("b", "", t("{n} selected").replace("{n}", String(picked.size))),
      );
      const none = el("button", "btn quiet", t("Deselect all"));
      none.type = "button";
      none.addEventListener("click", endSelecting);
      const del = el("button", "btn danger");
      del.type = "button";
      del.append(icon("trash", "s14"), t("Delete"));
      del.addEventListener("click", async () => {
        await PlacesUtils.history.remove([...picked]);
        endSelecting();
        reset();
      });
      bar.append(none, del);
      tools = [bar];
    } else {
      const pick = ibtn("check", "Select several", () => {
        if (selecting) endSelecting();
        else {
          selecting = true;
          paintAll();
        }
      }, "boxed md");
      pick.setAttribute("aria-pressed", String(selecting));
      tools = [
        search.field,
        periodSelect,
        pick,
        ibtn("trash", "Clear history…", openSheet, "boxed md"),
      ];
    }
    head.append(pageHead("History", "", tools).head);
  }

  function reset() {
    turn++;
    offset = 0;
    lastDay = "";
    group = null;
    urls = [];
    seen.clear();
    list.textContent = "";
    load();
  }

  more.addEventListener("click", () => load());

  // ----- The sheet that clears a period.

  const sheet = document.getElementById("sheet");
  const RANGES = [
    ["hour", "Last hour"],
    ["today", "Today"],
    ["week", "Last 7 days"],
    ["all", "Everything"],
  ];
  let clearRange = "hour";
  document.getElementById("sheet-range").append(
    select(RANGES, clearRange, (v) => clearRange = v),
  );
  const closeSheet = () => {
    sheet.hidden = true;
  };
  function openSheet() {
    sheet.hidden = false;
    document.getElementById("sheet-ok").focus();
  }
  document.getElementById("sheet-cancel").addEventListener("click", closeSheet);
  sheet.addEventListener("click", (e) => {
    if (e.target === sheet) closeSheet();
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!sheet.hidden) closeSheet();
      else if (selecting) endSelecting();
    }
  });
  document.getElementById("sheet-ok").addEventListener("click", async () => {
    const now = new Date();
    if (clearRange === "all") {
      await PlacesUtils.history.clear();
    } else {
      const begin = clearRange === "hour"
        ? new Date(now.getTime() - 3600000)
        : new Date(core.periodRange(clearRange, now)[0]);
      await PlacesUtils.history.removeVisitsByFilter({
        beginDate: begin,
        endDate: now,
      });
    }
    closeSheet();
    reset();
  });

  drawHead();
  reset();
})();
