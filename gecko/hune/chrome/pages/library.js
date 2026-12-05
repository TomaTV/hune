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

  // The redesigned pages (history, bookmarks, downloads, passwords): icons
  // of design/refonte/shell.js on a 16 px grid, small builders, favicons.
  // `nav` and `entry` above stay for the memory page until its task.
  const ICONS = {
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9"/>',
    check: '<path d="M3.5 8.5l3 3 6-7"/>',
    chevd: '<path d="M3.5 6L8 10.5 12.5 6"/>',
    chevr: '<path d="M6 3.5L10.5 8 6 12.5"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    x: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
    folder: '<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/>',
    folderplus: '<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/><path d="M8 6.5v4M6 8.5h4"/>',
    pencil: '<path d="M10.5 2.5l3 3-8 8H2.5v-3z"/><path d="M9 4l3 3"/>',
    external: '<path d="M9.5 2.5h4v4M13.5 2.5L8 8"/><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/>',
    copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M3 10.5V4a1.5 1.5 0 0 1 1.5-1.5H10"/>',
    eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
    eyeoff: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/><path d="M3 13L13 3"/>',
    import: '<path d="M8 2.5v7M5 6.5l3 3 3-3"/><path d="M2.5 10v2a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-2"/>',
    more: '<path d="M3.5 8h.01M8 8h.01M12.5 8h.01" stroke-width="2.4"/>',
    bookmark: '<path d="M4 2.5h8v11L8 10.5l-4 3z"/>',
    file: '<path d="M4 1.5h5.5l3 3v10H4z"/><path d="M9.5 1.5v3h3"/>',
    audio: '<path d="M2.5 6v4h2.5L8.5 13V3L5 6z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5"/>',
    shield: '<path d="M8 2l5 2v3.6c0 3-2.1 5.3-5 6.4-2.9-1.1-5-3.4-5-6.4V4z"/>',
    reload: '<path d="M13 8a5 5 0 1 1-1.5-3.55"/><path d="M13 2.5V5h-2.5"/>',
    globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14C6.2 12.3 5.4 10.3 5.4 8S6.2 3.7 8 2z"/>',
  };

  /** An icon as an svg element (class "i", with "s14" for 14 px). */
  function icon(name, size = "") {
    const doc = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" aria-hidden="true">${
        ICONS[name] ?? ICONS.file
      }</svg>`,
      "image/svg+xml",
    );
    const svg = document.importNode(doc.documentElement, true);
    svg.setAttribute("class", `i ${size}`.trim());
    return svg;
  }

  /** An element with a class and text. */
  function el(tag, cls = "", text = "") {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  /** An icon button with its tooltip. `cls` adds ib classes (xs, boxed md). */
  function ibtn(name, tip, onClick, cls = "") {
    const b = el("button", `ib ${cls}`.trim());
    b.type = "button";
    b.append(icon(name, "s14"));
    const label = t(tip);
    b.setAttribute("aria-label", label);
    b.dataset.tip = label;
    if (onClick) {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick(e, b);
      });
    }
    return b;
  }

  /** A site's icon, 16 px, drawn from the 32 px source Places keeps. */
  function favicon(url) {
    const box = el("span", "fav");
    const img = document.createElement("img");
    img.alt = "";
    img.width = 16;
    img.height = 16;
    img.src = "page-icon:" + url;
    img.addEventListener("error", () => {
      box.textContent = "";
      box.append(icon("globe"));
    }, { once: true });
    box.append(img);
    return box;
  }

  /** The head of a page: title, an optional line, tools on the right. */
  function pageHead(title, lead, tools) {
    const head = el("div", "hp-head");
    const titles = el("div", "titles");
    titles.append(el("h1", "", t(title)));
    const p = el("p", "", lead ?? "");
    p.hidden = !lead;
    titles.append(p);
    head.append(titles, ...tools);
    return { head, lead: p };
  }

  /** A search field with its icon; `fn` gets the trimmed text. */
  function searchField(label, fn) {
    const f = el("label", "field");
    const input = document.createElement("input");
    input.type = "search";
    input.placeholder = t(label);
    input.setAttribute("aria-label", t(label));
    input.autocomplete = "off";
    f.append(icon("search", "s14"), input);
    onSearch(input, fn);
    return { field: f, input };
  }

  /** A select of [value, label] options. */
  function select(options, value, fn) {
    const s = el("select", "select");
    for (const [v, label] of options) {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = t(label);
      s.append(o);
    }
    s.value = value;
    s.addEventListener("change", () => fn(s.value));
    return s;
  }

  /** A short message at the bottom of the page. */
  function toast(text) {
    let box = document.getElementById("toast");
    if (!box) {
      box = el("div", "toast");
      box.id = "toast";
      box.setAttribute("role", "status");
      document.body.append(box);
    }
    box.textContent = text;
    box.classList.add("on");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => box.classList.remove("on"), 3200);
  }

  /**
   * Asks for a file: mode "open" or "save". Returns the path, or "" when the
   * user cancels. `ext` is a pattern such as "*.csv"; nothing opens unless
   * this is called from a click.
   */
  async function pickFile(mode, title, ext, label, name = "") {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(
      globalThis.browsingContext,
      t(title),
      mode === "save" ? Ci.nsIFilePicker.modeSave : Ci.nsIFilePicker.modeOpen,
    );
    fp.appendFilter(t(label), ext);
    fp.appendFilters(Ci.nsIFilePicker.filterAll);
    fp.defaultString = name;
    const result = await new Promise((resolve) => fp.open(resolve));
    return result === Ci.nsIFilePicker.returnCancel ? "" : fp.file.path;
  }

  globalThis.HuneLibrary = {
    pickFile,
    t,
    open,
    nav,
    entry,
    host,
    onSearch,
    chromeWindow,
    icon,
    el,
    ibtn,
    favicon,
    pageHead,
    searchField,
    select,
    toast,
  };
})();
