// SPDX-License-Identifier: MPL-2.0
//
// Shared parts of Hune's history and bookmarks pages (about:history,
// about:bookmarks, registered by NoranekoStartup.sys.mts): theme, the
// section list on the left, opening links in the browser, and entry rows.
// Runs with the system principal, like about:settings.

"use strict";

(() => {
  const root = document.documentElement;
  const t = globalThis.HuneI18n?.t ?? ((s) => s);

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
  addEventListener("unload", () =>
    Services.prefs.removeObserver("hune.theme.mode", applyTheme)
  );

  const chromeWindow = () => {
    try {
      return globalThis.browsingContext.topChromeWindow;
    } catch (_) {
      return null;
    }
  };

  /** Opens a URL: here, in a new tab (middle click, Ctrl), or a window. */
  function open(url, event) {
    const win = chromeWindow();
    if (!win?.openTrustedLinkIn) {
      location.href = url;
      return;
    }
    const where = event?.shiftKey
      ? "window"
      : event && (event.button === 1 || event.ctrlKey || event.metaKey)
      ? "tab"
      : "current";
    win.openTrustedLinkIn(url, where);
  }

  /** The sections on the left, the current one marked. */
  function nav(current) {
    const list = document.getElementById("toc");
    const items = [
      ["about:history", "History"],
      ["about:bookmarks", "Bookmarks"],
      ["about:downloads", "Downloads"],
      ["about:logins", "Passwords"],
      ["about:usage", "Memory"],
    ];
    for (const [href, label] of items) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = href;
      a.textContent = t(label);
      if (href === current) a.setAttribute("aria-current", "true");
      a.addEventListener("click", (e) => {
        e.preventDefault();
        open(href, e);
      });
      li.append(a);
      list.append(li);
    }
  }

  function host(url) {
    try {
      const u = new URL(url);
      return u.host || u.protocol.replace(":", "");
    } catch (_) {
      return url;
    }
  }

  function icon(url) {
    const box = document.createElement("span");
    box.className = "icon";
    const img = document.createElement("img");
    img.alt = "";
    img.src = "page-icon:" + url;
    img.addEventListener("error", () => {
      img.src = "chrome://global/skin/icons/defaultFavicon.svg";
    }, { once: true });
    box.append(img);
    return box;
  }

  // Icons of the row tools (16 px grid, stroked).
  const TOOL_ICONS = {
    open: "M9 3.5h3.5V7M12.5 3.5 7.5 8.5M11 9.5v2.2a.8.8 0 0 1-.8.8H4.3a.8.8 0 0 1-.8-.8V5.8a.8.8 0 0 1 .8-.8h2.2",
    remove: "M4.5 4.5l7 7M11.5 4.5l-7 7",
    edit: "M10.3 3.2l2.5 2.5-6.9 6.9-3.1.6.6-3.1zM9 4.5l2.5 2.5",
    // A crescent: put to sleep.
    sleep: "M11.8 10.2A4.8 4.8 0 0 1 5.8 4.2a4.8 4.8 0 1 0 6 6z",
    // A small sun: keep awake.
    awake: "M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.8 3.8l1 1M11.2 11.2l1 1M3.8 12.2l1-1M11.2 4.8l1-1",
  };

  function toolIcon(key) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", TOOL_ICONS[key] ?? TOOL_ICONS.open);
    svg.append(path);
    return svg;
  }

  /**
   * One row. `tools` is a list of [label, icon key (open, remove, edit, sleep, awake),
   * action]; a click on the row (outside the tools) calls `onOpen(event)`.
   */
  function entry({ title, url, when, folder, tools = [], onOpen }) {
    const row = document.createElement("div");
    row.className = "entry";
    row.tabIndex = 0;
    if (folder) {
      const box = document.createElement("span");
      box.className = "icon folder";
      row.append(box);
    } else {
      row.append(icon(url));
    }
    const text = document.createElement("div");
    text.className = "text";
    const ti = document.createElement("div");
    ti.className = "title";
    ti.textContent = title || host(url) || url;
    text.append(ti);
    if (url) {
      const u = document.createElement("div");
      u.className = "url";
      u.textContent = host(url);
      u.title = url;
      text.append(u);
    }
    row.append(text);
    if (when) {
      const w = document.createElement("span");
      w.className = "when";
      w.textContent = when;
      row.append(w);
    }
    const box = document.createElement("span");
    box.className = "tools";
    for (const [label, key, action] of tools) {
      const b = document.createElement("button");
      b.type = "button";
      b.append(toolIcon(key));
      b.title = t(label);
      b.setAttribute("aria-label", t(label));
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        action(row, e);
      });
      box.append(b);
    }
    row.append(box);
    row.addEventListener("click", (e) => onOpen?.(e));
    row.addEventListener("auxclick", (e) => {
      if (e.button === 1) onOpen?.(e);
    });
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target === row) onOpen?.(e);
    });
    return row;
  }

  /** Calls `fn` 200 ms after the last keystroke in the search field. */
  function onSearch(input, fn) {
    let timer = 0;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(input.value.trim()), 200);
    });
  }

  globalThis.HuneLibrary = { t, open, nav, entry, host, onSearch, chromeWindow };
})();
