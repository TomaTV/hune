// The window frame's script (window.html): IPC with Hune, hit regions, the
// frame's buttons and the address field. The protocol is in
// hune-core/src/ipc.rs; the page state in hune-core/src/nav.rs. Text from
// pages (titles, URLs, links) only ever goes into textContent, value and
// the favicon's src (a data: URL made by Hune).
"use strict";

(() => {
  // A command to Hune: POST hune://ipc/v1/<command>, the arguments as JSON
  // in the query (Servo gives the embedder no request body). Resolves with
  // Hune's JSON reply, rejects with its error.
  const send = async (command, args) => {
    const query = args === undefined ? "" : `?${encodeURIComponent(JSON.stringify(args))}`;
    const response = await fetch(`hune://ipc/v1/${command}${query}`, { method: "POST" });
    const reply = await response.json();
    if (!response.ok) {
      const error = new Error(`hune: ${command}: ${reply.error} ${reply.message}`);
      error.code = reply.error;
      throw error;
    }
    return reply;
  };
  const report = (error) => console.error(String(error));
  const root = document.documentElement;

  // Every element with a data-hit attribute, in document order (later ones
  // sit on top), CSS pixels. See hune-core/src/frame.rs.
  // Compact mode's panels slide by transform: their regions are where the
  // slide ends, at once. A hidden panel has none; a revealed one is
  // measured without its transform (offsetLeft and offsetTop ignore it).
  const panelShift = (element) => {
    const panel = element.closest(".side, .bar");
    if (!panel) {
      return [0, 0];
    }
    const side = panel.classList.contains("side");
    const compact = root.classList.contains(side ? "compact-side" : "compact-bar");
    if (!compact) {
      return [0, 0];
    }
    if (!root.classList.contains(side ? "reveal-side" : "reveal-bar")) {
      return null;
    }
    const r = panel.getBoundingClientRect();
    return [r.x - panel.offsetLeft, r.y - panel.offsetTop];
  };
  const hitRegions = () => ({
    viewport: [innerWidth, innerHeight],
    regions: Array.from(document.querySelectorAll("[data-hit]"), (element) => {
      const shift = panelShift(element);
      // A hidden (disabled) button leaves its place to the title bar's drag.
      if (!shift || element.disabled) {
        return null;
      }
      const r = element.getBoundingClientRect();
      return { hit: element.dataset.hit, rect: [r.x - shift[0], r.y - shift[1], r.width, r.height] };
    }).filter(Boolean),
  });

  // Pushed when the layout changes, at most once per frame.
  let regionsQueued = false;
  const pushRegions = () => {
    if (regionsQueued) {
      return;
    }
    regionsQueued = true;
    requestAnimationFrame(() => {
      regionsQueued = false;
      send("hit-regions", hitRegions()).catch(report);
    });
  };
  const observer = new ResizeObserver(pushRegions);
  observer.observe(document.documentElement);
  for (const element of document.querySelectorAll("[data-hit]")) {
    observer.observe(element);
  }
  addEventListener("resize", pushRegions);

  for (const button of document.querySelectorAll("[data-command]")) {
    button.addEventListener("click", () => send(button.dataset.command).catch(report));
  }

  // The address field. At rest it shows the page's short address; focused,
  // the full URL, selected. Typing is kept until Enter or Escape, whatever
  // the page does meanwhile.
  const address = document.getElementById("address");
  const field = address.closest(".address");
  const page = { url: "", address: "" };
  let editing = false;
  let selectOnClick = false;
  // Kept from the field's own focus and blur events: activeElement stays on
  // the field when the chrome webview loses the keyboard to the page.
  let focused = false;

  // Written only when it changes: a write moves the caret and drops the
  // selection.
  const showAddress = () => {
    const value = focused ? page.url : page.address;
    if (address.value !== value) {
      address.value = value;
    }
  };

  // Lets go of the field: no focus, no selection, the page's address.
  const dropAddress = () => {
    editing = false;
    // Servo keeps painting the selection of a field that lost the focus.
    address.setSelectionRange(0, 0);
    if (focused) {
      address.blur();
    }
    focused = false;
    address.placeholder = placeholder;
    field.classList.remove("focused");
    showAddress();
  };

  const flash = (name, ms) => {
    field.classList.add(name);
    setTimeout(() => field.classList.remove(name), ms);
  };

  // Servo 0.8.0 paints a selection of an empty field over its placeholder.
  const selectAddress = () => {
    if (address.value) {
      address.select();
    }
  };
  // And it paints a focused empty field's placeholder as if selected: the
  // placeholder shows at rest only.
  const placeholder = address.placeholder;

  // Hune resolves the text (an address or a search), opens it and sends
  // the new page state; the field shows it once it loses the focus.
  const open = (command, args) => {
    send(command, args)
      .then(() => {
        editing = false;
        address.blur();
      })
      .catch((error) => {
        if (error.code === "refused") {
          flash("refused", 900);
        } else {
          report(error);
        }
      });
  };

  address.addEventListener("mousedown", () => {
    selectOnClick = !focused;
  });
  // A click that focuses the field selects all of it; the next places the
  // caret.
  address.addEventListener("mouseup", (event) => {
    if (selectOnClick) {
      event.preventDefault();
      selectAddress();
      selectOnClick = false;
    }
  });
  // A class rather than :focus-within, which Servo 0.8.0 does not match.
  address.addEventListener("focus", () => {
    focused = true;
    address.placeholder = "";
    field.classList.add("focused");
    if (!editing) {
      showAddress();
    }
    selectAddress();
    // In compact mode the title bar stays while the field has the keyboard.
    send("address-focus", { on: true }).catch(report);
  });
  address.addEventListener("blur", () => {
    send("address-focus", { on: false }).catch(report);
    focused = false;
    address.placeholder = placeholder;
    field.classList.remove("focused");
    editing = false;
    showAddress();
    address.setSelectionRange(0, 0);
  });
  // A press anywhere else in the chrome lets go of the field. Presses in
  // the page and on drag regions never reach this page: Hune sends
  // "blur-address" for those.
  addEventListener("mousedown", (event) => {
    if (focused && !event.target.closest(".address")) {
      dropAddress();
    }
  }, true);
  address.addEventListener("input", () => {
    editing = true;
  });
  address.addEventListener("keydown", (event) => {
    const key = event.key;
    if (key === "Enter") {
      event.preventDefault();
      if (address.value.trim()) {
        open("navigate", { input: address.value });
      }
    } else if (key === "Escape") {
      event.preventDefault();
      if (editing) {
        editing = false;
        showAddress();
        selectAddress();
      } else {
        dropAddress();
        // A tab with a page takes the keyboard back; an empty one keeps it.
        send("focus-page").catch(report);
      }
    } else if (event.ctrlKey && event.shiftKey && !event.altKey && key.toLowerCase() === "v") {
      // Paste and go: Hune reads the clipboard and opens it.
      event.preventDefault();
      open("paste-and-go");
    }
  });

  const status = document.getElementById("status");
  const buttons = (command) => document.querySelector(`[data-command="${command}"]`);

  // The tabs, by id: their row in the sidebar and their page's state.
  // Rust owns the order and the active tab (event "tabs"); each tab's
  // page, favicon and hover text come in "tab" events.
  const list = document.getElementById("tab-list");
  const template = document.getElementById("tab-row");
  const tabs = new Map();
  let active = null;
  const tints = ["sand", "rose", "sage"];
  // A new tab shows about:blank: no address.
  const blank = (url) => !url || url === "about:blank";

  const tabFor = (id) => {
    let tab = tabs.get(id);
    if (!tab) {
      const row = template.content.firstElementChild.cloneNode(true);
      row.dataset.tab = String(id);
      row.querySelector(".fav").classList.add(tints[id % tints.length]);
      tab = { id, row, page: null, status: "" };
      tabs.set(id, tab);
      wireRow(tab);
    }
    return tab;
  };

  const loading = (state) => Boolean(state) && (state.load === "started" || state.load === "head-parsed");

  // DOM writes only for what changed: each one restyles the chrome.
  const setText = (element, text) => {
    if (element.textContent !== text) {
      element.textContent = text;
    }
  };
  const setClass = (element, name, on) => {
    if (element.classList.contains(name) !== on) {
      element.classList.toggle(name, on);
    }
  };

  const renderRow = (tab) => {
    const state = tab.page;
    const empty = !state || state.blank;
    const title = (!empty && state.title) || "New tab";
    setText(tab.row.querySelector(".title"), title);
    if (tab.row.title !== title) {
      tab.row.title = title;
    }
    setText(tab.row.querySelector(".letter"), empty ? "" : title.trim().charAt(0).toUpperCase());
    setClass(tab.row, "loading", loading(state));
  };

  // The title bar, the address field and the page's overlays follow the
  // active tab. The empty state shows on an empty tab, until a load the
  // user started there (the progress line shows it).
  const renderActive = () => {
    const tab = tabs.get(active);
    const state = (tab && tab.page) || { url: "", address: "", load: "idle", security: "other", blank: true };
    const none = blank(state.url);
    page.url = none ? "" : state.url;
    page.address = none ? "" : state.address;
    if (!editing) {
      showAddress();
    }
    if (root.dataset.load !== state.load) {
      root.dataset.load = state.load;
    }
    const security = none ? "other" : state.security;
    if (root.dataset.security !== security) {
      root.dataset.security = security;
    }
    setClass(root, "loading", loading(state));
    setClass(root, "blank", Boolean(tab) && state.blank && !loading(state));
    const back = buttons("back");
    if (back.disabled !== !state.canGoBack) {
      back.disabled = !state.canGoBack;
      pushRegions();
    }
    const forward = buttons("forward");
    if (forward.disabled !== !state.canGoForward) {
      forward.disabled = !state.canGoForward;
      pushRegions();
    }
    setText(status, (tab && tab.status) || "");
    const crashed = Boolean(tab && tab.crashed);
    if (root.classList.contains("crashed") !== crashed) {
      root.classList.toggle("crashed", crashed);
      pushRegions();
    }
  };

  // Dialogs, menus and pickers of the active tab (hune-core/src/controls.rs).
  // Hune sends the control the active tab shows, or none; the answer goes
  // back with its tab and id. Page text only goes into textContent and value.
  const layer = document.getElementById("controls");
  let control = null;

  const answer = (value) => {
    if (!control) {
      return;
    }
    const { tab, id } = control;
    closeControl();
    send("control-answer", { tab, control: id, answer: value }).catch(report);
  };

  const closeControl = () => {
    control = null;
    layer.replaceChildren();
    root.classList.remove("control", "control-dialog");
    pushRegions();
  };

  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) {
      element.className = className;
    }
    if (text !== undefined) {
      element.textContent = text;
    }
    return element;
  };

  // Device pixels of the page to CSS pixels of the layer.
  const fromDevice = (value) => value / devicePixelRatio;

  const showDialog = (shown) => {
    const box = make("div", "dialog");
    box.setAttribute("role", "dialog");
    const origin = (tabs.get(control.tab) || {}).page;
    box.append(make("p", "from", origin && origin.address ? `${origin.address} says` : "This page says"));
    box.append(make("p", "message", shown.message));
    let input = null;
    if (shown.kind === "prompt") {
      input = make("input");
      input.type = "text";
      input.value = shown.value;
      input.maxLength = 1000;
      box.append(input);
    }
    let block = null;
    if (shown.offer_block) {
      const label = make("label", "block");
      block = make("input");
      block.type = "checkbox";
      label.append(block, make("span", "", "Stop dialogs from this page"));
      box.append(label);
    }
    const actions = make("div", "actions");
    const ok = make("button", "ok", "OK");
    const accept = () => answer({
      accept: { value: input ? input.value : null, block: Boolean(block && block.checked) },
    });
    ok.addEventListener("click", accept);
    if (shown.kind !== "alert") {
      const cancel = make("button", "", "Cancel");
      cancel.addEventListener("click", () => answer("dismiss"));
      actions.append(cancel);
    }
    actions.append(ok);
    box.append(actions);
    box.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        answer(shown.kind === "alert" ? { accept: { value: null, block: Boolean(block && block.checked) } } : "dismiss");
      } else if (event.key === "Enter" && event.target.tagName !== "BUTTON") {
        event.preventDefault();
        accept();
      }
    });
    root.classList.add("control-dialog");
    layer.append(box);
    (input || ok).focus();
    if (input) {
      input.select();
    }
  };

  // A list of rows, keyboard navigable: arrows, Home, End, Enter, Escape,
  // and the first letter of a row.
  const showList = (rows, { x, y, below }, pick, multiple, escape = () => answer("dismiss")) => {
    const menu = make("div", "menu");
    menu.setAttribute("role", "menu");
    menu.tabIndex = -1;
    const usable = rows.filter((row) => row.enabled);
    let current = usable.find((row) => row.selected) || null;
    const highlight = (row) => {
      if (current) {
        current.element.classList.remove("current");
      }
      current = row;
      if (row) {
        row.element.classList.add("current");
        row.element.scrollIntoView({ block: "nearest" });
      }
    };
    for (const row of rows) {
      if (row.group !== undefined) {
        menu.append(make("div", "group", row.group));
        continue;
      }
      if (row.separator) {
        menu.append(make("div", "sep"));
        continue;
      }
      row.element = make("div", "row", row.label);
      row.element.classList.toggle("disabled", !row.enabled);
      row.element.classList.toggle("selected", Boolean(row.selected));
      row.element.classList.toggle("in-group", Boolean(row.inGroup));
      if (row.enabled) {
        row.element.addEventListener("mousemove", () => current !== row && highlight(row));
        row.element.addEventListener("click", (event) => pick(row, event.ctrlKey));
      }
      menu.append(row.element);
    }
    menu.addEventListener("keydown", (event) => {
      const at = usable.indexOf(current);
      const move = (index) => highlight(usable[Math.max(0, Math.min(usable.length - 1, index))]);
      if (event.key === "ArrowDown") {
        move(at < 0 ? 0 : at + 1);
      } else if (event.key === "ArrowUp") {
        move(at < 0 ? usable.length - 1 : at - 1);
      } else if (event.key === "Home" || event.key === "PageUp") {
        move(0);
      } else if (event.key === "End" || event.key === "PageDown") {
        move(usable.length - 1);
      } else if (event.key === "Enter" || (event.key === " " && multiple)) {
        if (current) {
          pick(current, event.key === " ");
        }
      } else if (event.key === "Escape" || event.key === "Tab") {
        escape();
      } else if (event.key.length === 1) {
        const letter = event.key.toLowerCase();
        const after = usable.slice(at + 1).concat(usable.slice(0, at + 1));
        move(usable.indexOf(after.find((row) => row.label.toLowerCase().startsWith(letter))));
      } else {
        return;
      }
      event.preventDefault();
    });
    layer.append(menu);
    // Inside the layer: flipped above or left when it would overflow.
    const bounds = layer.getBoundingClientRect();
    const size = menu.getBoundingClientRect();
    let left = x;
    let top = below;
    if (left + size.width > bounds.width) {
      left = Math.max(0, bounds.width - size.width);
    }
    if (top + size.height > bounds.height) {
      top = Math.max(0, (y > size.height ? y : bounds.height) - size.height);
    }
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.focus();
    if (current) {
      highlight(current);
    }
  };

  const showMenu = (shown) => {
    const rows = shown.items.map((item, index) => ({ ...item, index }));
    const x = fromDevice(shown.point[0]);
    const y = fromDevice(shown.point[1]);
    showList(rows, { x, y, below: y }, (row) => answer({ item: row.index }), false);
  };

  const showSelect = (shown) => {
    const chosen = new Set(shown.selected);
    const rows = [];
    let group = null;
    for (const option of shown.options) {
      if (option.group !== group) {
        group = option.group;
        if (group !== null) {
          rows.push({ group });
        }
      }
      rows.push({
        id: option.id,
        label: option.label,
        enabled: !option.disabled,
        selected: chosen.has(option.id),
        inGroup: group !== null,
      });
    }
    const [x, y, , height] = shown.rect.map(fromDevice);
    showList(rows, { x, y, below: y + height }, (row, keep) => {
      if (!shown.multiple) {
        answer({ select: [row.id] });
        return;
      }
      if (chosen.has(row.id)) {
        chosen.delete(row.id);
      } else {
        chosen.add(row.id);
      }
      row.element.classList.toggle("selected", chosen.has(row.id));
      if (!keep) {
        answer({ select: Array.from(chosen) });
      }
    }, shown.multiple, () => {
      // Escape keeps the choices a multiple select made with Space or
      // Ctrl+click.
      answer(shown.multiple ? { select: Array.from(chosen) } : "dismiss");
    });
  };

  const showControl = ({ tab, id, control: shown }) => {
    closeControl();
    if (tab !== active || id === null || !shown) {
      return;
    }
    control = { tab, id, kind: shown.kind };
    root.classList.add("control");
    if (shown.kind === "context-menu") {
      showMenu(shown);
    } else if (shown.kind === "select") {
      showSelect(shown);
    } else {
      showDialog(shown);
    }
    pushRegions();
  };

  // A click outside a menu or picker closes it, in the page's card or
  // anywhere in the chrome. Dialogs stay until answered.
  addEventListener("mousedown", (event) => {
    if (control && (control.kind === "context-menu" || control.kind === "select")
      && !event.target.closest(".menu")) {
      answer("dismiss");
    }
  }, true);
  addEventListener("blur", () => {
    if (control && control.kind === "context-menu") {
      answer("dismiss");
    }
  });

  // Click to show, middle click or the cross to close, drag to reorder.
  const DRAG_START = 5;
  let drag = null;
  const wireRow = (tab) => {
    const { row } = tab;
    row.addEventListener("mousedown", (event) => {
      if (event.button === 0 && !event.target.closest(".x")) {
        drag = { tab, y: event.clientY, moved: false };
      }
    });
    row.addEventListener("mouseup", (event) => {
      if (event.button === 1) {
        event.preventDefault();
        send("close-tab", { tab: tab.id }).catch(report);
      }
    });
    row.querySelector(".x").addEventListener("click", (event) => {
      event.stopPropagation();
      send("close-tab", { tab: tab.id }).catch(report);
    });
  };

  // A drag ends without a drop when the button is up (its release went
  // elsewhere) or the page loses the pointer: the rows go back to Rust's
  // order.
  let pendingTabs = null;
  let lastTabs = null;
  const cancelDrag = () => {
    if (!drag) {
      return;
    }
    const { moved } = drag;
    drag.tab.row.classList.remove("dragging");
    drag = null;
    const tabsEvent = pendingTabs || (moved && lastTabs);
    pendingTabs = null;
    if (tabsEvent) {
      handlers.tabs(tabsEvent);
    }
  };
  addEventListener("blur", cancelDrag);
  document.documentElement.addEventListener("mouseleave", cancelDrag);

  addEventListener("mousemove", (event) => {
    if (!drag) {
      return;
    }
    if (event.buttons === 0) {
      cancelDrag();
      return;
    }
    if (!drag.moved && Math.abs(event.clientY - drag.y) < DRAG_START) {
      return;
    }
    drag.moved = true;
    drag.tab.row.classList.add("dragging");
    // The row goes before the first row whose middle is below the pointer.
    const rows = Array.from(list.querySelectorAll(".tab[data-tab]"));
    const before = rows.find((row) => {
      const r = row.getBoundingClientRect();
      return row !== drag.tab.row && event.clientY < r.y + r.height / 2;
    });
    list.insertBefore(drag.tab.row, before || null);
  });

  addEventListener("mouseup", (event) => {
    if (!drag || event.button !== 0) {
      return;
    }
    const { tab, moved } = drag;
    drag = null;
    tab.row.classList.remove("dragging");
    if (pendingTabs) {
      // A tabs event came during the drag: apply it, the drop follows.
      handlers.tabs(pendingTabs);
      pendingTabs = null;
    }
    if (moved) {
      const to = Array.from(list.querySelectorAll(".tab[data-tab]")).indexOf(tab.row);
      send("move-tab", { tab: tab.id, to }).catch(report);
    } else if (tab.id !== active) {
      send("activate-tab", { tab: tab.id }).catch(report);
    }
  });

  // The Ctrl+Tab switcher: a card per tab of the cycle, in its order. Each
  // card shows the tab's title, host and favicon as the sidebar has them,
  // and the thumbnail Hune sends (a data: URL it made), else a tinted tile.
  const switcher = document.getElementById("cards");
  const pickTemplate = document.getElementById("pick");
  const picks = new Map();
  let picked = null;

  const hostOf = (url) => {
    try {
      return new URL(url).host;
    } catch {
      return "";
    }
  };

  const copyFavicon = (row, fav, tint) => {
    const source = row && row.querySelector(".fav");
    const icon = source && source.classList.contains("has-icon") && source.querySelector("img").src;
    fav.classList.toggle("has-icon", Boolean(icon));
    if (icon) {
      fav.querySelector("img").src = icon;
    }
    fav.querySelector(".letter").textContent = (source && source.querySelector(".letter").textContent) || "";
    if (tint) {
      fav.classList.add(tint);
    }
  };

  const select = (id) => {
    if (picked) {
      picked.classList.remove("selected");
      picked.removeAttribute("aria-selected");
    }
    picked = picks.get(id) || null;
    if (picked) {
      picked.classList.add("selected");
      picked.setAttribute("aria-selected", "true");
      picked.scrollIntoView({ block: "nearest" });
    }
  };

  const closeSwitcher = () => {
    if (!root.classList.contains("switching")) {
      return;
    }
    root.classList.remove("switching");
    switcher.replaceChildren();
    picks.clear();
    picked = null;
    pushRegions();
  };

  const openSwitcher = ({ cards, selected }) => {
    switcher.replaceChildren();
    picks.clear();
    for (const { tab: id, thumbnail } of cards) {
      const tab = tabs.get(id);
      const state = tab && tab.page;
      const empty = !state || state.blank;
      const element = pickTemplate.content.firstElementChild.cloneNode(true);
      const tint = tints[id % tints.length];
      const title = (!empty && state.title) || "New tab";
      element.querySelector(".title").textContent = title;
      element.title = title;
      element.querySelector(".host").textContent = empty ? "" : hostOf(state.url);
      const shot = element.querySelector(".shot");
      if (thumbnail) {
        shot.classList.add("has-shot");
        shot.querySelector(":scope > img").src = thumbnail;
      } else {
        shot.classList.add(tint);
      }
      copyFavicon(tab && tab.row, shot.querySelector(".fav"));
      copyFavicon(tab && tab.row, element.querySelector(".line .fav"), tint);
      element.addEventListener("click", () => send("activate-tab", { tab: id }).catch(report));
      picks.set(id, element);
      switcher.append(element);
    }
    root.classList.add("switching");
    select(selected);
    pushRegions();
  };

  const compactButton = document.querySelector(".compact-btn");

  // Events from Hune (hune-core's ipc::Event), by type.
  const handlers = {
    "maximized": ({ on }) => {
      root.classList.toggle("maximized", on);
    },
    // Windows sends the pointer over the maximize button to the system
    // (Snap Layouts), so the page never sees it: Hune reports the hover.
    "maximize-hover": ({ on }) => {
      document.querySelector(".win-btn.max").classList.toggle("hover", on);
    },
    "focus-address": () => {
      address.focus();
      selectAddress();
    },
    "blur-address": () => dropAddress(),
    "tabs": (event) => {
      // Rows moving under the pointer would fight the drag: wait for it.
      if (drag && drag.moved) {
        pendingTabs = event;
        return;
      }
      lastTabs = event;
      const { order, active: shown } = event;
      const keep = new Set(order);
      for (const [id, tab] of tabs) {
        if (!keep.has(id)) {
          tab.row.remove();
          tabs.delete(id);
        }
      }
      const rows = list.children;
      const same = rows.length === order.length
        && order.every((id, index) => rows[index].dataset.tab === String(id));
      for (const id of order) {
        const tab = tabFor(id);
        if (!same) {
          list.append(tab.row);
        }
        setClass(tab.row, "active", id === shown);
      }
      if (active !== shown) {
        // The text typed in another tab's address field does not follow.
        editing = false;
      }
      active = shown;
      renderActive();
    },
    "tab": ({ tab: id, events }) => {
      const tab = tabFor(id);
      for (const event of events) {
        if (event.type === "page") {
          tab.page = event;
          renderRow(tab);
        } else if (event.type === "favicon") {
          const fav = tab.row.querySelector(".fav");
          const image = fav.querySelector("img");
          fav.classList.toggle("has-icon", Boolean(event.url));
          if (event.url) {
            image.src = event.url;
          } else {
            image.removeAttribute("src");
          }
        } else if (event.type === "status") {
          tab.status = event.text || "";
        } else if (event.type === "crashed") {
          tab.crashed = event.on;
        }
      }
      if (id === active) {
        renderActive();
      }
    },
    "control": (event) => showControl(event),
    "switcher": (event) => openSwitcher(event),
    "switcher-select": ({ tab }) => select(tab),
    "switcher-close": () => closeSwitcher(),
    "compact": ({ mode, side, bar }) => {
      setClass(root, "compact-side", mode !== "off");
      setClass(root, "compact-bar", mode === "all");
      setClass(root, "reveal-side", side);
      setClass(root, "reveal-bar", bar);
      compactButton.setAttribute("aria-pressed", String(mode !== "off"));
      compactButton.title = mode === "off" ? "Compact mode (Ctrl+Shift+S)" : "Leave compact mode (Ctrl+Shift+S)";
      pushRegions();
    },
    "url-copied": () => flash("copied-now", 1400),
    // Development only (HUNE_IPC_BENCH): round trips of a command that does
    // nothing, one after the other.
    "ipc-bench": async ({ count }) => {
      const samples = [];
      for (let i = 0; i < count; i++) {
        const start = performance.now();
        await send("ping");
        samples.push(Math.round((performance.now() - start) * 1000) / 1000);
      }
      await send("ipc-bench", { samples });
    },
  };

  window.hune = Object.freeze({
    send,
    // Hune calls this once per frame with the events since the last one.
    dispatch(events) {
      for (const event of events) {
        const handler = handlers[event.type];
        if (handler) {
          Promise.resolve(handler(event)).catch(report);
        } else {
          report(`hune: unknown event ${event.type}`);
        }
      }
    },
  });
})();
