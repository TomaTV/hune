// SPDX-License-Identifier: MPL-2.0
//
// Hune's passwords page (hune://passwords, about:hune-passwords, also
// about:logins): the saved logins on the left, the chosen one on the right.
// Nothing is shown in clear until asked; the list keeps no password, only a
// "reused" flag worked out once. A password is read from the login manager
// when it is revealed or copied, and dropped again. Secrets are never
// logged. A CSV is read or written only when the user asks.
// design/refonte/05-passwords.html.

"use strict";

(async () => {
  const { t, el, ibtn, icon, favicon, pageHead, searchField, open, pickFile, toast } =
    globalThis.HuneLibrary;
  const core = globalThis.HuneLibraryCore;
  const lang = globalThis.HuneI18n?.lang ?? "en";

  const head = document.getElementById("head");
  const listBox = document.getElementById("logins");
  const detail = document.getElementById("detail");
  const nothing = document.getElementById("nothing");
  const MASK = "••••••••••••";

  /** What the list holds: no password. */
  let records = [];
  let selected = "";
  let query = "";
  /** "view", "edit" or "new". */
  let mode = "view";
  let revealTimer = 0;

  async function readAll() {
    const logins = await Services.logins.getAllLogins();
    const reused = core.reusedLogins(
      logins.map((l) => ({ guid: l.guid, password: l.password })),
    );
    records = logins.map((l) => ({
      guid: l.guid,
      origin: l.origin,
      realm: l.httpRealm,
      username: l.username,
      created: l.timeCreated,
      used: l.timeLastUsed,
      reused: reused.has(l.guid),
    })).sort((a, b) =>
      core.siteOf(a.origin).localeCompare(core.siteOf(b.origin), lang)
    );
  }

  // ----- Windows sign-in before a password is shown, copied, edited or exported.

  // apply.ts turns this to false in every build packaged without --test-page:
  // the stub below has no effect in a release.
  const TEST_BUILD = true;
  const TEST_PREF = "hune.test.reauth";
  const OS_AUTH_PREF = "signon.management.page.os-auth.enabled";

  async function osAuthenticate() {
    // Test-only stub: "allow" or "deny" stands in for the Windows prompt.
    if (TEST_BUILD) {
      const stub = Services.prefs.getStringPref(TEST_PREF, "");
      if (stub) return stub === "allow";
    }
    if (!Services.prefs.getBoolPref(OS_AUTH_PREF, true)) return true;
    // A Windows account with no password has nothing to ask (as in Firefox).
    // Any doubt, or an error here, still goes to the prompt.
    try {
      const { OSKeyStore } = ChromeUtils.importESModule(
        "resource://gre/modules/OSKeyStore.sys.mjs",
      );
      if (typeof OSKeyStore.isBlankPW === "function" && (await OSKeyStore.isBlankPW())) {
        return true;
      }
    } catch (_) {
      // not available: ask
    }
    const store = Cc["@mozilla.org/security/oskeystore;1"].getService(Ci.nsIOSKeyStore);
    await store.asyncReauthenticateUser(
      t("Confirm it is you to see or copy your passwords"),
      t("Passwords"),
      window,
    );
    return true;
  }

  const reauth = core.createReauth({
    authenticate: osAuthenticate,
    // The sign-in lapses: what it opened closes, and a typed password goes.
    onExpire: () => {
      hide();
      if (mode === "edit") {
        mode = "view";
        drawList();
        drawDetail();
        toast(t("Passwords stay hidden until you confirm it is you"));
      }
    },
  });
  /** The copy whose clipboard clear is pending, if any. */
  let pendingClear = null;

  async function allowed() {
    const ok = await reauth.ensure();
    if (!ok) toast(t("Passwords stay hidden until you confirm it is you"));
    return ok;
  }

  function readClipboard() {
    const tr = Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
    tr.init(null);
    tr.addDataFlavor("text/plain");
    Services.clipboard.getData(tr, Ci.nsIClipboard.kGlobalClipboard, null);
    const data = {};
    tr.getTransferData("text/plain", data);
    return data.value?.QueryInterface(Ci.nsISupportsString).data ?? "";
  }

  /** The login itself, read when its password is needed. */
  async function login(guid) {
    const logins = await Services.logins.getAllLogins();
    return logins.find((l) => l.guid === guid) ?? null;
  }

  const day = (ms) =>
    new Date(ms).toLocaleDateString(lang, { day: "numeric", month: "long" });

  // ----- The header and its menu.

  const search = searchField("Search passwords", (q) => {
    query = q;
    drawList();
  });
  const add = el("button", "btn primary");
  add.type = "button";
  add.append(icon("plus", "s14"), t("Add"));
  add.addEventListener("click", () => {
    mode = "new";
    selected = "";
    drawList();
    drawDetail();
  });
  const menu = el("div", "menu");
  menu.hidden = true;
  const menuItem = (label, fn) => {
    const b = el("button", "item", t(label));
    b.type = "button";
    b.addEventListener("click", () => {
      menu.hidden = true;
      fn();
    });
    return b;
  };
  menu.append(
    menuItem("Import from a CSV file…", importCsv),
    menuItem("Export to a CSV file…", exportCsv),
  );
  const more = ibtn("more", "Import a CSV, export…", () => {
    menu.hidden = !menu.hidden;
  }, "boxed md");
  const moreWrap = el("span", "menu-wrap");
  moreWrap.append(more, menu);
  addEventListener("click", (e) => {
    if (!moreWrap.contains(e.target)) menu.hidden = true;
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") menu.hidden = true;
  });

  function drawHead() {
    head.textContent = "";
    const n = records.length;
    const lead = (n === 1 ? t("{n} password") : t("{n} passwords"))
      .replace("{n}", String(n)) + t(", on this computer. Hune sends them nowhere.");
    const h = pageHead("Passwords", lead, [search.field, add, moreWrap]);
    head.append(h.head);
  }

  async function importCsv() {
    const path = await pickFile("open", "Import passwords", "*.csv", "CSV file");
    if (!path) return;
    try {
      const { LoginCSVImport } = ChromeUtils.importESModule(
        "resource://gre/modules/LoginCSVImport.sys.mjs",
      );
      const summary = await LoginCSVImport.importFromCSV(path);
      const added = summary.filter((s) => s.result === "added").length;
      toast(t("{n} added").replace("{n}", String(added)));
      await refresh();
    } catch (e) {
      console.error("[HunePasswords] import failed", e?.name);
      toast(t("That file could not be read as a list of passwords"));
    }
  }

  async function exportCsv() {
    if (!(await allowed())) return;
    if (
      !confirm(
        t("The file will hold your passwords in plain text. Anyone who can read it can use them."),
      )
    ) return;
    const path = await pickFile(
      "save",
      "Export passwords",
      "*.csv",
      "CSV file",
      "passwords.csv",
    );
    if (!path) return;
    try {
      const { LoginExport } = ChromeUtils.importESModule(
        "resource://gre/modules/LoginExport.sys.mjs",
      );
      await LoginExport.exportAsCSV(path);
      toast(t("Passwords exported"));
    } catch (e) {
      console.error("[HunePasswords] export failed", e?.name);
      toast(t("The passwords could not be exported"));
    }
  }

  // ----- The list.

  function drawList() {
    listBox.textContent = "";
    const q = query.toLowerCase();
    const shown = records.filter((r) =>
      !q || core.siteOf(r.origin).toLowerCase().includes(q) ||
      (r.username ?? "").toLowerCase().includes(q)
    );
    for (const r of shown) {
      const row = el("div", "row");
      row.tabIndex = 0;
      row.setAttribute("role", "option");
      const on = r.guid === selected && mode !== "new";
      row.classList.toggle("sel", on);
      row.setAttribute("aria-selected", String(on));
      const main = el("div", "main");
      main.append(
        el("span", "t", core.siteOf(r.origin)),
        el("span", "d", r.username || t("No username")),
      );
      row.append(favicon(r.origin), main);
      if (r.reused) row.append(el("span", "tag warn", t("Reused")));
      const pick = () => {
        selected = r.guid;
        mode = "view";
        hide();
        drawList();
        drawDetail();
      };
      row.addEventListener("click", pick);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter") pick();
      });
      listBox.append(row);
    }
    listBox.hidden = shown.length === 0;
    nothing.hidden = records.length > 0 || mode === "new";
  }

  // ----- The detail.

  /** The password field currently showing clear text, if any. */
  let clearView = null;
  function hide() {
    clearTimeout(revealTimer);
    if (clearView) {
      clearView.textContent = MASK;
      clearView = null;
    }
  }

  function field(label, value, buttons, mono = false) {
    const kv = el("div", "kv");
    kv.append(el("label", "", t(label)));
    const f = el("div", "field");
    const v = el("span", mono ? "mono" : "v", value);
    f.append(v, ...buttons);
    kv.append(f);
    return { kv, v };
  }

  async function copy(text, secret = false) {
    try {
      Cc["@mozilla.org/widget/clipboardhelper;1"]
        .getService(Ci.nsIClipboardHelper)
        .copyString(text, null, Ci.nsIClipboardHelper.Sensitive);
      if (secret) {
        pendingClear?.flush();
        pendingClear = core.scheduleClipboardClear(text, {
          read: readClipboard,
          clear: () => Services.clipboard.emptyClipboard(Ci.nsIClipboard.kGlobalClipboard),
        });
      }
      toast(t("Copied"));
    } catch (_) {
      toast(t("Nothing was copied"));
    }
  }

  /** The password field of the open edit form, emptied whenever the form goes. */
  let editPass = null;
  function dropEditPass() {
    if (editPass) editPass.value = "";
    editPass = null;
  }

  function drawDetail() {
    hide();
    dropEditPass();
    detail.textContent = "";
    if (mode !== "view") return drawForm();
    const r = records.find((x) => x.guid === selected);
    if (!r) {
      detail.hidden = records.length === 0;
      detail.append(el("p", "hint", t("Choose a login to see it.")));
      return;
    }
    detail.hidden = false;
    const site = core.siteOf(r.origin);
    const top = el("div", "head");
    const fav = favicon(r.origin);
    fav.classList.add("big");
    const names = el("div");
    names.append(
      el("b", "", site),
      el(
        "span",
        "",
        t("Saved on {date}").replace("{date}", day(r.created)) + " · " +
          t("used {date}").replace("{date}", day(r.used)),
      ),
    );
    top.append(
      fav,
      names,
      ibtn("pencil", "Edit", async () => {
        if (!(await allowed())) return;
        mode = "edit";
        drawList();
        drawDetail();
      }),
      ibtn("trash", "Delete", async () => {
        if (!confirm(t("Delete this saved password?"))) return;
        const l = await login(r.guid);
        if (l) Services.logins.removeLogin(l);
        selected = "";
        await refresh();
      }, "danger"),
    );
    detail.append(top);

    const user = field("Username", r.username || "", [
      ibtn("copy", "Copy the username", () => copy(r.username), "xs"),
    ]);
    detail.append(user.kv);

    const pw = field("Password", MASK, [], true);
    const eye = ibtn("eye", "Show", async () => {
      if (clearView) {
        hide();
        return;
      }
      if (!(await allowed())) return;
      const l = await login(r.guid);
      if (!l) return;
      pw.v.textContent = l.password;
      clearView = pw.v;
      revealTimer = setTimeout(hide, 30000);
    }, "xs");
    const cp = ibtn("copy", "Copy the password", async () => {
      if (!(await allowed())) return;
      const l = await login(r.guid);
      if (l) await copy(l.password, true);
    }, "xs");
    pw.kv.querySelector(".field").append(eye, cp);
    detail.append(pw.kv);

    const url = field("Site", r.origin, [
      ibtn("external", "Open the site", () => open(r.origin, { ctrlKey: true }), "xs"),
    ]);
    detail.append(url.kv);
  }

  function drawForm() {
    detail.hidden = false;
    const isNew = mode === "new";
    const r = isNew ? null : records.find((x) => x.guid === selected);
    const form = el("form", "form");
    const input = (label, value, type = "text", disabled = false) => {
      const kv = el("div", "kv");
      kv.append(el("label", "", t(label)));
      const f = el("div", "field");
      const i = document.createElement("input");
      i.type = type;
      i.value = value;
      i.disabled = disabled;
      i.autocomplete = "off";
      i.spellcheck = false;
      f.append(i);
      kv.append(f);
      form.append(kv);
      return i;
    };
    const site = input("Site", r?.origin ?? "https://", "text", !isNew);
    const user = input("Username", r?.username ?? "");
    const pass = input("Password", "", "password");
    editPass = pass;
    if (r) {
      pass.placeholder = t("Leave empty to keep the password");
      login(r.guid).then((l) => {
        if (l && mode === "edit") pass.value = l.password;
      });
    }
    const foot = el("div", "foot");
    const save = el("button", "btn primary", t("Save"));
    save.type = "submit";
    const cancel = el("button", "btn quiet", t("Cancel"));
    cancel.type = "button";
    cancel.addEventListener("click", () => {
      pass.value = "";
      mode = "view";
      drawList();
      drawDetail();
    });
    foot.append(save, cancel);
    form.append(foot);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        if (isNew) {
          const origin = new URL(site.value.trim()).origin;
          const info = Cc["@mozilla.org/login-manager/loginInfo;1"]
            .createInstance(Ci.nsILoginInfo);
          info.init(origin, origin, null, user.value, pass.value, "", "");
          const added = await Services.logins.addLoginAsync(info);
          selected = added.guid;
        } else {
          const old = await login(r.guid);
          const next = old.clone();
          next.username = user.value;
          if (pass.value) next.password = pass.value;
          Services.logins.modifyLogin(old, next);
        }
        pass.value = "";
        mode = "view";
        await refresh();
      } catch (err) {
        console.error("[HunePasswords] save failed", err?.name);
        toast(t("This login could not be saved: check the site address"));
      }
    });
    detail.append(form);
    (isNew ? site : user).focus();
  }

  async function refresh() {
    await readAll();
    if (selected && !records.some((r) => r.guid === selected)) selected = "";
    if (!selected && records.length && mode === "view") selected = records[0].guid;
    drawHead();
    drawList();
    drawDetail();
  }

  // A change from elsewhere waits while a login is being edited here.
  const observer = {
    observe: () => {
      if (mode === "view") refresh().catch(() => {});
    },
  };
  Services.obs.addObserver(observer, "passwordmgr-storage-changed");
  // Closing or putting the tab to sleep: the copied password leaves the
  // clipboard now (if it is still there) and nothing stays in the page.
  addEventListener("pagehide", () => {
    pendingClear?.flush();
    pendingClear = null;
  });
  addEventListener("unload", () => {
    pendingClear?.flush();
    pendingClear = null;
    dropEditPass();
    hide();
    reauth.forget();
    Services.obs.removeObserver(observer, "passwordmgr-storage-changed");
  });

  try {
    await refresh();
  } catch (e) {
    console.error("[HunePasswords] read failed", e?.name);
    toast(t("The passwords could not be read"));
  }
})();
