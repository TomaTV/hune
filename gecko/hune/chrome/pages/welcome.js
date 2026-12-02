// SPDX-License-Identifier: MPL-2.0
//
// Hune onboarding (G8). Registered as about:welcome by NoranekoStartup.sys.mts
// and opened once on first run by the hune-theme feature. Runs with the
// system principal: it reads and writes prefs, lists the browsers Firefox's
// migrators can read, and opens Firefox's own import wizard. Every step can
// be skipped; "Skip" ends the flow and marks it done.

"use strict";

(() => {
  const DONE_PREF = "hune.onboarding.done";
  const DEFAULT_ASKED_PREF = "hune.onboarding.defaultAsked";
  const SPACES_EVENT = "hune-spaces-setup";

  const root = document.documentElement;
  const t = globalThis.HuneI18n?.t ?? ((s) => s);
  const steps = [...document.querySelectorAll(".step")];
  const progress = document.querySelector(".progress");
  const next = document.getElementById("next");
  const back = document.getElementById("back");
  const skip = document.getElementById("skip");
  let index = 0;

  const chromeWindow = () => {
    try {
      return globalThis.browsingContext.topChromeWindow;
    } catch (_) {
      return null;
    }
  };

  // --- theme (same rule as the new tab page) ---------------------------
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const mode = () => Services.prefs.getStringPref("hune.theme.mode", "system");
  function applyTheme() {
    const m = mode();
    root.setAttribute(
      "hune-theme",
      m === "day" || m === "night" ? m : (dark.matches ? "night" : "day"),
    );
    for (const b of document.querySelectorAll("[data-theme-choice]")) {
      b.setAttribute("aria-checked", String(b.dataset.themeChoice === m));
    }
  }
  applyTheme();
  dark.addEventListener("change", applyTheme);
  const themeObserver = { observe: applyTheme };
  Services.prefs.addObserver("hune.theme.mode", themeObserver);
  addEventListener("unload", () =>
    Services.prefs.removeObserver("hune.theme.mode", themeObserver));
  for (const b of document.querySelectorAll("[data-theme-choice]")) {
    b.addEventListener("click", () =>
      Services.prefs.setStringPref("hune.theme.mode", b.dataset.themeChoice));
  }

  // --- import -----------------------------------------------------------
  const BROWSER_NAMES = {
    firefox: "Firefox",
    chrome: "Google Chrome",
    "chrome-beta": "Chrome Beta",
    "chrome-dev": "Chrome Dev",
    canary: "Chrome Canary",
    chromium: "Chromium",
    "chromium-edge": "Microsoft Edge",
    "chromium-edge-beta": "Microsoft Edge Beta",
    "chromium-360se": "360 Secure Browser",
    brave: "Brave",
    vivaldi: "Vivaldi",
    opera: "Opera",
    "opera-gx": "Opera GX",
    safari: "Safari",
    ie: "Internet Explorer",
  };
  let importListed = false;
  async function listBrowsers() {
    if (importListed) return;
    importListed = true;
    const list = document.getElementById("browsers");
    let found = [];
    try {
      const { MigrationUtils } = ChromeUtils.importESModule(
        "moz-src:///browser/components/migration/MigrationUtils.sys.mjs",
      );
      for (const key of MigrationUtils.availableMigratorKeys) {
        const migrator = await MigrationUtils.getMigrator(key);
        if (migrator) found.push(key);
      }
      found = found.filter((k) => k in BROWSER_NAMES || k === "firefox");
      list.replaceChildren();
      if (!found.length) {
        const li = document.createElement("li");
        li.className = "muted";
        li.textContent = t("No other browser found on this computer.");
        list.append(li);
        return;
      }
      for (const key of found) {
        const li = document.createElement("li");
        li.className = "card";
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = BROWSER_NAMES[key] ?? key;
        const state = document.createElement("span");
        state.className = "state";
        state.textContent = t("Found on this computer");
        const button = document.createElement("button");
        button.className = "primary";
        button.textContent = t("Import…");
        button.addEventListener("click", () => {
          // Firefox's own wizard: choose the profile and what to import,
          // with progress. Opens in a settings tab.
          MigrationUtils.showMigrationWizard(chromeWindow(), {
            entrypoint: MigrationUtils.MIGRATION_ENTRYPOINTS.NEWTAB,
            migratorKey: key,
          });
          state.textContent = t("Import opened in a new tab");
        });
        li.append(name, state, button);
        list.append(li);
      }
    } catch (e) {
      console.error("[HuneWelcome] import", e);
      list.replaceChildren();
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = t("Import is not available here.");
      list.append(li);
    }
  }

  // --- search engine ----------------------------------------------------
  let enginesListed = false;
  async function listEngines() {
    if (enginesListed) return;
    enginesListed = true;
    const box = document.getElementById("engines");
    try {
      // Firefox 161 dropped Services.search; the service is a module export.
      const search = Services.search ?? ChromeUtils.importESModule(
        "moz-src:///toolkit/components/search/SearchService.sys.mjs",
      ).SearchService;
      await search.init?.();
      const engines = await search.getVisibleEngines();
      const current = await search.getDefault();
      for (const engine of engines) {
        const b = document.createElement("button");
        b.className = "chip";
        b.setAttribute("role", "radio");
        b.textContent = engine.name;
        b.setAttribute("aria-checked", String(engine.name === current.name));
        b.addEventListener("click", async () => {
          await search.setDefault(
            engine,
            search.CHANGE_REASON?.USER ?? Ci.nsISearchService?.CHANGE_REASON_USER ?? 1,
          );
          for (const o of box.children) {
            o.setAttribute("aria-checked", String(o === b));
          }
        });
        box.append(b);
      }
    } catch (e) {
      console.error("[HuneWelcome] engines", e);
    }
  }

  // --- layout -----------------------------------------------------------
  function showLayout() {
    const compact = Services.prefs.getBoolPref("hune.compact.enabled", false);
    for (const b of document.querySelectorAll("[data-layout]")) {
      b.setAttribute(
        "aria-checked",
        String((b.dataset.layout === "compact") === compact),
      );
    }
  }
  for (const b of document.querySelectorAll("[data-layout]")) {
    b.addEventListener("click", () => {
      Services.prefs.setBoolPref(
        "hune.compact.enabled",
        b.dataset.layout === "compact",
      );
      showLayout();
    });
  }

  // --- spaces -----------------------------------------------------------
  function applySpaces() {
    const names = ["space-1", "space-2"]
      .map((id) => document.getElementById(id).value.trim())
      .filter(Boolean);
    if (!names.length) return;
    // Handled by the hune-spaces feature in the browser window.
    chromeWindow()?.dispatchEvent(
      new CustomEvent(SPACES_EVENT, { detail: JSON.stringify(names) }),
    );
  }

  // --- default browser --------------------------------------------------
  function showDefault() {
    const state = document.getElementById("default-state");
    try {
      const shell = chromeWindow()?.getShellService?.();
      if (shell?.isDefaultBrowser(false, false)) {
        state.textContent = t("Hune is already your default browser.");
        document.getElementById("make-default").hidden = true;
      }
    } catch (_) { /* no shell service (portable build): keep the button */ }
  }
  document.getElementById("make-default").addEventListener("click", () => {
    const state = document.getElementById("default-state");
    Services.prefs.setBoolPref(DEFAULT_ASKED_PREF, true);
    try {
      chromeWindow().getShellService().setDefaultBrowser(false);
      state.textContent = t("Windows' default apps page is open: pick Hune there.");
    } catch (e) {
      console.error("[HuneWelcome] default browser", e);
      state.textContent = t(
        "This build cannot register itself; use the installed version.",
      );
    }
  });

  // --- navigation -------------------------------------------------------
  for (let i = 0; i < steps.length; i++) {
    progress.append(document.createElement("li"));
  }

  function enter(step) {
    switch (step.dataset.step) {
      case "import":
        listBrowsers();
        break;
      case "privacy":
        listEngines();
        break;
      case "layout":
        showLayout();
        break;
      case "default":
        Services.prefs.setBoolPref(DEFAULT_ASKED_PREF, true);
        showDefault();
        break;
    }
  }

  function leave(step) {
    if (step.dataset.step === "spaces") applySpaces();
  }

  function show(i) {
    const prev = steps[index];
    if (i !== index) leave(prev);
    index = Math.max(0, Math.min(steps.length - 1, i));
    steps.forEach((s, n) => {
      s.hidden = n !== index;
    });
    [...progress.children].forEach((li, n) => {
      li.classList.toggle("done", n < index);
      if (n === index) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
    const last = index === steps.length - 1;
    back.hidden = index === 0;
    skip.hidden = last;
    next.textContent = t(
      last ? "Start browsing" : index === 0 ? "Get started" : "Continue",
    );
    enter(steps[index]);
    steps[index].querySelector("h1")?.focus?.();
  }

  function finish() {
    leave(steps[index]);
    Services.prefs.setBoolPref(DONE_PREF, true);
    location.href = "about:newtab";
  }

  next.addEventListener("click", () => {
    if (index === steps.length - 1) finish();
    else show(index + 1);
  });
  back.addEventListener("click", () => show(index - 1));
  skip.addEventListener("click", finish);
  addEventListener("keydown", (e) => {
    if (e.target.closest?.("input")) return;
    if (e.key === "ArrowRight") next.click();
    if (e.key === "ArrowLeft" && index > 0) back.click();
  });

  // ?step=<name> opens a given step (tests and "run again" links).
  const wanted = new URLSearchParams(location.search).get("step");
  const start = steps.findIndex((s) => s.dataset.step === wanted);
  show(start >= 0 ? start : 0);
})();
