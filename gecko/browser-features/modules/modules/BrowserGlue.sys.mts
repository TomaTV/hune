/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hune: first import, moves Floorp-named prefs and files (docs/rename.md).
import "../common/migrate-floorp-names.ts";

const { ActorManagerParent } = ChromeUtils.importESModule(
  "resource://gre/modules/ActorManagerParent.sys.mjs",
);

function localPathToResourceURI(path: string) {
  const re = new RegExp(/\.\.\/([a-zA-Z0-9-_/]+)\.sys\.mts/);
  const result = re.exec(path);
  if (!result || result.length != 2) {
    throw Error(
      `[nora-browserGlue] localPathToResource URI match failed : ${path}`,
    );
  }
  const resourceURI = `resource://noraneko/${result[1]}.sys.mjs`;
  return resourceURI;
}

const STARTUP_MODE = Services.prefs.getStringPref("nora.startup.mode", "");
// Hune: release builds fold the first test to false, so no pref can open the
// actors to localhost pages there (hune/devurls.ts).
const ALLOW_DEVELOPMENT_WEB_ACTORS = import.meta.env.MODE !== "production" &&
  (STARTUP_MODE === "dev" || STARTUP_MODE === "test") &&
  Services.prefs.getBoolPref("hune.dev.allow_http_loader", false);
const DEVELOPMENT_LOCALHOST_MATCHES = ALLOW_DEVELOPMENT_WEB_ACTORS
  ? ["*://localhost/*"]
  : [];
const DEVELOPMENT_LOOPBACK_MATCHES = ALLOW_DEVELOPMENT_WEB_ACTORS
  ? ["*://localhost/*", "*://127.0.0.1/*"]
  : [];
const WEB_REMOTE_TYPES = ["web", "webIsolated", "webCOOP+COEP"];
const WEB_FILE_AND_ABOUT_REMOTE_TYPES = [
  ...WEB_REMOTE_TYPES,
  "file",
  "privilegedabout",
  "parent",
];
const DEVELOPMENT_WEB_ACTOR_OPTIONS: Partial<WindowActorOptions> =
  ALLOW_DEVELOPMENT_WEB_ACTORS
    ? {
      // Firefox 154 treats even loopback documents as untrusted web-process
      // content. These options exist only in local development/test modes,
      // where the
      // matching Vite pages are part of the local Floorp development setup.
      remoteTypes: WEB_FILE_AND_ABOUT_REMOTE_TYPES,
      safeForUntrustedWebProcess: true,
    }
    : {};

