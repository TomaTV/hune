// SPDX-License-Identifier: MPL-2.0
//
// Hune's memory page (about:usage, hune://memory): how much memory Hune
// uses, split by space, which tabs take it, and a way to give it back, all
// on this page. Reads the process list every five seconds
// (ChromeUtils.requestProcInfo); a tab's share is its process's memory
// divided by the tabs that process holds (one process per site). Spaces are
// read only (HuneMemoryCore.mjs). Sleeping a tab is Firefox's own unload:
// the tab stays, its page is dropped and comes back when the tab is opened.

"use strict";

(async () => {
  const core = ChromeUtils.importESModule(
    "resource://hune-modules/HuneMemoryCore.mjs",
  );
  const t = globalThis.HuneI18n?.t ?? ((s) => s);
  const lang = globalThis.HuneI18n?.lang ?? "en";
  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);

  const dark = matchMedia("(prefers-color-scheme: dark)");
  function applyTheme() {
    const m = Services.prefs.getStringPref("hune.theme.mode", "system");
    root.setAttribute(
      "hune-theme",
      m === "day" || m === "night" ? m : (dark.matches ? "night" : "day"),
    );
  }
  applyTheme();
  dark.addEventListener("change", applyTheme);
  Services.prefs.addObserver("hune.theme.mode", applyTheme);

  const number = (n, digits) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(n);
  const unit = (bytes) => t(bytes >= 1e9 ? "GB" : "MB");
  const amount = (bytes) =>
    number(bytes >= 1e9 ? bytes / 1e9 : bytes / 1e6, bytes >= 1e9 ? 1 : 0);
  // " Go" and " Mo" in French: the unit is a word of the language.
  const mb = (bytes) => `${amount(bytes)} ${unit(bytes)}`;
  const fill = (text, values) =>
    Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, v), text);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function windows() {
    return [...Services.wm.getEnumerator("navigator:browser")].filter((w) =>
      !w.closed && w.gBrowser
    );
  }
  const allTabs = () => windows().flatMap((w) => [...w.gBrowser.tabs]);
  const self = () =>
    window.browsingContext.top.embedderElement?.ownerDocument?.defaultView?.gBrowser
      ?.getTabForBrowser(window.browsingContext.top.embedderElement);

  async function measure() {
    const info = await ChromeUtils.requestProcInfo();
    const byWindow = new Map(); // outerWindowId -> pid
    const procs = new Map(); // pid -> bytes
    let total = info.memory ?? 0;
    for (const p of info.children ?? []) {
      total += p.memory ?? 0;
      procs.set(p.pid, p.memory ?? 0);
      for (const w of p.windows ?? []) byWindow.set(w.outerWindowId, p.pid);
    }
    const rows = allTabs().map((tab) => {
      const browser = tab.linkedBrowser;
      const asleep = tab.hasAttribute("pending") || !browser?.isConnected;
      return {
        tab,
        asleep,
        spaceId: tab.getAttribute("floorpWorkspaceId") ?? "",
        pid: asleep ? null : (byWindow.get(browser.outerWindowID) ?? null),
      };
    });
    const shares = core.shareMemory(rows, procs);
    rows.forEach((r, i) => r.memory = shares[i]);
    return { total, rows };
  }

  // Memory given back by tabs put to sleep from this page, measured: Hune's
  // whole memory (all processes) just before, and once the pages are gone.
  // Kept on the default branch: for this session only, never saved.
  const GIVEN_PREF = "hune.usage.givenBackMB";
  const defaults = Services.prefs.getDefaultBranch("");
  const givenBack = () => defaults.getIntPref(GIVEN_PREF, 0);
  async function totalMemory() {
    const info = await ChromeUtils.requestProcInfo();
    return (info.memory ?? 0) +
      (info.children ?? []).reduce((sum, p) => sum + (p.memory ?? 0), 0);
  }

  async function sleep(tabs) {
    if (!tabs.length) return;
    const before = await totalMemory();
    const byWin = new Map();
    for (const tab of tabs) {
      const w = tab.ownerDocument.defaultView;
      if (!byWin.has(w)) byWin.set(w, []);
      byWin.get(w).push(tab);
    }
    await Promise.all([...byWin].map(([w, list]) =>
      Promise.resolve(w.gBrowser.explicitUnloadTabs(list)).catch((e) =>
        console.error("[HuneMemory]", e)
      )
    ));
    // Processes give memory back over a moment: measured after 3 s.
    await new Promise((r) => setTimeout(r, 3000));
    const after = await totalMemory();
    const freed = Math.max(0, Math.round((before - after) / 1e6));
    defaults.setIntPref(GIVEN_PREF, givenBack() + freed);
    redraw();
  }

  // Sites that never sleep (Settings > Tabs & spaces), the same list.
  const UNLOAD_PREF = "hune.tabs.autoUnload";
  function readUnload() {
    try {
      return JSON.parse(Services.prefs.getStringPref(UNLOAD_PREF, "{}"));
    } catch (_) {
      return {};
    }
  }
  function hostOf(url) {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, "") : "";
    } catch (_) {
      return "";
    }
  }
  function setAwake(host, on) {
    const u = readUnload();
    const list = Array.isArray(u.excludePatterns) ? u.excludePatterns : [];
    u.excludePatterns = on
      ? [...new Set([...list, host])]
      : list.filter((p) => p !== host);
    Services.prefs.setStringPref(UNLOAD_PREF, JSON.stringify(u));
    setTimeout(redraw, 300);
  }

  // Tabs that can go to sleep: not the one shown, not this page, not
  // pinned, playing sound, sharing the screen or kept awake.
  function sleepable(tab, me) {
    return tab !== me && !tab.selected && !tab.pinned &&
      !tab.hasAttribute("pending") && !tab.hasAttribute("soundplaying") &&
      !tab.hasAttribute("sharing") &&
      tab.getAttribute("floorp-auto-unload-excluded") !== "true";
  }

  const MOON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13 9.6A5.2 5.2 0 0 1 6.4 3a5.2 5.2 0 1 0 6.6 6.6z"/></svg>';
  const SUN =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="2.6"/><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M3.6 12.4l1-1M11.4 4.6l1-1"/></svg>';

  function iconButton(svg, tip, onClick) {
    const b = el("button", "ib xs");
    b.type = "button";
    b.innerHTML = svg;
    b.dataset.tip = tip;
    b.setAttribute("aria-label", tip);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  }

  function tabRow(r, awakeList, me) {
    const url = r.tab.linkedBrowser?.currentURI?.spec ?? "";
    const host = hostOf(url);
    // Kept awake by a site in the list (the exact host or a parent).
    const kept = r.tab.getAttribute("floorp-auto-unload-excluded") === "true" ||
      (host && awakeList.some((p) => host === p || host.endsWith(`.${p}`)));
    const row = el("div", "row" + (r.asleep ? " asleep" : ""));
    const fav = el("span", "fav");
    if (/^https?:/.test(url)) {
      const img = el("img");
      img.alt = "";
      img.src = `page-icon:${url}`;
      img.addEventListener("error", () => img.remove());
      fav.append(img);
    }
    const main = el("div", "main");
    main.append(el("span", "t", r.tab.label));
    main.tabIndex = 0;
    const open = () => {
      // The row may be up to 5 s old: the tab may be gone.
      if (!r.tab.isConnected || r.tab.closing) return redraw();
      r.tab.ownerDocument.defaultView.focus();
      r.tab.ownerDocument.defaultView.gBrowser.selectedTab = r.tab;
    };
    main.addEventListener("click", open);
    main.addEventListener("keydown", (e) => {
      if (e.key === "Enter") open();
    });
    row.append(fav, main);
    const acts = el("span", "acts");
    if (host && !r.asleep) {
      acts.append(
        kept
          ? iconButton(SUN, t("Let this site sleep"), () => setAwake(host, false))
          : iconButton(SUN, t("Keep this site awake"), () => setAwake(host, true)),
      );
    }
    if (!r.asleep && !r.tab.selected && r.tab !== me) {
      acts.append(iconButton(MOON, t("Put to sleep"), () => void sleep([r.tab])));
    }
    row.append(acts);
    if (r.asleep) row.append(el("span", "tag", t("Asleep")));
    else if (r.tab.hasAttribute("soundplaying")) {
      row.append(el("span", "tag sand", t("Sound")));
    } else if (kept) row.append(el("span", "tag", t("Kept awake")));
    row.append(el("span", "mb", r.asleep ? "" : r.pid == null ? t("Built in") : mb(r.memory)));
    return row;
  }

  let measuredAt = 0;

  async function draw() {
    const { total, rows } = await measure();
    measuredAt = performance.now();
    tick();
    const { spaces, defaultId } = core.readSpaces(Services.prefs);
    const report = core.buildReport({
      total,
      tabs: rows,
      spaces,
      defaultId,
    });
    const named = report.groups.length > 1 || report.groups[0].name;

    const big = $("total");
    big.textContent = amount(total);
    big.append(el("small", "", unit(total)));

    const what = $("what");
    what.textContent = "";
    const tabsText = fill(
      t(report.tabCount === 1 ? "{n} tab" : "{n} tabs"),
      { n: report.tabCount },
    );
    what.append(t("All of Hune right now: "));
    if (named) {
      what.append(
        el(
          "b",
          "",
          fill(
            t(report.groups.length === 1 ? "your {n} space" : "your {n} spaces"),
            { n: report.groups.length },
          ),
        ),
        ", ",
      );
    }
    what.append(`${tabsText}, ${t("the interface and the extensions.")}`);
    const age = el("span", "mono");
    age.id = "age";
    what.append(age);
    tick();

    const stack = $("stack");
    const legend = $("legend");
    stack.textContent = "";
    legend.textContent = "";
    const segments = [
      ...report.groups.map((g, i) => ({
        label: g.name || t("Tabs"),
        bytes: g.memory,
        color: g.color ?? FALLBACK[i % FALLBACK.length],
      })),
      { label: t("Hune and extensions"), bytes: report.other, color: "var(--line-strong)" },
    ];
    for (const s of segments) {
      if (s.bytes > 0) {
        const i = el("i");
        i.style.flex = String(s.bytes);
        i.style.background = s.color;
        i.title = `${s.label}: ${mb(s.bytes)}`;
        stack.append(i);
      }
      const item = el("span");
      const swatch = el("i");
      swatch.style.background = s.color;
      item.append(swatch, s.label + " ", el("b", "", mb(s.bytes)));
      legend.append(item);
    }

    const given = givenBack();
    $("given").hidden = !given;
    $("given").textContent = fill(
      t("Given back by sleeping tabs since Hune started, measured: {size}"),
      { size: mb(given * 1e6) },
    );

    const awakeList = readUnload().excludePatterns ?? [];
    const me = self();
    const list = $("list");
    list.textContent = "";
    report.groups.forEach((g, i) => {
      const head = el("div", "gh");
      const dot = el("span", "dot");
      dot.style.setProperty("--ink", g.color ?? FALLBACK[i % FALLBACK.length]);
      head.append(dot);
      if (named) head.append(g.name || t("Tabs"));
      const asleepAll = g.tabs.length && !g.awake;
      const count = fill(
        t(g.tabs.length === 1 ? "{n} tab" : "{n} tabs"),
        { n: g.tabs.length },
      );
      head.append(
        el(
          "span",
          "mono",
          `${mb(g.memory)} · ${asleepAll ? fill(t("{n} tabs, all asleep"), { n: g.tabs.length }) : count}`,
        ),
        el("span", "sp"),
      );
      const targets = g.tabs.filter((r) => sleepable(r.tab, me)).map((r) => r.tab);
      if (targets.length) {
        const all = el("button", "btn sm quiet", t("Put all to sleep"));
        all.type = "button";
        all.addEventListener("click", () => void sleep(targets));
        head.append(all);
      }
      list.append(head);
      if (g.tabs.length) {
        const box = el("div", "list");
        for (const r of g.tabs) box.append(tabRow(r, awakeList, me));
        list.append(box);
      }
    });
  }

  // The colours of the tokens, for spaces that were never given a look.
  const FALLBACK = [
    "var(--sp-sand-ink)",
    "var(--sp-sage-ink)",
    "var(--sp-rose-ink)",
    "var(--sp-dusk-ink)",
  ];

  function tick() {
    const age = $("age");
    if (!age || !measuredAt) return;
    const s = Math.max(0, Math.round((performance.now() - measuredAt) / 1000));
    age.textContent = fill(
      t("measured {n} s ago · updated every 5 s"),
      { n: s },
    );
  }

  $("sleep-others").addEventListener("click", () => {
    const me = self();
    sleep(allTabs().filter((tab) => sleepable(tab, me))).catch((e) =>
      console.error("[HuneMemory]", e)
    );
    setTimeout(redraw, 300);
  });

  const redraw = () => draw().catch((e) => console.error("[HuneMemory]", e));
  redraw();
  // Not while a row has the keyboard focus or the pointer: a redraw
  // would drop the focus or a click.
  const list = $("list");
  const timer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (list.contains(document.activeElement) || list.matches(":hover")) return;
    redraw();
  }, 5000);
  const ticker = setInterval(tick, 1000);
  addEventListener("unload", () => {
    clearInterval(timer);
    clearInterval(ticker);
    Services.prefs.removeObserver("hune.theme.mode", applyTheme);
  });
})();
