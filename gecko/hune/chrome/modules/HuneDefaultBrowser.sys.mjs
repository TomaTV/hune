// SPDX-License-Identifier: MPL-2.0
//
// "Make Hune the default browser" in the welcome and settings pages.
// Windows lets only the user choose a default browser: Hune opens Settings >
// Default apps on its own entry, which the installer registers
// (hune/installer/hune.iss: RegisteredApplications "Hune", a
// StartMenuInternet key whose command is this hune.exe).
//
// Firefox's call (nsIShellService.setDefaultBrowser) is not used: it runs
// uninstall\helper.exe, the runtime's NSIS helper, which would register the
// runtime's own names for an executable Hune does not have. The package
// leaves that helper out (hune/apply.ts, UNUSED_FILES), so the call fails.
// Checking whether Hune is the default still uses the shell service.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AppConstants: "resource://gre/modules/AppConstants.sys.mjs",
});

const REGISTERED = "Software\\RegisteredApplications";
const CLIENT = "Software\\Clients\\StartMenuInternet\\Hune";

function readString(root, key, name) {
  const reg = Cc["@mozilla.org/windows-registry-key;1"].createInstance(
    Ci.nsIWindowsRegKey,
  );
  try {
    reg.open(root, key, Ci.nsIWindowsRegKey.ACCESS_READ);
  } catch {
    return null;
  }
  try {
    return reg.hasValue(name) ? reg.readStringValue(name) : null;
  } finally {
    reg.close();
  }
}

let shellPatched = false;

export const HuneDefaultBrowser = {
  /**
   * At each window's start (hune.manifest): Firefox's own "Make default"
   * buttons (about:preferences, Floorp's welcome actor) call
   * ShellService.setDefaultBrowser, which would run the missing NSIS
   * helper; on Windows they open the same Settings page as Hune's pages.
   */
  startup() {
    if (shellPatched || lazy.AppConstants.platform !== "win") return;
    shellPatched = true;
    const { ShellService } = ChromeUtils.importESModule(
      "moz-src:///browser/components/shell/ShellService.sys.mjs",
    );
    ShellService.setDefaultBrowser = async () => {
      HuneDefaultBrowser.openSettings();
    };
  },

  /**
   * Where the installer registered this very hune.exe: "user" (HKCU),
   * "machine" (HKLM), or "" (a portable copy, another install, or not
   * Windows).
   */
  registration() {
    if (lazy.AppConstants.platform !== "win") return "";
    const exe = Services.dirsvc.get("XREExeF", Ci.nsIFile).path.toLowerCase();
    for (
      const [scope, root] of [
        ["user", Ci.nsIWindowsRegKey.ROOT_KEY_CURRENT_USER],
        ["machine", Ci.nsIWindowsRegKey.ROOT_KEY_LOCAL_MACHINE],
      ]
    ) {
      if (readString(root, REGISTERED, "Hune") !== `${CLIENT}\\Capabilities`) {
        continue;
      }
      const command = readString(root, `${CLIENT}\\shell\\open\\command`, "");
      if (command?.replaceAll('"', "").trim().toLowerCase() === exe) {
        return scope;
      }
    }
    return "";
  },

  /**
   * Opens Settings > Default apps on Hune's entry. Throws when this copy is
   * not registered: there would be nothing to pick there.
   *
   * The address goes to Windows' own handler for ms-settings: (the external
   * protocol service, which calls ShellExecute), not to explorer.exe as an
   * argument: Explorer cut it at "=" and opened the folder "Hune" next to
   * hune.exe, the install's own hune\ folder (bugs-coeur B2).
   */
  openSettings() {
    const scope = this.registration();
    if (!scope) {
      throw new Error("this copy of Hune is not installed (no registration)");
    }
    const handler = Cc["@mozilla.org/uriloader/external-protocol-service;1"]
      .getService(Ci.nsIExternalProtocolService)
      .getProtocolHandlerInfo("ms-settings");
    handler.preferredAction = Ci.nsIHandlerInfo.useSystemDefault;
    handler.alwaysAskBeforeHandling = false;
    handler.launchWithURI(Services.io.newURI(settingsAddress(scope)));
  },
};

/** Settings > Default apps on Hune's entry, for a "user" or "machine" install. */
export function settingsAddress(scope) {
  const param = scope === "user" ? "registeredAppUser" : "registeredAppMachine";
  return `ms-settings:defaultapps?${param}=Hune`;
}
