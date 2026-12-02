/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune Mods (G12): CSS files in the profile's chrome/CSS folder, loaded by
// Floorp's user CSS loader (chrome-css). Hune's settings page lists them,
// switches them on and off and adds mods from its gallery; it asks this
// window to act through a "hune-mods" event, so there is one loader.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { ChromeCSSService } from "../chrome-css/service.tsx";

const { FileUtils } = ChromeUtils.importESModule(
  "resource://gre/modules/FileUtils.sys.mjs",
);

const MODS_EVENT = "hune-mods";
const DISABLED_PREF = "UserCSSLoader.disabled_list";

interface ModsRequest {
  action: "rebuild" | "set" | "open";
  name?: string;
  enabled?: boolean;
}

@noraComponent(import.meta.hot)
export default class HuneMods extends NoraComponentBase {
  init(): void {
    const onRequest = async (e: Event) => {
      try {
        const req = JSON.parse(
          String((e as CustomEvent).detail ?? "{}"),
        ) as ModsRequest;
        const service = ChromeCSSService.getInstance();
        if (req.action === "open") {
          await service.openFolder();
          return;
        }
        await service.rebuild();
        if (req.action === "set" && req.name) {
          // Floorp's setter registers and unregisters asynchronously, and a
          // fresh entry from rebuild() may still be registering: let that
          // settle, then set the sheet's state directly and synchronously.
          await new Promise((r) => setTimeout(r, 150));
          const entry = service.readCSS[req.name];
          if (entry) {
            const on = Boolean(req.enabled);
            entry._enabled = on;
            const uri = Services.io.newFileURI(new FileUtils.File(entry.path));
            const sss = Cc["@mozilla.org/content/style-sheet-service;1"]
              .getService(Ci.nsIStyleSheetService);
            const registered = sss.sheetRegistered(uri, entry.SHEET);
            if (on && !registered) sss.loadAndRegisterSheet(uri, entry.SHEET);
            if (!on && registered) sss.unregisterSheet(uri, entry.SHEET);
            service.updateCssFilesList();
          }
          // Keep the choice now, not only when the window closes.
          const disabled = Object.keys(service.readCSS)
            .filter((k) => !service.readCSS[k].enabled)
            .join("|");
          Services.prefs.setStringPref(
            DISABLED_PREF,
            encodeURIComponent(disabled),
          );
        }
      } catch (err) {
        console.error("[HuneMods]", err);
      }
    };
    globalThis.addEventListener(MODS_EVENT, onRequest);
    onCleanup(() => globalThis.removeEventListener(MODS_EVENT, onRequest));
  }
}
