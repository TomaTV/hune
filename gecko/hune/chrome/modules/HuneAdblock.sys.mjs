// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck: plain JavaScript for Gecko (Services, ChromeUtils); the logic is tested by hune/adblock_test.ts
//
// uBlock Origin, offered instead of always installed (Thomas, 2026-12-04):
// a box in the welcome tour, ticked by default, and a switch in Hune's
// settings. Turning it on installs the add-on from addons.mozilla.org (the
// address the enterprise policy used before) through the AddonManager,
// which checks Mozilla's signature as for any add-on, and allows it in
// private windows as the policy did. Turning it off disables it (its
// settings stay; a disabled add-on uses no memory). Profiles that got it
// from the policy keep it as it is.
//
// Every function takes the Gecko services it needs (`deps`) so Deno's unit
// tests run the same code with fakes; `HuneAdblock` passes the real ones.

export const UBLOCK_ID = "uBlock0@raymondhill.net";
export const UBLOCK_URL =
  "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi";
/** "": never chosen; "on" or "off": the welcome tour's or settings' choice. */
export const CHOICE_PREF = "hune.adblock.choice";
const PRIVATE_ALLOWED = "internal:privateBrowsingAllowed";
const TAG = "[hune-adblock]";
/** The toolbar button Gecko makes for the add-on (makeWidgetId + suffix). */
export const UBLOCK_WIDGET = "ublock0_raymondhill_net-browser-action";

let pending = null;

/** "on", "off", "missing" or "installing". */
export async function adblockState(deps) {
  const addon = await deps.AddonManager.getAddonByID(UBLOCK_ID);
  if (!addon) return pending ? "installing" : "missing";
  return addon.userDisabled ? "off" : "on";
}

/**
 * Moves uBlock's button from the toolbar to the extensions panel, once,
 * right after a fresh install. The button does not exist yet when install
 * returns, so a listener waits for it. Pinning it back by hand stays.
 */
export function unpinFromToolbar(deps) {
  const cui = deps.CustomizableUI;
  const move = () => cui.addWidgetToArea(UBLOCK_WIDGET, cui.AREA_ADDONS);
  if (cui.getPlacementOfWidget(UBLOCK_WIDGET)) {
    move();
    return;
  }
  const listener = {
    onWidgetAfterCreation(widgetId) {
      if (widgetId !== UBLOCK_WIDGET) return;
      cui.removeListener(listener);
      deps.defer(move);
    },
  };
  cui.addListener(listener);
}

async function install(deps) {
  const am = deps.AddonManager;
  // A button the user placed before survives a reinstall: only a fresh one
  // moves to the extensions panel.
  let hadPlacement = true;
  try {
    hadPlacement = !!deps.CustomizableUI.getPlacementOfWidget(UBLOCK_WIDGET);
  } catch (e) {
    console.error(TAG, "placement", e);
  }
  const installer = await am.getInstallForURL(UBLOCK_URL, { id: UBLOCK_ID });
  if (!installer) throw new Error("no install for " + UBLOCK_URL);
  const addon = await installer.install();
  if (addon?.id !== UBLOCK_ID) {
    await addon?.uninstall?.();
    throw new Error("unexpected add-on " + addon?.id);
  }
  // As the policy's "private_browsing": true did.
  await deps.ExtensionPermissions.add(
    UBLOCK_ID,
    { permissions: [PRIVATE_ALLOWED], origins: [] },
    deps.runningExtension?.(UBLOCK_ID),
  );
  if (addon.isActive) await addon.reload();
  try {
    if (!hadPlacement) unpinFromToolbar(deps);
  } catch (e) {
    console.error(TAG, "unpin", e);
  }
  return addon;
}

/**
 * Installs uBlock Origin if missing, enables it if disabled. `pending` is
 * set at once, so a page that asks for the state right after the call
 * sees "installing", and a second call joins the first.
 */
export function turnOn(deps) {
  pending ??= (async () => {
    const addon = await deps.AddonManager.getAddonByID(UBLOCK_ID);
    if (addon) {
      if (addon.userDisabled) await addon.enable();
    } else {
      await install(deps);
    }
    return "on";
  })().finally(() => {
    pending = null;
  });
  return pending;
}

/** Disables uBlock Origin when installed; nothing otherwise. */
export async function turnOff(deps) {
  const addon = await deps.AddonManager.getAddonByID(UBLOCK_ID);
  if (addon && !addon.userDisabled) await addon.disable();
  return addon ? "off" : "missing";
}

function geckoDeps() {
  const { AddonManager } = ChromeUtils.importESModule(
    "resource://gre/modules/AddonManager.sys.mjs",
  );
  const { ExtensionPermissions } = ChromeUtils.importESModule(
    "resource://gre/modules/ExtensionPermissions.sys.mjs",
  );
  const { CustomizableUI } = ChromeUtils.importESModule(
    "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  );
  return {
    AddonManager,
    ExtensionPermissions,
    CustomizableUI,
    defer: (fn) => Services.tm.dispatchToMainThread(fn),
    runningExtension: (id) => WebExtensionPolicy.getByID(id)?.extension,
  };
}

export const HuneAdblock = {
  state: () => adblockState(geckoDeps()),
  /**
   * Applies a choice and remembers it. Runs here, not in the page, so an
   * install goes on when the welcome tab moves to the new tab page.
   * Rejects when the install fails (no network, AMO down, bad signature).
   */
  async set(on) {
    Services.prefs.setStringPref(CHOICE_PREF, on ? "on" : "off");
    try {
      return await (on ? turnOn : turnOff)(geckoDeps());
    } catch (e) {
      console.error(TAG, on ? "install" : "disable", e);
      throw e;
    }
  },
};
