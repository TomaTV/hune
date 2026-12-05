// SPDX-License-Identifier: MPL-2.0
//
// Hune's downloads page (hune://downloads, about:hune-downloads): what is
// running with its progress, then finished downloads by day. A failure or a
// block says why in one plain line, with the one action that helps. Reads
// Firefox's download list (Downloads.sys.mjs) and redraws as it changes.
// design/refonte/05-downloads.html.

"use strict";

(async () => {
  const { t, el, ibtn, icon, pageHead, toast } = globalThis.HuneLibrary;
  const core = globalThis.HuneLibraryCore;
  const lang = globalThis.HuneI18n?.lang ?? "en";
  const { Downloads } = ChromeUtils.importESModule(
    "resource://gre/modules/Downloads.sys.mjs",
  );

  const head = document.getElementById("head");
  const box = document.getElementById("list");
  const nothing = document.getElementById("nothing");
  const AUDIO = /\.(mp3|flac|wav|ogg|opus|m4a|aac)$/i;

  const list = await Downloads.getList(Downloads.ALL);
  const all = new Set(await list.getAll());
  let folderPath = "";
  const opened = new Set();

  async function openFolder() {
    try {
      const { FileUtils } = ChromeUtils.importESModule(
        "resource://gre/modules/FileUtils.sys.mjs",
      );
      new FileUtils.File(folderPath).launch();
    } catch (e) {
      console.error("[HuneDownloads]", e);
    }
  }

  function drawHead() {
    head.textContent = "";
    const h = pageHead(
      "Downloads",
      folderPath ? t("In {folder}").replace("{folder}", folderPath) : "",
      [
        ibtn("folder", "Open the folder", openFolder, "boxed md"),
        ibtn("trash", "Clear the list", () => list.removeFinished(), "boxed md"),
      ],
    );
    head.append(h.head);
  }

  const running = (d) => !d.stopped && !d.succeeded && !d.error && !d.canceled;
  const act = (fn) => async () => {
    try {
      await fn();
    } catch (e) {
      console.error("[HuneDownloads]", e);
      toast(t("That did not work: the file may have been moved or deleted"));
    }
  };

  function line(d) {
    const info = core.describeDownload(d, lang, t);
    const row = el("div", "row");
    const ficon = el("span", "ficon");
    ficon.append(icon(
      info.state === "blocked"
        ? "shield"
        : AUDIO.test(info.name)
        ? "audio"
        : "file",
    ));
    const main = el("div", "main");
    main.append(el("span", "t", info.name));
    const detail = el("span", info.bad ? "d bad" : "d", info.detail);
    main.append(detail);
    if (info.state === "running" || info.state === "paused") {
      const bar = el("div", "bar");
      bar.setAttribute("role", "progressbar");
      const fill = document.createElement("i");
      if (info.percent === null) bar.classList.add("unknown");
      else {
        fill.style.width = `${info.percent}%`;
        bar.setAttribute("aria-valuenow", String(Math.round(info.percent)));
      }
      bar.append(fill);
      main.append(bar);
    }
    if (info.state === "blocked" && opened.has(d)) {
      main.append(el(
        "span",
        "d",
        t("Hune stopped this file before it could run. You can remove it from the list."),
      ));
    }
    row.append(ficon, main);
    const acts = el("span", "acts");
    const word = (label, cls, fn) => {
      const b = el("button", `btn sm ${cls}`.trim(), t(label));
      b.type = "button";
      b.addEventListener("click", act(fn));
      return b;
    };
    switch (info.state) {
      case "running":
      case "paused":
        acts.append(ibtn("x", "Cancel the download", act(async () => {
          await d.cancel();
          await d.removePartialData();
        })));
        break;
      case "done":
        acts.append(
          word("Open", "", () => d.launch()),
          ibtn("folder", "Show in folder", act(() => d.showContainingDirectory())),
          ibtn("x", "Remove from the list", act(() => list.remove(d)), "xs"),
        );
        break;
      case "failed":
      case "canceled":
        acts.append(
          ibtn("reload", "Try again", act(() => d.start())),
          ibtn("x", "Remove from the list", act(() => list.remove(d)), "xs"),
        );
        break;
      case "blocked":
        acts.append(
          word("Details", "quiet", () => {
            if (opened.has(d)) opened.delete(d);
            else opened.add(d);
            redraw();
          }),
          ibtn("x", "Remove from the list", act(async () => {
            await list.remove(d);
            await d.finalize(true);
          }), "xs"),
        );
        break;
    }
    row.append(acts);
    return row;
  }

  function group(title, rows) {
    box.append(el("div", "group-title", title));
    const l = el("div", "list");
    for (const r of rows) l.append(r);
    box.append(l);
  }

  function draw() {
    box.textContent = "";
    const sorted = [...all].sort((a, b) =>
      (b.startTime?.getTime?.() ?? 0) - (a.startTime?.getTime?.() ?? 0)
    );
    const now = new Date();
    const live = sorted.filter(running);
    if (live.length) group(t("In progress"), live.map(line));
    let last = "";
    let rows = [];
    let title = "";
    for (const d of sorted) {
      if (running(d)) continue;
      const when = d.startTime ?? now;
      const key = core.dayKey(when);
      if (key !== last) {
        if (rows.length) group(title, rows);
        last = key;
        rows = [];
        const [name, rest] = core.dayHeading(when, now, lang, t);
        title = rest ? `${name} · ${rest}` : name;
      }
      rows.push(line(d));
    }
    if (rows.length) group(title, rows);
    nothing.hidden = all.size > 0;
  }

  let queued = 0;
  function redraw() {
    clearTimeout(queued);
    queued = setTimeout(draw, 150);
  }

  await list.addView({
    onDownloadAdded(d) {
      all.add(d);
      redraw();
    },
    onDownloadChanged: redraw,
    onDownloadRemoved(d) {
      all.delete(d);
      opened.delete(d);
      redraw();
    },
  });

  drawHead();
  draw();
  try {
    folderPath = await Downloads.getPreferredDownloadsDirectory();
    drawHead();
  } catch (e) {
    console.error("[HuneDownloads]", e);
  }
})();
