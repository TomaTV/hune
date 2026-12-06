// SPDX-License-Identifier: MPL-2.0
//
// Hune's first launch (design/refonte/PLAN.md, T8): theme, language,
// import, search engine, ad blocking, first spaces. Opened in a window of
// its own before the first browser window (HuneFirstRun.sys.mjs), or as a
// page (about:welcome, "run it again"). Runs with the system principal: it
// reads and writes prefs and runs Hune's importer (import.js). Every step
// can be skipped; the last one opens Hune.

"use strict";

(() => {
  const DONE_PREF = "hune.onboarding.done";
  const STEP_ORDER = ["theme", "language", "import", "search", "adblock", "spaces"];

  const root = document.documentElement;
  const t = globalThis.HuneI18n?.t ?? ((s) => s);
  const load = (uri) => ChromeUtils.importESModule(uri);
  const firstRun = load("resource://hune-modules/HuneFirstRun.sys.mjs");
  const languages = load("resource://hune-modules/HuneLanguages.sys.mjs");
  const { HuneAdblock, CHOICE_PREF } = load("resource://hune-modules/HuneAdblock.sys.mjs");

  // Its own window (no tab around it) or a page in a tab.
  const inWindow = !window.browsingContext?.isContent;
  root.classList.toggle("in-window", inWindow);

  const steps = [...document.querySelectorAll(".step")];
  const markers = [...document.querySelectorAll(".steps li")];
  const next = document.getElementById("next");
  const back = document.getElementById("back");
  const skip = document.getElementById("skip");
  let index = 0;

  // --- theme ------------------------------------------------------------
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const mode = () => Services.prefs.getStringPref("hune.theme.mode", "system");
  function applyTheme() {
    const m = mode();
    const night = m === "night" || (m !== "day" && dark.matches);
    root.setAttribute("hune-theme", night ? "night" : "day");
    // The window's own title bar follows (Windows draws it dark or light).
    root.style.colorScheme = night ? "dark" : "light";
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
  // The menus' language and Hune's pages' (HuneLanguages.sys.mjs), applied
  // at once. From the first launch window nothing of the browser is built
  // yet: it opens in that language. As a page, what is not Fluent switches
  // at a restart, offered by the last button.
  const languageBox = document.getElementById("language");
  const systemBase = String(Services.locale.systemLocales?.[0] ?? "")
    .toLowerCase().split("-")[0];
  for (const [code, name] of globalThis.HuneI18n?.LANGS ?? []) {
    if (!languages.localeOf(code)) continue;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "lang";
    b.setAttribute("role", "radio");
    b.dataset.lang = code;
    b.setAttribute("aria-checked", String(code === globalThis.HuneI18n?.lang));
    b.append(name);
    if (code === systemBase) {
      const s = document.createElement("span");
      s.className = "s";
      s.textContent = t("Detected");
      b.append(s);
    }
    const radio = document.createElement("span");
    radio.className = "radio";
    b.append(radio);
    b.addEventListener("click", () => {
      if (b.getAttribute("aria-checked") === "true") return;
      languages.requestLanguage(code);
      location.search = "?step=language";
    });
    languageBox.append(b);
  }

  // --- import -----------------------------------------------------------
  let importer = null;
  function listBrowsers() {
    importer ??= globalThis.HuneImport?.mountWelcome(
      document.getElementById("browsers"),
    ) ?? Promise.resolve(null);
    importer.then(updateButtons);
  }

  // --- search engine ----------------------------------------------------
  // Hune's default (policies.json), the one shown as recommended. Each
  // engine's own icon, from the search service (nothing in the package).
  const RECOMMENDED_ENGINE = "DuckDuckGo";
  const ENGINE_NOTES = {
    "DuckDuckGo": "Does not follow you",
    "Qwant": "Hosted in Europe",
    "Ecosia": "Plants trees",
    "Brave": "Independent index",
    "Brave Search": "Independent index",
    "Startpage": "Google results, privately",
    "Wikipedia (en)": "To search the encyclopedia",
  };
  let enginesListed = false;
  async function listEngines() {
    if (enginesListed) return;
    enginesListed = true;
    const box = document.getElementById("engines");
    try {
      // Firefox 161 dropped Services.search; the service is a module export.
      const search = Services.search ?? load(
        "moz-src:///toolkit/components/search/SearchService.sys.mjs",
      ).SearchService;
      await search.init?.();
      const engines = await search.getVisibleEngines();
      const current = await search.getDefault();
      for (const engine of engines) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "engine";
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", String(engine.name === current.name));
        // The engine's name is the first text of its tile (the QA run reads it).
        const name = document.createElement("span");
        name.className = "name";
        name.append(engine.name);
        if (engine.name === RECOMMENDED_ENGINE) {
          const badge = document.createElement("span");
          badge.className = "tag ok recommended";
          badge.textContent = t("Recommended");
          name.append(badge);
        }
        const note = ENGINE_NOTES[engine.name] ??
          (/^Wikip/.test(engine.name) ? "To search the encyclopedia" : "");
        if (note) {
          const small = document.createElement("small");
          small.textContent = t(note);
          name.append(small);
        }
        const logo = document.createElement("span");
        logo.className = "logo blank";
        logo.textContent = engine.name.slice(0, 1);
        b.append(name, logo);
        Promise.resolve(engine.getIconURL?.(32)).then((url) => {
          if (!url) return;
          const img = document.createElement("img");
          img.alt = "";
          img.src = url;
          logo.className = "logo";
          logo.replaceChildren(img);
        }).catch(() => { /* the letter stays */ });
        const radio = document.createElement("span");
        radio.className = "radio";
        b.append(radio);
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

  // --- ad blocking and tracking -----------------------------------------
  // uBlock Origin: ticked by default on a new profile; when run again the
  // box shows what is installed. Applied when Hune opens (the last button),
  // by HuneAdblock.sys.mjs, so the download goes on after this window.
  // Strict tracking protection and cookie banners apply at once.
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

  // The category as Firefox's settings switch it (the same calls as
  // hune-privacy's first strict choice, which then stays out of the way).
  const CATEGORY_PREF = "browser.contentblocking.category";
  const strictBox = document.getElementById("strict");
  // On a new profile Firefox may still read "standard" until hune-privacy
  // has chosen strict, in the first browser window.
  strictBox.checked = Services.prefs.getStringPref(CATEGORY_PREF, "") === "strict" ||
    !Services.prefs.getBoolPref("hune.privacy.strictApplied", false);
  strictBox.addEventListener("change", () => {
    const category = strictBox.checked ? "strict" : "standard";
    try {
      const { ContentBlockingPrefs } = load(
        "moz-src:///browser/components/protections/ContentBlockingPrefs.sys.mjs",
      );
      ContentBlockingPrefs.setPrefExpectations();
      ContentBlockingPrefs.switchingCategory = true;
      try {
        ContentBlockingPrefs.setPrefsToCategory(category, false, true);
      } finally {
        ContentBlockingPrefs.switchingCategory = false;
      }
    } catch (e) {
      console.error("[HuneWelcome] tracking protection", e);
    }
    Services.prefs.setStringPref(CATEGORY_PREF, category);
    Services.prefs.setBoolPref("hune.privacy.strictApplied", true);
  });

  // Hune's own banner hiding (hune-privacy, the same switch as Settings).
  const BANNERS_PREF = "hune.cookies.hideBanners";
  const bannerBox = document.getElementById("cookie-banners");
  bannerBox.checked = Services.prefs.getBoolPref(BANNERS_PREF, true);
  bannerBox.addEventListener("change", () =>
    Services.prefs.setBoolPref(BANNERS_PREF, bannerBox.checked));

  // --- spaces -----------------------------------------------------------
  // Names that match a purpose get its look in the browser (hune-spaces,
  // looks.ts): Personal dusk, Work sky, Studies violet.
  const SPACE_IDEAS = [
    ["Personal", "#E0763A", "Dusk colour", true],
    ["Work", "#4C8CC4", "Sky colour", true],
    ["Studies", "#8C7BD6", "Violet colour", false],
  ];
  const spacesBox = document.getElementById("spaces");
  function spaceCard(name, colour, note, on) {
    const card = document.createElement("label");
    card.className = "space";
    card.style.setProperty("--sp", colour);
    const top = document.createElement("span");
    top.className = "top";
    const input = document.createElement("input");
    input.className = "name";
    input.maxLength = 40;
    input.value = name;
    input.placeholder = t("Name");
    input.setAttribute("aria-label", t("Space name"));
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "check";
    box.checked = on;
    box.setAttribute("aria-label", t("Create this space"));
    top.append(input, box);
    const small = document.createElement("small");
    small.textContent = t(note);
    card.append(top, small);
    // Typing a name means wanting the space.
    input.addEventListener("input", () => {
      if (input.value.trim()) box.checked = true;
    });
    return card;
  }
  for (const [name, colour, note, on] of SPACE_IDEAS) {
    spacesBox.append(spaceCard(t(name), colour, note, on));
  }
  const add = document.createElement("button");
  add.type = "button";
  add.className = "space add";
  add.innerHTML =
    '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>';
  add.append(t("Other"));
  add.addEventListener("click", () => {
    const card = spaceCard("", "#7A6A58", "Your colour later, in Settings", false);
    spacesBox.insertBefore(card, add);
    card.querySelector(".name").focus();
    if (spacesBox.querySelectorAll(".space:not(.add)").length >= 5) add.remove();
  });
  spacesBox.append(add);

  function applySpaces() {
    const names = firstRun.spaceNames(
      [...spacesBox.querySelectorAll(".space:not(.add)")].map((card) => ({
        name: card.querySelector(".name").value,
        on: card.querySelector(".check").checked,
      })),
    );
    // In the browser window now, or once it has opened.
    firstRun.setupSpaces(names);
  }

  // --- navigation -------------------------------------------------------
  const CHECK =
    '<svg class="i s14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
  let waitingPasswords = false;

  function enter(step) {
    if (step.dataset.step === "import") listBrowsers();
    if (step.dataset.step === "search") listEngines();
  }

  function updateButtons() {
    const name = steps[index].dataset.step;
    const last = index === steps.length - 1;
    back.hidden = index === 0;
    skip.hidden = last;
    next.textContent = t(
      last
        ? (!inWindow && languages.restartNeeded() ? "Restart Hune" : "Open Hune")
        : "Continue",
    );
    if (name === "import" && !waitingPasswords) {
      importer?.then((c) => {
        if (steps[index].dataset.step !== "import" || waitingPasswords) return;
        next.textContent = t(c?.sources ? "Import and continue" : "Continue");
      });
    }
  }

  function show(i) {
    index = Math.max(0, Math.min(steps.length - 1, i));
    steps.forEach((s, n) => {
      s.hidden = n !== index;
    });
    markers.forEach((li, n) => {
      li.classList.toggle("done", n < index);
      const mark = li.querySelector(".n");
      if (n < index) mark.innerHTML = CHECK;
      else mark.textContent = String(n + 1);
      if (n === index) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
    waitingPasswords = false;
    enter(steps[index]);
    updateButtons();
    steps[index].querySelector("h1")?.focus?.();
  }

  // The window's own close button (HuneFirstRun.closePlan): the choices made
  // stay, uBlock Origin follows its box, the spaces wait for their step;
  // during an import it closes once the import is done, or stops it.
  let importing = false;
  let closing = false;
  let closeAfterImport = false;
  function planClose(stillImporting) {
    return firstRun.closePlan({
      importing: stillImporting,
      adblockTicked: adblockBox.checked,
      spacesConfirmed: false,
    });
  }
  async function closeWith(plan) {
    closing = true;
    if (plan.spaces) applySpaces();
    Services.prefs.setBoolPref(DONE_PREF, true);
    await adblockReady;
    HuneAdblock.set(plan.adblock).catch(() => {
      /* logged by the module; settings show the switch off */
    });
    window.close();
  }
  if (inWindow) {
    addEventListener("close", (e) => {
      if (closing) return;
      e.preventDefault();
      if (closeAfterImport) return;
      if (!planClose(importing).ask) {
        closeWith(planClose(false));
        return;
      }
      const p = Services.prompt;
      const flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING +
        p.BUTTON_POS_1 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1_DEFAULT;
      // Escape answers the second button: wait, the safe one.
      const stop = p.confirmEx(
        window,
        t("Import in progress"),
        t("Hune is still importing. What came in so far stays."),
        flags,
        t("Stop and close"),
        t("Close when it is done"),
        null,
        null,
        {},
      ) === 0;
      if (stop) closeWith(planClose(false));
      else closeAfterImport = true;
    });
  }

  async function finish() {
    next.disabled = true;
    closing = true;
    applySpaces();
    Services.prefs.setBoolPref(DONE_PREF, true);
    await applyAdblock();
    if (inWindow) {
      window.close();
    } else if (languages.restartNeeded()) {
      languages.restart();
    } else {
      location.href = "about:newtab";
    }
  }

  async function forward() {
    const name = steps[index].dataset.step;
    if (name === "import" && importer && !waitingPasswords) {
      const c = await importer;
      if (c?.sources && c.selected().length) {
        next.disabled = true;
        importing = true;
        try {
          const r = await c.run();
          importing = false;
          if (closeAfterImport) {
            closeWith(planClose(false));
            return;
          }
          if (r.passwords) {
            // The file is chosen with the button the importer drew.
            waitingPasswords = true;
            next.textContent = t("Continue");
            return;
          }
          // A moment to see what came in.
          await new Promise((r) => setTimeout(r, 700));
        } finally {
          importing = false;
          next.disabled = false;
        }
      }
    }
    if (index === steps.length - 1) finish();
    else show(index + 1);
  }

  next.addEventListener("click", forward);
  back.addEventListener("click", () => show(index - 1));
  skip.addEventListener("click", () => show(index + 1));
  // Arrows move between steps, outside fields and lists, without
  // modifiers (Alt+Left is Back), in the reading direction (Arabic: right
  // to left), and never past the last step (its button opens Hune).
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      return;
    }
    if (e.target.closest?.("input, select, textarea, [contenteditable], [role=radiogroup], [role=listbox]")) {
      return;
    }
    const rtl = root.dir === "rtl";
    const forwardKey = rtl ? "ArrowLeft" : "ArrowRight";
    const backwardKey = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === forwardKey && index < steps.length - 1) skip.click();
    if (e.key === backwardKey && index > 0) back.click();
  });

  // ?step=<name> opens a given step (tests, the language reload, links).
  const wanted = new URLSearchParams(location.search).get("step");
  show(Math.max(0, STEP_ORDER.indexOf(wanted ?? "")));
})();
