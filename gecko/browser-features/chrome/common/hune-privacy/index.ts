/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Privacy tools in the browser window:
// - Cookie banners hidden on web pages (hune/chrome/theme/cookies.css), on
//   by default, switched in Settings > Privacy & security
//   (hune.cookies.hideBanners). Firefox 161 no longer has its own cookie
//   banner service, so Hune does it with a style sheet: nothing is clicked,
//   nothing accepted.
// - Strict tracking protection on a new profile. A default value is not
//   enough: at startup Firefox works the category out again from the
//   separate tracking prefs and writes "standard". Choosing the category
//   once makes Firefox set those prefs itself; after that the user's choice
//   in Settings stands.
// - "Forget this site" at the bottom of the site panel (the shield): history,
//   cookies, storage, cache and permissions of the whole site removed, as
//   Firefox's history menu does, after a confirmation.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { siteToForget } from "./site.ts";
import {
  CATEGORY_PREF,
  COOKIE_BANNERS_PREF,
  COOKIE_SHEET,
  FORGET_BUTTON_ID,
  STRICT_DONE_PREF,
} from "./types.ts";
import { tr } from "../hune-theme/locale.ts";

const SHEET_SERVICE = "@mozilla.org/content/style-sheet-service;1";

/** Registers or removes the cookie banner sheet for every page. */
function applyCookieSheet(): void {
  const sss = Cc[SHEET_SERVICE].getService(Ci.nsIStyleSheetService);
  const uri = Services.io.newURI(COOKIE_SHEET);
  const on = Services.prefs.getBoolPref(COOKIE_BANNERS_PREF, true);
  const has = sss.sheetRegistered(uri, sss.USER_SHEET);
  if (on && !has) sss.loadAndRegisterSheet(uri, sss.USER_SHEET);
  if (!on && has) sss.unregisterSheet(uri, sss.USER_SHEET);
}

interface CategoryPrefs {
  switchingCategory: boolean;
  setPrefExpectations(): void;
  setPrefsToCategory(category: string, lock: boolean, keep: boolean): void;
}

/**
 * Puts a new profile in strict tracking protection, once. Firefox's own
 * code sets each tracking pref for the category, then the category itself,
 * so Firefox recognises it at the next start.
 */
function applyStrictOnce(): void {
  if (Services.prefs.getBoolPref(STRICT_DONE_PREF, false)) return;
  if (Services.prefs.getStringPref(CATEGORY_PREF, "") === "custom") {
    Services.prefs.setBoolPref(STRICT_DONE_PREF, true);
    return;
  }
  try {
    const { ContentBlockingPrefs } = ChromeUtils.importESModule(
      "moz-src:///browser/components/protections/ContentBlockingPrefs.sys.mjs",
    ) as { ContentBlockingPrefs: CategoryPrefs };
    ContentBlockingPrefs.setPrefExpectations();
    ContentBlockingPrefs.switchingCategory = true;
    try {
      ContentBlockingPrefs.setPrefsToCategory("strict", false, true);
      Services.prefs.setStringPref(CATEGORY_PREF, "strict");
      // Only once it worked: a failure is tried again at the next start.
      Services.prefs.setBoolPref(STRICT_DONE_PREF, true);
    } finally {
      ContentBlockingPrefs.switchingCategory = false;
    }
  } catch (e) {
    console.error("[HunePrivacy] strict tracking protection", e);
  }
}

interface BrowserWindow {
  gBrowser?: { currentURI?: { spec: string } };
  gIdentityHandler?: { _identityPopup?: { hidePopup(): void } };
  PanelMultiView?: { hidePopup(panel: Element): void };
  BrowserCommands?: { reload(): void };
}

@noraComponent(import.meta.hot)
export default class HunePrivacy extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow & Window;

    if (!Services.prefs.getBoolPref(STRICT_DONE_PREF, false)) {
      // Once Firefox's own startup work is done.
      win.setTimeout(applyStrictOnce, 3000);
    }

    try {
      applyCookieSheet();
    } catch (e) {
      console.error("[HunePrivacy] cookie sheet", e);
    }
    const prefObserver = { observe: () => applyCookieSheet() };
    Services.prefs.addObserver(COOKIE_BANNERS_PREF, prefObserver);

    // "Forget this site" in the site panel, above "More information". The
    // panel is built from a template the first time it opens, so the button
    // is added then.
    const button = document.createXULElement("toolbarbutton");
    button.id = FORGET_BUTTON_ID;
    button.className = "subviewbutton panel-subview-footer-button";
    button.setAttribute("label", tr("Forget this site…"));

    const forget = async () => {
      const url = win.gBrowser?.currentURI?.spec ?? "";
      const site = siteToForget(
        url,
        (host) => Services.eTLD.getBaseDomainFromHost(host),
      );
      if (!site) return;
      const panel = button.closest("panel");
      if (panel) win.PanelMultiView?.hidePopup(panel);
      const ok = Services.prompt.confirm(
        win,
        tr("Forget this site?"),
        tr(
          "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.",
        )
          .replace("{site}", site),
      );
      if (!ok) return;
      try {
        const { ForgetAboutSite } = ChromeUtils.importESModule(
          "moz-src:///toolkit/components/forgetaboutsite/ForgetAboutSite.sys.mjs",
        );
        await ForgetAboutSite.removeDataFromBaseDomain(site);
        win.BrowserCommands?.reload();
      } catch (e) {
        console.error("[HunePrivacy] forget", e);
      }
    };
    button.addEventListener("command", () => void forget());

    // Placed and shown or hidden each time the panel opens (hidden on pages
    // that are not web sites).
    // Firefox 161 has two site panels: the older identity panel and the
    // "trust panel" (shield); the button goes under "Clear cookies" there.
    const footers: Record<string, string> = {
      "identity-popup": "identity-popup-more-info-footer",
      "trustpanel-popup": "trustpanel-clear-cookies-footer",
    };
    const onShowing = (e: Event) => {
      const id = (e.target as Element | null)?.id ?? "";
      if (!Object.hasOwn(footers, id)) return;
      const footer = document.getElementById(footers[id]);
      if (footer && button.parentNode !== footer) {
        if (id === "identity-popup") footer.prepend(button);
        else footer.append(button);
        button.className = id === "identity-popup"
          ? "subviewbutton panel-subview-footer-button"
          : "subviewbutton";
      }
      const url = win.gBrowser?.currentURI?.spec ?? "";
      button.hidden = !siteToForget(url, (h) => h);
    };
    document.addEventListener("popupshowing", onShowing, true);

    onCleanup(() => {
      Services.prefs.removeObserver(COOKIE_BANNERS_PREF, prefObserver);
      document.removeEventListener("popupshowing", onShowing, true);
      button.remove();
    });
  }
}
