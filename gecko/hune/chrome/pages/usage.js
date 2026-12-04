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
    (bytes >= 1e9 ? " GB" : " MB");

  function windows() {
    return [...Services.wm.getEnumerator("navigator:browser")].filter((w) =>
      !w.closed && w.gBrowser
    );
  }
  const allTabs = () => windows().flatMap((w) => [...w.gBrowser.tabs]);
  const self = () =>
    window.browsingContext.top.embedderElement?.ownerGlobal?.gBrowser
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

  function sleep(tabs) {
    const byWin = new Map();
    for (const tab of tabs) {
      const w = tab.ownerGlobal;
      if (!byWin.has(w)) byWin.set(w, []);
      byWin.get(w).push(tab);
    }
    for (const [w, list] of byWin) {
      Promise.resolve(w.gBrowser.explicitUnloadTabs(list)).catch((e) =>
        console.error("[HuneUsage]", e)
      );
    }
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
    const group = document.createElement("div");
    group.className = "group";
    const me = self();
    for (const r of rows) {
      const url = r.tab.linkedBrowser?.currentURI?.spec ?? "";
      const canSleep = !r.asleep && !r.tab.selected && r.tab !== me;
      const row = entry({
        title: r.tab.label,
        url,
        when: r.asleep
          ? t("Asleep")
          : !r.proc
          ? t("Built in")
          : mb(r.memory) + (r.cpu >= 0.01 ? ` · ${Math.round(r.cpu * 100)}%` : ""),
        tools: canSleep ? [["Put to sleep", "sleep", () => sleep([r.tab])]] : [],
        onOpen: () => {
          // The row may be up to 2 s old: the tab may be gone.
          if (!r.tab.isConnected || r.tab.closing) return redraw();
          r.tab.ownerGlobal.focus();
          r.tab.ownerGlobal.gBrowser.selectedTab = r.tab;
        },
      });
      if (r.asleep) row.classList.add("asleep");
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
      !tab.hasAttribute("sharing")
    ));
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
