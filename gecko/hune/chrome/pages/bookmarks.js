// SPDX-License-Identifier: MPL-2.0
//
// Hune's bookmarks page (hune://bookmarks, about:bookmarks): a folder tree
// on the left, one 32 px line per bookmark on the right; search, open,
// edit, delete, new folder, import and export, drag a line onto a folder.
// Reads and writes through PlacesUtils.bookmarks, and redraws when
// bookmarks change anywhere (star button, another window).
// design/refonte/05-bookmarks.html.

"use strict";

(async () => {
  const { t, open, el, ibtn, icon, favicon, pageHead, searchField, chromeWindow, pickFile, toast } =
    globalThis.HuneLibrary;
  const core = globalThis.HuneLibraryCore;
  const { PlacesUtils } = ChromeUtils.importESModule(
    "resource://gre/modules/PlacesUtils.sys.mjs",
  );
  const B = PlacesUtils.bookmarks;

  const folders = document.getElementById("folders");
  const items = document.getElementById("items");
  const nothing = document.getElementById("nothing");

  const ROOTS = new Map([
    [B.toolbarGuid, "Bookmarks bar"],
    [B.menuGuid, "Bookmarks menu"],
    [B.unfiledGuid, "Other bookmarks"],
  ]);
  const isFolder = (n) => n.type === PlacesUtils.TYPE_X_MOZ_PLACE_CONTAINER;
  const titleOf = (n) => ROOTS.has(n.guid) ? t(ROOTS.get(n.guid)) : n.title;
  const DRAG = "text/x-hune-bookmark";

  let tree = null;
  /** "all" or the guid of the folder shown. */
  let selected = "all";
  let query = "";
  let editing = null;

  // ----- The header.

  const head = document.getElementById("head");
  const search = searchField("Search bookmarks", (q) => {
    query = q;
    redraw();
  });
  const newFolder = ibtn("folderplus", "New folder", async () => {
    const parent = selected === "all" ? B.unfiledGuid : selected;
    const folder = await B.insert({
      parentGuid: parent,
      type: B.TYPE_FOLDER,
      title: t("New folder"),
    });
    selected = parent;
    editing = folder.guid;
  }, "boxed md");
  const tools = [
    search.field,
    newFolder,
    ibtn("import", "Import bookmarks…", () => {
      const { MigrationUtils } = ChromeUtils.importESModule(
        "moz-src:///browser/components/migration/MigrationUtils.sys.mjs",
      );
      MigrationUtils.showMigrationWizard(chromeWindow(), {
        entrypoint: MigrationUtils.MIGRATION_ENTRYPOINTS.PLACES,
      });
    }, "boxed md"),
    ibtn("external", "Export bookmarks…", async () => {
      const path = await pickFile(
        "save",
        "Export bookmarks",
        "*.html",
        "HTML file",
        "bookmarks.html",
      );
      if (!path) return;
      try {
        const { BookmarkHTMLUtils } = ChromeUtils.importESModule(
          "resource://gre/modules/BookmarkHTMLUtils.sys.mjs",
        );
        await BookmarkHTMLUtils.exportToFile(path);
        toast(t("Bookmarks exported"));
      } catch (e) {
        console.error("[HuneBookmarks]", e);
        toast(t("The bookmarks could not be exported"));
      }
    }, "boxed md"),
  ];
  head.append(pageHead("Bookmarks", "", tools).head);

  // ----- The tree on the left.

  /** Guids from the top to a folder, null if it is not in the tree. */
  function pathTo(node, guid, trail = []) {
    if (node.guid === guid) return [...trail, node];
    for (const c of node.children ?? []) {
      if (!isFolder(c)) continue;
      const found = pathTo(c, guid, [...trail, node]);
      if (found) return found;
    }
    return null;
  }

  function folderLine(node, { count, isAll = false, onDrop } = {}) {
    const row = el("div", "drow");
    row.tabIndex = 0;
    row.append(
      icon(isAll ? "bookmark" : "folder", "s14"),
      el("span", "t", isAll ? t("All bookmarks") : titleOf(node)),
      el("span", "n", String(count)),
    );
    const id = isAll ? "all" : node.guid;
    row.classList.toggle("sel", selected === id && !query);
    const go = () => {
      selected = id;
      query = "";
      search.input.value = "";
      editing = null;
      redraw();
    };
    row.addEventListener("click", go);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter") go();
    });
    if (!isAll) wireDrop(row, node.guid);
    return row;
  }

  function wireDrop(row, guid) {
    row.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes(DRAG)) return;
      e.preventDefault();
      row.classList.add("drop");
    });
    row.addEventListener("dragleave", () => row.classList.remove("drop"));
    row.addEventListener("drop", async (e) => {
      row.classList.remove("drop");
      const moved = e.dataTransfer.getData(DRAG);
      if (!moved || moved === guid) return;
      e.preventDefault();
      try {
        await B.update({ guid: moved, parentGuid: guid, index: B.DEFAULT_INDEX });
      } catch (err) {
        console.error("[HuneBookmarks]", err);
      }
    });
  }

  function drawFolders() {
    folders.textContent = "";
    const expanded = new Set(
      (selected === "all" ? [] : pathTo(tree, selected) ?? []).map((n) => n.guid),
    );
    folders.append(
      folderLine(null, {
        count: core.countBookmarks(tree) - mobileCount(),
        isAll: true,
      }),
    );
    const add = (node, into, depth) => {
      into.append(folderLine(node, { count: core.countBookmarks(node) }));
      // The first two levels are always open, as in the mock-up; deeper
      // folders open along the path to the one shown.
      if (depth < 2 || expanded.has(node.guid) || node.guid === selected) {
        const subs = (node.children ?? []).filter(isFolder);
        if (!subs.length) return;
        const box = el("div", "sub");
        for (const s of subs) add(s, box, depth + 1);
        into.append(box);
      }
    };
    for (const root of tree.children ?? []) {
      if (!ROOTS.has(root.guid)) continue;
      if (!(root.children?.length) && root.guid !== B.unfiledGuid) continue;
      add(root, folders, 0);
    }
  }

  function mobileCount() {
    const m = (tree.children ?? []).find((c) => c.guid === B.mobileGuid);
    return m ? core.countBookmarks(m) : 0;
  }

  // ----- The lines on the right.

  function editLine(row, node) {
    row.classList.add("editing");
    row.draggable = false;
    row.textContent = "";
    const name = document.createElement("input");
    name.className = "edit";
    name.value = node.title ?? "";
    name.placeholder = t("Name");
    name.setAttribute("aria-label", t("Name"));
    row.append(name);
    let address = null;
    if (node.uri) {
      address = document.createElement("input");
      address.className = "edit";
      address.value = node.uri;
      address.placeholder = t("Address");
      address.setAttribute("aria-label", t("Address"));
      row.append(address);
    }
    const save = async () => {
      const change = { guid: node.guid };
      if (name.value !== node.title) change.title = name.value;
      if (address && address.value.trim() !== node.uri) {
        try {
          change.url = new URL(address.value.trim()).href;
        } catch (_) {
          address.focus();
          return;
        }
      }
      editing = null;
      if (Object.keys(change).length > 1) await B.update(change);
      else redraw();
    };
    for (const input of [name, address].filter(Boolean)) {
      input.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") save();
        if (e.key === "Escape") {
          editing = null;
          redraw();
        }
      });
    }
    row.append(
      ibtn("check", "Save", save, "xs"),
      ibtn("x", "Cancel", () => {
        editing = null;
        redraw();
      }, "xs"),
    );
    name.focus();
    name.select();
  }

  function itemLine(node) {
    const folder = isFolder(node);
    const row = el("div", "drow");
    row.tabIndex = 0;
    row.dataset.guid = node.guid;
    const root = ROOTS.has(node.guid);
    if (folder) {
      row.append(
        icon("folder", "s14"),
        el("span", "t", titleOf(node)),
        el("span", "d", String(core.countBookmarks(node))),
      );
      if (!root) wireDrop(row, node.guid);
    } else {
      const d = el("span", "d", core.host(node.uri));
      d.title = node.uri;
      row.append(favicon(node.uri), el("span", "t", node.title || core.host(node.uri)), d);
    }
    if (!root) {
      const acts = el("span", "acts");
      if (!folder) {
        acts.append(
          ibtn("plus", "Open in a new tab", () => open(node.uri, { ctrlKey: true }), "xs"),
        );
      }
      acts.append(
        ibtn("pencil", "Edit", () => {
          editing = node.guid;
          editLine(row, node);
        }, "xs"),
        ibtn("trash", "Delete", async () => {
          if (
            folder && node.children?.length &&
            !confirm(t("Delete this folder and everything in it?"))
          ) return;
          await B.remove(node.guid);
        }, "xs"),
      );
      row.append(acts);
      row.draggable = true;
      row.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData(DRAG, node.guid);
        e.dataTransfer.effectAllowed = "move";
      });
    }
    row.addEventListener("click", (e) => {
      if (editing === node.guid) return;
      if (folder) {
        selected = node.guid;
        redraw();
      } else {
        open(node.uri, e);
      }
    });
    row.addEventListener("auxclick", (e) => {
      if (e.button === 1 && !folder) open(node.uri, e);
    });
    row.addEventListener("keydown", (e) => {
      if (e.target === row && e.key === "Enter") row.click();
    });
    if (editing === node.guid) editLine(row, node);
    return row;
  }

  function crumb(parts, n) {
    const c = el("div", "crumb");
    parts.forEach((p, i) => {
      if (i) c.append(icon("chevr", "s14"));
      if (i === parts.length - 1) c.append(el("b", "", p));
      else c.append(document.createTextNode(p));
    });
    c.append(el("span", "n", String(n)));
    return c;
  }

  async function drawItems() {
    items.textContent = "";
    let shown = [];
    let heading;
    if (query) {
      const found = await B.search(query);
      shown = found.filter((b) => b.type === B.TYPE_BOOKMARK).map((b) => ({
        guid: b.guid,
        title: b.title,
        uri: b.url.href,
        type: PlacesUtils.TYPE_X_MOZ_PLACE,
      }));
      heading = crumb([t("Search results")], shown.length);
    } else if (selected === "all") {
      shown = (tree.children ?? [])
        .filter((r) => ROOTS.has(r.guid))
        .flatMap((r) => core.flattenBookmarks(r));
      heading = crumb([t("All bookmarks")], shown.length);
    } else {
      const trail = pathTo(tree, selected);
      const node = trail.at(-1);
      const children = (node.children ?? []).filter((c) =>
        c.type !== PlacesUtils.TYPE_X_MOZ_PLACE_SEPARATOR
      );
      shown = [
        ...children.filter(isFolder),
        ...children.filter((c) => !isFolder(c)),
      ];
      heading = crumb(
        [t("All bookmarks"), ...trail.slice(1).map(titleOf)],
        core.countBookmarks(node),
      );
    }
    items.append(heading);
    for (const n of shown) items.append(itemLine(n));
    nothing.hidden = shown.length > 0;
    newFolder.hidden = !!query;
  }

  let drawTurn = 0;
  async function draw() {
    const myTurn = ++drawTurn;
    const fresh = await PlacesUtils.promiseBookmarksTree(B.rootGuid);
    if (myTurn !== drawTurn) return;
    tree = fresh;
    if (selected !== "all" && !pathTo(tree, selected)) selected = "all";
    drawFolders();
    await drawItems();
  }

  const redraw = () => draw().catch((e) => console.error("[HuneBookmarks]", e));
  let pending = 0;
  // A change made elsewhere waits while a line is being edited here, so the
  // text typed in it is not thrown away.
  const listener = () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (editing && items.contains(document.activeElement)) listener();
      else redraw();
    }, editing ? 1000 : 100);
  };
  const events = [
    "bookmark-added",
    "bookmark-removed",
    "bookmark-moved",
    "bookmark-title-changed",
    "bookmark-url-changed",
  ];
  PlacesUtils.observers.addListener(events, listener);
  addEventListener(
    "unload",
    () => PlacesUtils.observers.removeListener(events, listener),
  );

  redraw();
})();