const JS_WINDOW_ACTORS: {
  [k: string]: WindowActorOptions;
} = {
  NRContextMenu: {
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRContextMenuChild.sys.mts",
      ),
      events: {
        DOMDocElementInserted: {},
        DOMContentLoaded: {},
      },
    },
    matches: [
      "chrome://browser/content/places/*",
      "chrome://browser/content/webext-panels.xhtml",
    ],
    includeChrome: true,
    allFrames: true,
    remoteTypes: ["parent"],
  },
  NRAboutPreferences: {
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRAboutPreferencesChild.sys.mts",
      ),
      events: {
        DOMContentLoaded: {},
        DOMDocElementInserted: {},
      },
    },
    // Hune: about:settings is Hune's own page (hune/chrome/pages/settings.*).
    matches: ["about:preferences*"],
  },
  NRWorkspaces: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRWorkspacesParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRWorkspacesChild.sys.mts",
      ),
      events: {
        DOMDocElementInserted: {},
      },
    },
    matches: [
      ...DEVELOPMENT_LOCALHOST_MATCHES,
      "about:*",
    ],
    ...DEVELOPMENT_WEB_ACTOR_OPTIONS,
  },
  NRProgressiveWebApp: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRProgressiveWebAppParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRProgressiveWebAppChild.sys.mts",
      ),
      events: {
        pageshow: {},
      },
    },
    matches: ["http://*/*", "https://*/*"],
    remoteTypes: WEB_REMOTE_TYPES,
    safeForUntrustedWebProcess: true,
    allFrames: true,
  },
  NRChromeModal: {
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRChromeModalChild.sys.mts",
      ),
      events: {
        DOMContentLoaded: {},
      },
    },
    matches: [
      ...DEVELOPMENT_LOCALHOST_MATCHES,
      "chrome://noraneko-modal-child/*",
    ],
    ...DEVELOPMENT_WEB_ACTOR_OPTIONS,
  },

  NRStartPage: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRStartPageParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI("../actors/NRStartPageChild.sys.mts"),
      events: {
        DOMContentLoaded: {},
      },
    },
    matches: [
      ...DEVELOPMENT_LOCALHOST_MATCHES,
      "chrome://noraneko-newtab/*",
      "about:*",
    ],
    ...DEVELOPMENT_WEB_ACTOR_OPTIONS,
  },

  NRWelcomePage: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRWelcomePageParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRWelcomePageChild.sys.mts",
      ),
      events: {
        DOMContentLoaded: {},
      },
    },
    matches: [
      ...DEVELOPMENT_LOCALHOST_MATCHES,
      "chrome://noraneko-welcome/*",
      "about:*",
    ],
    ...DEVELOPMENT_WEB_ACTOR_OPTIONS,
  },

  NRSearchEngine: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRSearchEngineParent.sys.mts",
      ),
    },

    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRSearchEngineChild.sys.mts",
      ),
      events: {
        DOMContentLoaded: {},
      },
    },

    matches: [
      ...DEVELOPMENT_LOCALHOST_MATCHES,
      "chrome://noraneko-welcome/*",
      "chrome://noraneko-newtab/*",
      "about:*",
    ],
    ...DEVELOPMENT_WEB_ACTOR_OPTIONS,
  },

  NRWebScraper: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRWebScraperParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRWebScraperChild.sys.mts",
      ),
      events: {
        DOMContentLoaded: {},
        DOMDocElementInserted: {},
      },
    },
    matches: ["http://*/*", "https://*/*", "file:///*", "about:*"],
    remoteTypes: WEB_FILE_AND_ABOUT_REMOTE_TYPES,
    safeForUntrustedWebProcess: true,
    allFrames: true,
  },
  NRChromeWebStore: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRChromeWebStoreParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRChromeWebStoreChild.sys.mts",
      ),
      events: {
        DOMContentLoaded: {},
      },
    },
    matches: [
      "https://chromewebstore.google.com/*",
      "https://chrome.google.com/webstore/*",
    ],
    // Firefox 154 blocks privileged actors in web content processes unless
    // they explicitly opt in. Limit this actor to web remote types and the
    // Chrome Web Store origins above before enabling it for those processes.
    remoteTypes: WEB_REMOTE_TYPES,
    safeForUntrustedWebProcess: true,
    allFrames: true,
  },
  NRPluginStore: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRPluginStoreParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRPluginStoreChild.sys.mts",
      ),
      events: {
        DOMContentLoaded: {},
      },
    },
    matches: [
      // Floorp OS Plugin Store domains
      "https://plugins.floorp.app/*",
      "https://store.floorp.app/*",
      // Development domains are omitted in production startup mode.
      ...DEVELOPMENT_LOOPBACK_MATCHES,
    ],
    remoteTypes: WEB_REMOTE_TYPES,
    safeForUntrustedWebProcess: true,
  },
  NRKeyboardShortcutFocus: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRKeyboardShortcutFocusParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRKeyboardShortcutFocusChild.sys.mts",
      ),
      events: {
        DOMContentLoaded: {},
        focusin: { capture: true },
        focusout: { capture: true },
        blur: { capture: true },
        pageshow: {},
        pagehide: {},
      },
    },
    matches: ["http://*/*", "https://*/*", "file:///*", "about:*"],
    remoteTypes: WEB_FILE_AND_ABOUT_REMOTE_TYPES,
    safeForUntrustedWebProcess: true,
    allFrames: true,
  },
  NRMouseGestureScroll: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRMouseGestureScrollParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRMouseGestureScrollChild.sys.mts",
      ),
    },
    matches: ["http://*/*", "https://*/*", "file:///*", "about:*"],
    remoteTypes: WEB_FILE_AND_ABOUT_REMOTE_TYPES,
    allFrames: true,
    // This actor only performs validated DOM scrolling in content. Runtime
    // 154 rejects actors without this opt-in from web/webIsolated processes.
    safeForUntrustedWebProcess: true,
  },
  NRWebPanelClipboard: {
    parent: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRWebPanelClipboardParent.sys.mts",
      ),
    },
    child: {
      esModuleURI: localPathToResourceURI(
        "../actors/NRWebPanelClipboardChild.sys.mts",
      ),
      events: {
        DOMDocElementInserted: {},
      },
    },
    matches: ["http://*/*", "https://*/*"],
    remoteTypes: WEB_REMOTE_TYPES,
    allFrames: true,
    // The parent only answers for focused web panel browsers, after the user
    // confirms Gecko's paste menu, exactly like a clipboard read in a tab.
    safeForUntrustedWebProcess: true,
  },
};

// Hune: Floorp's actors trimmed to what Hune uses (docs/light.md, "Floorp
// modules at start and in every page"). The table above stays Floorp's.
// - Created in every frame of every page for a feature Hune leaves out of
//   the bundle (browser-features/chrome/common/mod.ts): web apps (pwa) and
//   web panels (panel-sidebar).
const HUNE_UNUSED_ACTORS = ["NRProgressiveWebApp", "NRWebPanelClipboard"];
// - Floorp OS (off and hidden in Hune): registered with its modules, only in
//   a profile where it was turned on (NoranekoStartup.sys.mts).
const FLOORP_OS_ACTORS = ["NRWebScraper"];
// - The backup of tabs and spaces, reached from Hune's settings page
//   (about:settings, and about:hub, its alias): not created on every about:
//   page (Hune's new tab...). The hub's other actors are gone with it.
const SETTINGS_ONLY_ACTORS = ["NRWorkspaces"];
// - For Floorp's new tab and welcome pages, which Hune does not package.
const UNPACKAGED_PAGE_ACTORS = [
  "NRStartPage",
  "NRWelcomePage",
  "NRSearchEngine",
];

function huneActors(names: (name: string) => boolean) {
  const actors: { [k: string]: WindowActorOptions } = {};
  for (const [name, options] of Object.entries(JS_WINDOW_ACTORS)) {
    if (!names(name)) continue;
    let matches = options.matches;
    if (matches && SETTINGS_ONLY_ACTORS.includes(name)) {
      matches = matches.flatMap((m) =>
        m === "about:*" ? ["about:settings*", "about:hub*"] : [m]
      );
    } else if (matches && UNPACKAGED_PAGE_ACTORS.includes(name)) {
      matches = matches.filter((m) => m !== "about:*");
    }
    actors[name] = { ...options, matches };
  }
  return actors;
}

ActorManagerParent.addJSWindowActors(
  huneActors((name) =>
    !HUNE_UNUSED_ACTORS.includes(name) && !FLOORP_OS_ACTORS.includes(name)
  ),
);

let floorpOSActorsRegistered = false;
export function registerFloorpOSActors(): void {
  if (floorpOSActorsRegistered) return;
  floorpOSActorsRegistered = true;
  ActorManagerParent.addJSWindowActors(
    huneActors((name) => FLOORP_OS_ACTORS.includes(name)),
  );
}
