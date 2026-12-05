// SPDX-License-Identifier: MPL-2.0
//
// Hune onboarding (G8). Registered as about:welcome by NoranekoStartup.sys.mts
// and opened once on first run by the hune-theme feature. Runs with the
// system principal: it reads and writes prefs and runs Hune's importer
// (import.js) for the browsers on this computer. Every step can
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

  // --- language ---------------------------------------------------------
  // The menus' language and Hune's pages' (HuneLanguages.sys.mjs). Before
  // any choice it is the system's when Hune has it, English otherwise.
  // Switched at once, as Firefox's own onboarding does; the last step
  // offers a restart for what is not Fluent.
  const languages = ChromeUtils.importESModule(
    "resource://hune-modules/HuneLanguages.sys.mjs",
  );
  const languageSelect = document.getElementById("language");
  for (const [code, name] of globalThis.HuneI18n?.LANGS ?? []) {
    if (!languages.localeOf(code)) continue;
    const option = document.createElement("option");
    option.value = code;
    option.textContent = name;
    languageSelect.append(option);
  }
  languageSelect.value = globalThis.HuneI18n?.lang ?? "en";
  languageSelect.addEventListener("change", () => {
    languages.requestLanguage(languageSelect.value);
    location.reload();
  });
  document.getElementById("restart").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    Services.prefs.setBoolPref(DONE_PREF, true);
    // The ad blocker's download would stop with the restart: wait for it.
    await adblockReady;
    await HuneAdblock.set(adblockBox.checked).catch(() => {});
    languages.restart();
  });

  // --- import -----------------------------------------------------------
  // Hune's importer (import.js): the browsers on this computer, a profile,
  // what to bring, progress.
  let importListed = false;
  function listBrowsers() {
    if (importListed) return;
    importListed = true;
    globalThis.HuneImport?.mount(document.getElementById("browsers"));
  }


  // --- ad blocker -------------------------------------------------------
  // uBlock Origin, ticked by default on a new profile; when the tour is run
  // again the box shows what is installed. The choice is applied when the
  // tour ends (Start browsing or Skip), by HuneAdblock.sys.mjs, so the
  // download goes on after this page is gone.
  const { HuneAdblock, CHOICE_PREF } = ChromeUtils.importESModule(
    "resource://hune-modules/HuneAdblock.sys.mjs",
  );
  const adblockBox = document.getElementById("adblock");
  const adblockReady = HuneAdblock.state().then((state) => {
    adblockBox.checked = state === "on" || state === "installing" ||
      (state === "missing" &&
        Services.prefs.getStringPref(CHOICE_PREF, "") !== "off");
  }).catch((e) => console.error("[HuneWelcome] ad blocker", e));
  async function applyAdblock() {
    await adblockReady;
    HuneAdblock.set(adblockBox.checked).catch(() => {
      /* logged by the module; settings show the switch off */
    });
  }

  // --- search engine ----------------------------------------------------
  // Hune's default (policies.json), the one shown as recommended.
  const RECOMMENDED_ENGINE = "DuckDuckGo";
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
        // The engine's own icon, from its definition (the runtime's search config).
        try {
          const url = await engine.getIconURL?.(32);
          if (url) {
            const img = document.createElement("img");
            img.className = "engine-icon";
            img.alt = "";
            img.width = img.height = 18;
            img.src = url;
            b.append(img); // shown first through CSS order; the name stays the first child (qa.ts reads it)
          }
        } catch (_) { /* no icon: the name alone */ }
        if (engine.name === RECOMMENDED_ENGINE) {
          const badge = document.createElement("span");
          badge.className = "recommended";
          badge.textContent = t("Recommended");
          b.append(" ", badge);
        }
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
      ChromeUtils.importESModule(
        "resource://hune-modules/HuneDefaultBrowser.sys.mjs",
      ).HuneDefaultBrowser.openSettings();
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
      case "done":
        document.getElementById("restart-box").hidden = !languages
          .restartNeeded();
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

  async function finish() {
    leave(steps[index]);
    Services.prefs.setBoolPref(DONE_PREF, true);
    await applyAdblock();
    location.href = "about:newtab";
  }

  next.addEventListener("click", () => {
    if (index === steps.length - 1) finish();
    else show(index + 1);
  });
  back.addEventListener("click", () => show(index - 1));
  skip.addEventListener("click", finish);
  // Arrows move between steps, outside fields and lists, without
  // modifiers (Alt+Left is Back), in the reading direction (Arabic: right
  // to left), and never past the last step (Next there finishes).
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      return;
    }
    if (e.target.closest?.("input, select, textarea, [contenteditable], [role=radiogroup], [role=listbox]")) {
      return;
    }
    const rtl = document.documentElement.dir === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const backward = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === forward && index < steps.length - 1) next.click();
    if (e.key === backward && index > 0) back.click();
  });

  // ?step=<name> opens a given step (tests and "run again" links).
  const wanted = new URLSearchParams(location.search).get("step");
  const start = steps.findIndex((s) => s.dataset.step === wanted);
  show(start >= 0 ? start : 0);
})();
