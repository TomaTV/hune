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
  const hitRegions = () => ({
    viewport: [innerWidth, innerHeight],
    regions: Array.from(document.querySelectorAll("[data-hit]"), (element) => {
      const r = element.getBoundingClientRect();
      return { hit: element.dataset.hit, rect: [r.x, r.y, r.width, r.height] };
    }),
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

  const showAddress = () => {
    address.value = document.activeElement === address ? page.url : page.address;
  };

  const flash = (name, ms) => {
    field.classList.add(name);
    setTimeout(() => field.classList.remove(name), ms);
  };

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
    selectOnClick = document.activeElement !== address;
  });
  // A click that focuses the field selects all of it; the next places the
  // caret.
  address.addEventListener("mouseup", (event) => {
    if (selectOnClick) {
      event.preventDefault();
      address.select();
      selectOnClick = false;
    }
  });
  // A class rather than :focus-within, which Servo 0.8.0 does not match.
  address.addEventListener("focus", () => {
    field.classList.add("focused");
    if (!editing) {
      showAddress();
    }
    address.select();
  });
  address.addEventListener("blur", () => {
    field.classList.remove("focused");
    editing = false;
    showAddress();
  });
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
        address.select();
      } else {
        address.blur();
      }
    } else if (event.ctrlKey && event.shiftKey && !event.altKey && key.toLowerCase() === "v") {
      // Paste and go: Hune reads the clipboard and opens it.
      event.preventDefault();
      open("paste-and-go");
    }
  });

  const status = document.getElementById("status");
  const tab = document.getElementById("tab");
  const tabTitle = tab.querySelector(".title");
  const fav = tab.querySelector(".fav");
  const favImage = fav.querySelector("img");
  const favLetter = fav.querySelector(".letter");
  const buttons = (command) => document.querySelector(`[data-command="${command}"]`);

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
      address.select();
    },
    "page": (state) => {
      page.url = state.url;
      page.address = state.address;
      if (!editing) {
        showAddress();
      }
      tabTitle.textContent = state.title || "New tab";
      favLetter.textContent = (state.title || "").trim().charAt(0).toUpperCase();
      root.dataset.load = state.load;
      root.dataset.security = state.security;
      root.classList.toggle("loading", state.load === "started" || state.load === "head-parsed");
      buttons("back").disabled = !state.canGoBack;
      buttons("forward").disabled = !state.canGoForward;
    },
    "favicon": ({ url }) => {
      fav.classList.toggle("has-icon", Boolean(url));
      if (url) {
        favImage.src = url;
      } else {
        favImage.removeAttribute("src");
      }
    },
    "status": ({ text }) => {
      status.textContent = text || "";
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
