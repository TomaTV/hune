// SPDX-License-Identifier: MPL-2.0
//
// Hune's memory page (about:usage, hune://memory): how much memory Hune
// uses, which tabs take it, and a way to give it back. Reads the process
// list every two seconds (ChromeUtils.requestProcInfo); a tab's share is
// its process's memory divided by the tabs that process holds (one process
// per site). Sleeping a tab is Firefox's own unload: the tab stays, its
// page is dropped and comes back when the tab is opened.

"use strict";

(async () => {
  const { t, nav, entry } = globalThis.HuneLibrary;
  const lang = globalThis.HuneI18n?.lang ?? "en";
  nav("about:usage");
  const list = document.getElementById("list");

  const mb = (bytes) =>
    new Intl.NumberFormat(lang, {
      maximumFractionDigits: bytes >= 1e9 ? 1 : 0,
    }).format(bytes >= 1e9 ? bytes / 1e9 : bytes / 1e6) +
    // " Go" and " Mo" in French: the unit is a word of the language.
    " " + t(bytes >= 1e9 ? "GB" : "MB");

  function windows() {
    return [...Services.wm.getEnumerator("navigator:browser")].filter((w) =>
      !w.closed && w.gBrowser
    );
  }
  const allTabs = () => windows().flatMap((w) => [...w.gBrowser.tabs]);
  const self = () =>
    window.browsingContext.top.embedderElement?.ownerDocument?.defaultView?.gBrowser
      ?.getTabForBrowser(window.browsingContext.top.embedderElement);

  let previous = new Map(); // pid -> cpuTime (ns)
  let previousAt = 0;

  async function measure() {
    const info = await ChromeUtils.requestProcInfo();
    const now = performance.now();
    const byWindow = new Map(); // outerWindowId -> process
    const tabsIn = new Map(); // pid -> tab count
    let total = info.memory ?? 0;
    const cpu = new Map();
    for (const p of info.children ?? []) {
      total += p.memory ?? 0;
      for (const w of p.windows ?? []) byWindow.set(w.outerWindowId, p);
      if (previousAt && previous.has(p.pid)) {
        const used = (p.cpuTime - previous.get(p.pid)) / 1e6; // ms
        cpu.set(p.pid, Math.max(0, used / (now - previousAt)));
      }
    }
    previous = new Map((info.children ?? []).map((p) => [p.pid, p.cpuTime]));
    previousAt = now;

    const rows = [];
    for (const tab of allTabs()) {
      const browser = tab.linkedBrowser;
      const asleep = tab.hasAttribute("pending") || !browser?.isConnected;
      const proc = asleep ? null : byWindow.get(browser.outerWindowID);
      if (proc) tabsIn.set(proc.pid, (tabsIn.get(proc.pid) ?? 0) + 1);
      rows.push({ tab, asleep, proc });
    }
    for (const r of rows) {
      r.memory = r.proc ? r.proc.memory / (tabsIn.get(r.proc.pid) || 1) : 0;
      r.cpu = r.proc ? (cpu.get(r.proc.pid) ?? 0) / (tabsIn.get(r.proc.pid) || 1) : 0;
    }
    rows.sort((a, b) => (a.asleep - b.asleep) || (b.memory - a.memory));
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
  // Floorp's inactivity timer counts its own sleeps (not measured).
  function autoSlept() {
    try {
      return JSON.parse(
        defaults.getStringPref("hune.tabs.autoUnload.stats", "{}"),
      ).unloadCount ?? 0;
    } catch (_) {
      return 0;
    }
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
        console.error("[HuneUsage]", e)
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

  async function draw() {
    const { total, rows } = await measure();
    document.getElementById("total").textContent = mb(total);
    document.getElementById("awake").textContent = String(
      rows.filter((r) => !r.asleep).length,
    );
    document.getElementById("asleep").textContent = String(
      rows.filter((r) => r.asleep).length,
    );
    document.getElementById("given").textContent = mb(givenBack() * 1e6);
    const auto = autoSlept();
    document.getElementById("given-auto").hidden = !auto;
    document.getElementById("given-auto").textContent = t(
      auto === 1 ? "and 1 tab put to sleep automatically" : "and {n} tabs put to sleep automatically",
    ).replace("{n}", String(auto));
    const awakeList = readUnload().excludePatterns ?? [];
    const group = document.createElement("div");
    group.className = "group";
    const me = self();
    for (const r of rows) {
      const url = r.tab.linkedBrowser?.currentURI?.spec ?? "";
      const host = hostOf(url);
      // Kept awake by a site in the list (the exact host or a parent).
      const kept = r.tab.getAttribute("floorp-auto-unload-excluded") === "true" ||
        (host && awakeList.some((p) => host === p || host.endsWith(`.${p}`)));
      const canSleep = !r.asleep && !r.tab.selected && r.tab !== me;
      const row = entry({
        title: r.tab.label,
        url,
        when: r.asleep
          ? t("Asleep")
          : !r.proc
          ? t("Built in")
          : mb(r.memory) + (r.cpu >= 0.01 ? ` · ${Math.round(r.cpu * 100)}%` : ""),
        tools: [
          ...(canSleep ? [["Put to sleep", "sleep", () => void sleep([r.tab])]] : []),
          ...(host && !r.asleep
            ? [kept
              ? ["Let this site sleep", "awake", () => setAwake(host, false)]
              : ["Keep this site awake", "awake", () => setAwake(host, true)]]
            : []),
        ],
        onOpen: () => {
          // The row may be up to 2 s old: the tab may be gone.
          if (!r.tab.isConnected || r.tab.closing) return redraw();
          r.tab.ownerDocument.defaultView.focus();
          r.tab.ownerDocument.defaultView.gBrowser.selectedTab = r.tab;
        },
      });
      if (r.asleep) row.classList.add("asleep");
      if (kept) row.classList.add("kept");
      group.append(row);
    }
    list.textContent = "";
    list.append(group);
  }

  document.getElementById("sleep-others").addEventListener("click", () => {
    const me = self();
    sleep(allTabs().filter((tab) =>
      tab !== me && !tab.selected && !tab.pinned &&
      !tab.hasAttribute("pending") && !tab.hasAttribute("soundplaying") &&
      !tab.hasAttribute("sharing") &&
      tab.getAttribute("floorp-auto-unload-excluded") !== "true"
    )).catch((e) => console.error("[HuneUsage]", e));
    setTimeout(redraw, 300);
  });

  const redraw = () => draw().catch((e) => console.error("[HuneUsage]", e));
  redraw();
  // Not while a row has the keyboard focus or the pointer: a redraw
  // would drop the focus or a click.
  const timer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (list.contains(document.activeElement) || list.matches(":hover")) return;
    redraw();
  }, 2000);
  addEventListener("unload", () => clearInterval(timer));
})();
