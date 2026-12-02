// The window frame's script (window.html): IPC with Hune, hit regions and
// the frame's buttons. The protocol is in hune-core/src/ipc.rs.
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
      throw new Error(`hune: ${command}: ${reply.error} ${reply.message}`);
    }
    return reply;
  };
  const report = (error) => console.error(String(error));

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

  const address = document.getElementById("address");

  // Events from Hune (hune-core's ipc::Event), by type.
  const handlers = {
    "maximized": ({ on }) => {
      document.documentElement.classList.toggle("maximized", on);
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
