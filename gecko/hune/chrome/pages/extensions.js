// SPDX-License-Identifier: MPL-2.0
//
// Hune's extensions page (hune://extensions, about:hune-extensions; it
// stands in for about:addons): the installed extensions (on/off, options,
// private windows, site access, pin to the address bar, remove) and Hune's
// mods (CSS files loaded by Floorp's user CSS loader, driven through the
// window's "hune-mods" event, see hune-mods/index.ts). Runs with the system
// principal, like about:settings. The pure rules are in extensions-model.js.

"use strict";

(async () => {
  const t = globalThis.HuneI18n?.t ?? ((s) => s);
  const lang = globalThis.HuneI18n?.lang ?? "en";
  const M = globalThis.HuneExtModel;
  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);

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

  const { AddonManager } = ChromeUtils.importESModule(
    "resource://gre/modules/AddonManager.sys.mjs",
  );
  const { ExtensionPermissions } = ChromeUtils.importESModule(
    "resource://gre/modules/ExtensionPermissions.sys.mjs",
  );

  // The toolbar API is a global of the browser window (its module path
  // changes between Firefox versions).
  const toolbar = () => chromeWindow()?.CustomizableUI ?? null;

  const chromeWindow = () => {
    try {
      return globalThis.browsingContext.topChromeWindow;
    } catch (_) {
      return null;
    }
  };
  function openInTab(url) {
    const win = chromeWindow();
    if (win?.openTrustedLinkIn) win.openTrustedLinkIn(url, "tab");
    else location.href = url;
  }

  // --- small builders ---------------------------------------------------
  const ICONS = {
    sliders:
      '<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>',
    chevd: '<path d="M3.5 6L8 10.5 12.5 6"/>',
    chevr: '<path d="M6 3.5L10.5 8 6 12.5"/>',
    trash:
      '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9"/>',
    folder:
      '<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/>',
  };
  function svg(name) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("class", "i s14");
    s.setAttribute("viewBox", "0 0 16 16");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name];
    return s;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function iconButton(icon, tip, onClick, extra = "") {
    const b = el("button", `ib tip-up ${extra}`.trim());
    b.type = "button";
    b.dataset.tip = tip;
    b.setAttribute("aria-label", tip);
    b.append(svg(icon));
    b.addEventListener("click", onClick);
    return b;
  }
  function toggle(on, label, onChange) {
    const b = el("button", "toggle");
    b.type = "button";
    b.setAttribute("role", "switch");
    b.setAttribute("aria-label", label);
    b.setAttribute("aria-checked", String(on));
    b.addEventListener("click", async () => {
      const next = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", String(next));
      try {
        await onChange(next);
      } catch (e) {
        console.error("[HuneExtensions]", e);
        b.setAttribute("aria-checked", String(!next));
      }
    });
    return b;
  }
  function optionRow(title, control, hint) {
    const row = el("div", "srow");
    const main = el("div", "main");
    main.append(el("div", "t", title));
    if (hint) main.append(el("div", "d", hint));
    row.append(main, control);
    return row;
  }

  // --- extensions -------------------------------------------------------
  const expanded = new Set();

  function logo(addon) {
    const url = addon.iconURL || addon.icons?.[32] || addon.icons?.[48];
    const letter = () => el("span", "logo", (addon.name || "?")[0].toUpperCase());
    if (!url) return letter();
    const img = el("img", "logo");
    img.alt = "";
    img.src = url;
    img.addEventListener("error", () => img.replaceWith(letter()), { once: true });
    return img;
  }

  function policyOf(addon) {
    try {
      return WebExtensionPolicy.getByID(addon.id);
    } catch (_) {
      return null;
    }
  }

  const widgetOf = (addon) => {
    try {
      return toolbar()?.getWidget(M.widgetId(addon.id))?.id
        ? M.widgetId(addon.id)
        : null;
    } catch (_) {
      return null;
    }
  };
  const isPinned = (wid) => {
    try {
      return toolbar()?.getPlacementOfWidget(wid)?.area === "nav-bar";
    } catch (_) {
      return false;
    }
  };

  async function optionsFor(addon) {
    const box = el("div", "opts");
    const granted = await ExtensionPermissions.get(addon.id);

    const wid = widgetOf(addon);
    if (wid) {
      box.append(optionRow(
        t("Pin to the address bar"),
        toggle(isPinned(wid), t("Pin to the address bar"), (on) => {
          const ui = toolbar();
          ui.addWidgetToArea(
            wid,
            on ? ui.AREA_NAVBAR : ui.AREA_ADDONS,
          );
          setTimeout(refresh, 100);
        }),
      ));
    }

    if (addon.permissions & AddonManager.PERM_CAN_CHANGE_PRIVATEBROWSING_ACCESS) {
      box.append(optionRow(
        t("Allow in private windows"),
        toggle(M.allowedInPrivate(granted.permissions), t("Allow in private windows"), async (on) => {
          const change = { permissions: [M.PRIVATE_PERM], origins: [] };
          if (on) await ExtensionPermissions.add(addon.id, change);
          else await ExtensionPermissions.remove(addon.id, change);
        }),
      ));
    }

    const asked = addon.userPermissions?.origins ?? [];
    if (M.asksAllSites(asked)) {
      const sel = el("select", "select");
      const mv3 = (policyOf(addon)?.extension?.manifestVersion ?? 2) >= 3;
      const options = [["all", t("All sites")], ["click", t("Only when I click")]];
      for (const [value, label] of options) {
        const o = el("option", "", label);
        o.value = value;
        sel.append(o);
      }
      // A Manifest V2 extension holds its site access from install and
      // Firefox cannot take it back: shown, not editable.
      sel.value = mv3 ? M.siteAccess(granted.origins) : "all";
      sel.disabled = !mv3;
      sel.setAttribute("aria-label", t("Site access"));
      sel.addEventListener("change", async () => {
        const c = M.siteAccessChange(asked, sel.value);
        const change = { permissions: c.permissions, origins: c.origins };
        if (c.grant) await ExtensionPermissions.add(addon.id, change);
        else await ExtensionPermissions.remove(addon.id, change);
      });
      box.append(optionRow(t("Site access"), sel));
    }

    const remove = el("button", "btn sm danger");
    remove.type = "button";
    remove.append(svg("trash"), document.createTextNode(t("Remove")));
    remove.addEventListener("click", () => {
      const ok = Services.prompt.confirm(
        window,
        t("Remove the extension"),
        t("Remove {name}? You can install it again from the catalogue.")
          .replace("{name}", addon.name),
      );
      if (ok) addon.uninstall(true);
    });
    box.append(optionRow(
      t("Remove the extension"),
      remove,
      t("You can install it again from the catalogue."),
    ));
    return box;
  }

  async function extensionRow(addon, list) {
    const off = addon.userDisabled;
    const row = el("div", `ext${off ? " off" : ""}`);
    const main = el("div", "main");
    const title = el("div", "t", addon.name);
    const wid = widgetOf(addon);
    if (wid && !off && isPinned(wid)) {
      title.append(el("span", "tag ok", t("Pinned")));
    }
    main.append(title);
    if (addon.description) main.append(el("div", "d", addon.description));

    const ctl = el("div", "ctl");
    if (!off && addon.optionsURL) {
      ctl.append(iconButton("sliders", t("Extension options"), () => {
        openInTab(addon.optionsURL);
      }));
    }
    const open = expanded.has(addon.id);
    const fold = iconButton(open ? "chevd" : "chevr", open ? t("Collapse") : t("Expand"), () => {
      if (expanded.has(addon.id)) expanded.delete(addon.id);
      else expanded.add(addon.id);
      refresh();
    });
    fold.setAttribute("aria-expanded", String(open));
    ctl.append(
      fold,
      toggle(!off, addon.name, async (on) => {
        if (on) await addon.enable();
        else await addon.disable();
      }),
    );
    row.append(logo(addon), main, ctl);
    list.append(row);
    if (open) list.append(await optionsFor(addon));
  }

  let refreshing = false;
  let again = false;
  async function refresh() {
    if (refreshing) {
      again = true;
      return;
    }
    refreshing = true;
    try {
      const addons = M.sorted(
        (await AddonManager.getAddonsByTypes(["extension"])).filter(M.listed),
        lang,
      );
      const list = el("div");
      for (const a of addons) await extensionRow(a, list);
      if (!addons.length) {
        list.append(el("div", "empty", t("No extension yet. Find some in the catalogue.")));
      }
      $("extensions").replaceChildren(...list.childNodes);
      $("count").textContent = M.count(addons.length, t);
    } catch (e) {
      console.error("[HuneExtensions]", e);
    } finally {
      refreshing = false;
      if (again) {
        again = false;
        refresh();
      }
    }
  }

  const listener = {
    onEnabled: refresh,
    onDisabled: refresh,
    onInstalled: refresh,
    onUninstalled: refresh,
    onPropertyChanged: refresh,
  };
  AddonManager.addAddonListener(listener);
  addEventListener("unload", () => {
    AddonManager.removeAddonListener(listener);
    Services.prefs.removeObserver("hune.theme.mode", applyTheme);
  });

  $("find").addEventListener("click", () => {
    openInTab("https://addons.mozilla.org/firefox/extensions/");
  });

  // --- mods (Floorp's user CSS loader, driven through the window) -------
  const DISABLED_PREF = "UserCSSLoader.disabled_list";
  function modsFolder() {
    const custom = Services.prefs.getStringPref("UserCSSLoader.FOLDER", "");
    return custom ||
      PathUtils.join(Services.dirsvc.get("ProfD", Ci.nsIFile).path, "chrome", "CSS");
  }
  function askWindow(request) {
    chromeWindow()?.dispatchEvent(
      new CustomEvent("hune-mods", { detail: JSON.stringify(request) }),
    );
  }

  async function installedMods() {
    const folder = modsFolder();
    if (!(await IOUtils.exists(folder))) return [];
    return (await IOUtils.getChildren(folder))
      .map((p) => PathUtils.filename(p))
      .filter(M.isMod)
      .sort();
  }

  async function renderMods() {
    const names = await installedMods();
    const disabled = M.disabledMods(Services.prefs.getStringPref(DISABLED_PREF, ""));
    const list = $("mods");
    list.replaceChildren();
    if (!names.length) {
      list.append(el("div", "empty", t("No mod yet. Add one below or put a .css file in the mods folder.")));
    }
    for (const name of names) {
      const row = el("div", "row mod");
      const main = el("div", "main");
      main.append(el("div", "t", name));
      row.append(main, toggle(!disabled.includes(name), name, (on) => {
        askWindow({ action: "set", name, enabled: on });
      }));
      list.append(row);
    }
    list.append(modsFolderRow());

    let items = [];
    try {
      items = await (await fetch("chrome://hune-mods/content/gallery.json")).json();
    } catch (e) {
      console.error("[HuneExtensions] mods gallery", e);
    }
    const gallery = $("gallery");
    gallery.replaceChildren();
    for (const item of items) {
      const row = el("div", "row");
      const main = el("div", "main");
      main.append(el("div", "t", t(item.name)), el("div", "d", t(item.about)));
      const has = names.includes(item.file);
      const add = el("button", "btn sm", has ? t("Added") : t("Add"));
      add.type = "button";
      add.disabled = has;
      add.addEventListener("click", async () => {
        const css = await (await fetch(`chrome://hune-mods/content/${item.file}`)).text();
        await IOUtils.makeDirectory(modsFolder(), { ignoreExisting: true });
        await IOUtils.writeUTF8(PathUtils.join(modsFolder(), item.file), css);
        askWindow({ action: "rebuild" });
        setTimeout(renderMods, 300);
      });
      row.append(el("span", "kind", t(item.kind)), main, add);
      gallery.append(row);
    }
  }

  function modsFolderRow() {
    const row = el("div", "row");
    const main = el("div", "main");
    main.append(el("div", "d", t("Mods folder")));
    row.append(
      main,
      iconButton("folder", t("Open the mods folder"), () => askWindow({ action: "open" })),
    );
    return row;
  }

  // --- tabs: hune://extensions and hune://extensions/mods ---------------
  function show(which) {
    for (const name of ["extensions", "mods"]) {
      $(`view-${name}`).hidden = name !== which;
      $(`tab-${name}`).setAttribute("aria-selected", String(name === which));
    }
    $("find").hidden = which !== "extensions";
    if (which === "mods") renderMods();
  }
  for (const name of ["extensions", "mods"]) {
    $(`tab-${name}`).addEventListener("click", () => show(name));
  }
  show(location.hash === "#mods" ? "mods" : "extensions");
  await refresh();
})();
