// SPDX-License-Identifier: MPL-2.0
//
// Hune's bookmarks page (about:bookmarks): browse folders, search, open,
// rename, change an address, delete, add a folder, import from another
// browser. Reads and writes through PlacesUtils.bookmarks, and redraws when
// bookmarks change anywhere (bookmarks bar, star button, another window).

"use strict";

(async () => {
  const { t, open, nav, entry, onSearch, chromeWindow } = globalThis.HuneLibrary;
  const { PlacesUtils } = ChromeUtils.importESModule(
    "resource://gre/modules/PlacesUtils.sys.mjs",
  );
  const B = PlacesUtils.bookmarks;

  nav("about:bookmarks");
  const list = document.getElementById("list");
  const crumbs = document.getElementById("crumbs");
  const filter = document.getElementById("filter");
  const nothing = document.getElementById("nothing");

  const ROOTS = [
    [B.toolbarGuid, "Bookmarks bar"],
    [B.menuGuid, "Bookmarks menu"],
    [B.unfiledGuid, "Other bookmarks"],
  ];
  const rootTitle = new Map(ROOTS);
  /** Folders from the top to the one shown; empty at the top level. */
  let path = [];
  let query = "";
  let editing = null; // guid of the row being edited

  function drawCrumbs() {
    crumbs.textContent = "";
    const add = (label, depth) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", () => {
        path = path.slice(0, depth);
        query = "";
        filter.value = "";
        draw();
      });
      crumbs.append(b);
    };
    add(t("All bookmarks"), 0);
    path.forEach((f, i) => {
      const sep = document.createElement("span");
      sep.className = "sep";
      sep.textContent = "›";
      crumbs.append(sep);
      add(f.title, i + 1);
    });
  }

  const titleOf = (node) =>
    rootTitle.has(node.guid) ? t(rootTitle.get(node.guid)) : node.title;

  function editRow(row, node) {
    row.classList.add("editing");
    const text = row.querySelector(".text");
    text.textContent = "";
    const name = document.createElement("input");
    name.value = node.title ?? "";
    name.placeholder = t("Name");
    name.setAttribute("aria-label", t("Name"));
    text.append(name);
    let address = null;
    if (node.uri) {
      address = document.createElement("input");
      address.value = node.uri;
      address.placeholder = t("Address");
      address.setAttribute("aria-label", t("Address"));
      text.append(address);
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
      else draw();
    };
    for (const input of [name, address].filter(Boolean)) {
      input.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") save();
        if (e.key === "Escape") {
          editing = null;
          draw();
        }
      });
    }
    name.focus();
    name.select();
  }

  function row(node) {
    const isFolder = node.type === PlacesUtils.TYPE_X_MOZ_PLACE_CONTAINER;
    const isRoot = rootTitle.has(node.guid);
    const tools = isRoot ? [] : [
      ["Edit", "edit", (r) => {
        editing = node.guid;
        editRow(r, node);
      }],
      ["Delete", "remove", async () => {
        if (
          isFolder && node.children?.length &&
          !confirm(t("Delete this folder and everything in it?"))
        ) return;
        await B.remove(node.guid);
      }],
    ];
    if (!isFolder) {
      tools.unshift(["Open in a new tab", "open", () =>
        open(node.uri, { ctrlKey: true })]);
    }
    const r = entry({
      title: titleOf(node),
      url: isFolder ? null : node.uri,
      folder: isFolder,
      tools,
      onOpen: (e) => {
        if (editing === node.guid) return;
        if (isFolder) {
          path.push({ guid: node.guid, title: titleOf(node) });
          draw();
        } else {
          open(node.uri, e);
        }
      },
    });
    if (editing === node.guid) editRow(r, node);
    return r;
  }

  let drawTurn = 0;
  async function draw() {
    const myTurn = ++drawTurn;
    drawCrumbs();
    crumbs.hidden = !!query;
    const group = document.createElement("div");
    group.className = "group";
    if (query) {
      const found = await B.search(query);
      for (const b of found) {
        if (b.type !== B.TYPE_BOOKMARK) continue;
        group.append(row({
          guid: b.guid,
          title: b.title,
          uri: b.url.href,
          type: PlacesUtils.TYPE_X_MOZ_PLACE,
        }));
      }
    } else if (!path.length) {
      for (const [guid] of ROOTS) {
        const tree = await PlacesUtils.promiseBookmarksTree(guid);
        group.append(row(tree));
      }
    } else {
      const tree = await PlacesUtils.promiseBookmarksTree(path.at(-1).guid);
      const children = (tree?.children ?? []).filter((c) =>
        c.type !== PlacesUtils.TYPE_X_MOZ_PLACE_SEPARATOR
      );
      // Folders first, each part in the order the user arranged.
      const folders = children.filter((c) =>
        c.type === PlacesUtils.TYPE_X_MOZ_PLACE_CONTAINER
      );
      for (const c of folders) group.append(row(c));
      for (const c of children) if (!folders.includes(c)) group.append(row(c));
    }
    // A newer draw (typing, a bookmark change) started meanwhile.
    if (myTurn !== drawTurn) return;
    list.textContent = "";
    if (group.children.length) list.append(group);
    nothing.hidden = group.children.length > 0;
    document.getElementById("new-folder").hidden = !path.length || !!query;
  }

  const redraw = () => draw().catch((e) => console.error("[HuneBookmarks]", e));
  let pending = 0;
  // A change made elsewhere waits while a row is being edited here, so
  // the text typed in it is not thrown away.
  const listener = () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (editing && list.contains(document.activeElement)) listener();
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
  addEventListener("unload", () =>
    PlacesUtils.observers.removeListener(events, listener)
  );

  onSearch(filter, (q) => {
    query = q;
    redraw();
  });
  document.getElementById("new-folder").addEventListener("click", async () => {
    const folder = await B.insert({
      parentGuid: path.at(-1).guid,
      type: B.TYPE_FOLDER,
      title: t("New folder"),
    });
    editing = folder.guid;
  });
  document.getElementById("import").addEventListener("click", () => {
    const { MigrationUtils } = ChromeUtils.importESModule(
      "moz-src:///browser/components/migration/MigrationUtils.sys.mjs",
    );
    MigrationUtils.showMigrationWizard(chromeWindow(), {
      entrypoint: MigrationUtils.MIGRATION_ENTRYPOINTS.PLACES,
    });
  });
  redraw();
})();
