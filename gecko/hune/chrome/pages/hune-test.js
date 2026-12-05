// SPDX-License-Identifier: MPL-2.0
//
// Theme of the component sheet (same rule as the new tab page). Test
// builds only: the page is packaged with `package.ts --test-page`.

"use strict";

(() => {
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    const m = Services.prefs.getStringPref("hune.theme.mode", "system");
    document.documentElement.setAttribute(
      "hune-theme",
      m === "day" || m === "night" ? m : (dark.matches ? "night" : "day"),
    );
  };
  apply();
  dark.addEventListener("change", apply);
  const observer = { observe: apply };
  Services.prefs.addObserver("hune.theme.mode", observer);
  addEventListener("unload", () =>
    Services.prefs.removeObserver("hune.theme.mode", observer));
})();
