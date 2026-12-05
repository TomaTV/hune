// SPDX-License-Identifier: MPL-2.0
//
// Installs, from addons.mozilla.org, the extensions the user ticked in the
// importer. Runs here, not in the page: the pages' policy allows no network,
// and an install goes on if the page moves on. Nothing is installed without
// the user's click on the importer's button.

import { amoApiUrl, amoPackageUrl } from "resource://hune-modules/HuneImportCore.mjs";

/** "installed", "already", or "unavailable" (not on addons.mozilla.org). */
export async function installOne(id, deps) {
  if (await deps.AddonManager.getAddonByID(id)) return "already";
  const res = await deps.fetch(amoApiUrl(id), { credentials: "omit" });
  if (!res.ok) return "unavailable";
  const url = amoPackageUrl(await res.json());
  if (!url) return "unavailable";
  const install = await deps.AddonManager.getInstallForURL(url, {
    telemetryInfo: { source: "hune-import" },
  });
  const addon = await install.install();
  if (addon?.id !== id) {
    await addon?.uninstall?.();
    throw new Error("unexpected add-on");
  }
  return "installed";
}

function geckoDeps() {
  const { AddonManager } = ChromeUtils.importESModule(
    "resource://gre/modules/AddonManager.sys.mjs",
  );
  return { AddonManager, fetch: (...a) => fetch(...a) };
}

export const HuneImportExtensions = {
  /** Ids already installed in Hune, so the offer can skip them. */
  async installedIds(ids) {
    const { AddonManager } = geckoDeps();
    const out = [];
    for (const id of ids) if (await AddonManager.getAddonByID(id)) out.push(id);
    return out;
  },
  async install(id) {
    try {
      return await installOne(id, geckoDeps());
    } catch (e) {
      console.error("[HuneImport] extension", e?.name ?? "error");
      return "failed";
    }
  },
};
