// Hune default preferences.
//
// Appended at the end of browser/defaults/preferences/hune.js (the
// runtime's firefox.js, renamed) by hune/apply.ts, so these values win over
// Firefox's and Floorp's defaults. The redesign's area files (topbar.js,
// sidebar.js, pages.js, firstrun.js, space-theme.js) follow it, in the
// order of PREF_FILES in hune/apply.ts.
// They are defaults, not locks: the user can change any of them in settings
// or hune://config.
//
// Reference for the privacy section: LibreWolf's settings
// (https://codeberg.org/librewolf/settings, librewolf.cfg), checked against
// Firefox 161's own pref names. Every remaining outgoing connection is listed
// in gecko/docs/connections.md.

// ---------------------------------------------------------------------------
// Identity: no Floorp or Mozilla start pages, no release notes
// ---------------------------------------------------------------------------
pref("browser.startup.homepage", "about:home");
pref("startup.homepage_welcome_url", "");
pref("startup.homepage_welcome_url.additional", "");
pref("startup.homepage_override_url", "");
pref("browser.startup.homepage_override.mstone", "ignore");
pref("hune.startup.homepage_override_url.ja", "");
pref("app.releaseNotesURL", "");
pref("app.releaseNotesURL.aboutDialog", "");
pref("app.update.url.manual", "");
pref("app.update.url.details", "");
pref("app.feedback.baseURL", "");
pref("app.support.baseURL", "https://support.mozilla.org/kb/");
pref("hune.releaseNotes.mode", "disabled");
pref("hune.releaseNotes.choiceConfirmed", true);
pref("hune.notifications.enabled", false);
pref("hune.experiments.participationPolicy", "never");
pref("browser.aboutwelcome.enabled", false);
pref("trailhead.firstrun.didSeeAboutWelcome", true);

// ---------------------------------------------------------------------------
// Updates: Firefox's updater is off (it would offer Floorp, and Hune removes
// updater.exe). Hune's own updater (hune/chrome/modules/HuneUpdate.sys.mjs,
// docs/releases.md) reads the signed manifest of the latest GitHub release
// once per launch, only in a build that carries a release key.
// ---------------------------------------------------------------------------
pref("app.update.enabled", false);
pref("app.update.auto", false);
pref("app.update.checkInstallTime", false);
pref("app.update.service.enabled", false);
pref("app.update.background.scheduling.enabled", false);
pref("app.update.staging.enabled", false);
pref("hune.update.enabled", true);
pref("hune.update.manifest", "https://github.com/hune-browser/hune/releases/latest/download/hune-release.json");
// Update server (https, ends with /): when set, the manifest, the zip and
// the per-file set (files/<sha256>.gz) are read from it instead, and only
// changed files are downloaded. Empty: the GitHub release, full zip.
// Cloudflare R2 bucket behind dl.hunebrowser.app (docs/releases.md).
pref("hune.update.baseUrl", "https://dl.hunebrowser.app/updates/");
// Opened instead of an automatic update when the install folder cannot be
// replaced (an install for all users): the user downloads the installer.
pref("hune.update.page", "https://github.com/hune-browser/hune/releases/latest");
// Set by Hune: the version the install script was started for, and a
// version whose automatic install failed (the installer is offered for it
// instead of trying again at every start).
pref("hune.update.attempted", "");
pref("hune.update.failedVersion", "");
// Set by Hune: the number (1 to 100) this install drew for a release with
// a staged rollout, as `<version>:<n>`; the release is taken only when n is
// at most its signed rollout share. Local only, never sent.
pref("hune.update.rolloutDraw", "");
// Set by Hune: the highest signed `seq` of a release manifest seen; one
// signed earlier is refused (an old manifest served again). Local only.
pref("hune.update.seq", "");
// Optional packs (docs/light.md "Optional packs"): files a light package
// (package.ts --packs) leaves out, fetched once at the first start from
// <baseUrl><sha256>.dll and checked against the SHA-256 written into the
// build. https only. A full package (the default) fetches nothing. The
// installer reads this default too (hune/installer.ts): a setup for all
// users fetches the packs from it.
pref("hune.packs.baseUrl", "https://dl.hunebrowser.app/packs/");
// Set by Hune: the install folder and pack list last checked by SHA-256.
pref("hune.packs.checked", "");
// confused_fox.pdf is removed from the package (hune/apply.ts): the "Open
// with" fallback that opens it is off, Windows' settings page is used.
pref("browser.shell.setDefaultPDFHandler.useOpenWith", false);

// ---------------------------------------------------------------------------
// Telemetry, studies, experiments, crash reports
// ---------------------------------------------------------------------------
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.usage.uploadEnabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.enabled", false);
pref("toolkit.telemetry.server", "data:,");
pref("toolkit.telemetry.archive.enabled", false);
pref("toolkit.telemetry.newProfilePing.enabled", false);
pref("toolkit.telemetry.shutdownPingSender.enabled", false);
pref("toolkit.telemetry.updatePing.enabled", false);
pref("toolkit.telemetry.bhrPing.enabled", false);
pref("toolkit.telemetry.firstShutdownPing.enabled", false);
pref("toolkit.telemetry.coverage.opt-out", true);
pref("toolkit.coverage.opt-out", true);
pref("toolkit.coverage.endpoint.base", "");
pref("browser.ping-centre.telemetry", false);
pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
pref("browser.newtabpage.activity-stream.telemetry", false);
pref("app.shield.optoutstudies.enabled", false);
pref("app.normandy.enabled", false);
pref("app.normandy.api_url", "");
pref("messaging-system.rsexperimentloader.enabled", false);
pref("nimbus.telemetry.targetingContextEnabled", false);
pref("breakpad.reportURL", "");
pref("browser.tabs.crashReporting.sendReport", false);
pref("browser.crashReports.unsubmittedCheck.autoSubmit2", false);
pref("dom.private-attribution.submission.enabled", false);
pref("browser.urlbar.quicksuggest.dataCollection.enabled", false);
pref("network.trr.confirmation_telemetry_enabled", false);
pref("browser.discovery.enabled", false);
pref("extensions.getAddons.showPane", false);
// The add-on metadata cache sent the ids of the installed add-ons to
// services.addons.mozilla.org once a day; the add-ons page shows what the
// add-ons carry instead (docs/connections.md).
pref("extensions.getAddons.cache.enabled", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);
pref("browser.preferences.moreFromMozilla", false);
pref("browser.contentblocking.report.lockwise.enabled", false);
pref("browser.contentblocking.report.monitor.enabled", false);

// ---------------------------------------------------------------------------
// New tab and address bar: no sponsored content, no remote suggestions
// ---------------------------------------------------------------------------
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.showSponsoredCheckboxes", false);
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.newtabpage.activity-stream.feeds.topsites", true);
pref("browser.newtabpage.activity-stream.default.sites", "");
pref("browser.newtabpage.activity-stream.feeds.snippets", false);
pref("browser.newtabpage.activity-stream.feeds.weatherfeed", false);
pref("browser.newtabpage.activity-stream.showWeather", false);
pref("browser.newtabpage.activity-stream.system.showWeather", false);
pref("browser.newtabpage.activity-stream.feeds.discoverystreamfeed", false);
pref("browser.newtabpage.activity-stream.discoverystream.enabled", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
pref("browser.newtabpage.activity-stream.unifiedAds.tiles.enabled", false);
pref("browser.newtabpage.activity-stream.unifiedAds.spocs.enabled", false);
pref("browser.topsites.contile.enabled", false);
pref("browser.topsites.useRemoteSetting", false);
pref("extensions.pocket.enabled", false);
// Off by default, not locked: Settings > Search turns both on.
pref("browser.search.suggest.enabled", false);
pref("browser.urlbar.suggest.searches", false);
pref("browser.urlbar.suggest.quicksuggest.sponsored", false);
pref("browser.urlbar.suggest.quicksuggest.nonsponsored", false);
pref("browser.urlbar.quicksuggest.enabled", false);
pref("browser.urlbar.suggest.trending", false);
pref("browser.urlbar.trending.featureGate", false);
pref("browser.urlbar.suggest.weather", false);
pref("browser.urlbar.weather.featureGate", false);
pref("browser.urlbar.suggest.yelp", false);
pref("browser.urlbar.suggest.fakespot", false);
pref("browser.urlbar.suggest.mdn", false);
pref("browser.urlbar.suggest.addons", false);
pref("browser.urlbar.suggest.pocket", false);
pref("browser.urlbar.addons.featureGate", false);
pref("browser.urlbar.mdn.featureGate", false);
pref("browser.urlbar.yelp.featureGate", false);
pref("browser.urlbar.speculativeConnect.enabled", false);
pref("browser.search.update", false);
pref("browser.search.separatePrivateDefault", false);

// ---------------------------------------------------------------------------
// Accounts, sync, Pocket, VPN and other Mozilla services
// ---------------------------------------------------------------------------
pref("identity.fxaccounts.enabled", false);
pref("identity.fxaccounts.toolbar.enabled", false);
pref("identity.fxaccounts.pairing.enabled", false);
pref("identity.fxaccounts.commands.enabled", false);
pref("browser.tabs.firefox-view", false);
pref("browser.tabs.firefox-view-next", false);
pref("browser.vpn_promo.enabled", false);
pref("browser.promo.focus.enabled", false);
pref("browser.promo.pin.enabled", false);
pref("browser.contentblocking.report.vpn.enabled", false);
pref("browser.ml.enable", false);
pref("browser.ml.chat.enabled", false);
pref("browser.ml.chat.shortcuts", false);
pref("browser.ml.linkPreview.enabled", false);
pref("browser.tabs.groups.smart.enabled", false);
pref("extensions.webcompat-reporter.enabled", false);
pref("browser.shopping.experience2023.enabled", false);
pref("browser.newtabpage.activity-stream.asrouter.providers.cfr", "");

// ---------------------------------------------------------------------------
// Background connections: captive portal, connectivity checks, prefetching
// ---------------------------------------------------------------------------
pref("network.captive-portal-service.enabled", false);
pref("network.connectivity-service.enabled", false);
pref("captivedetect.canonicalURL", "");
pref("network.prefetch-next", false);
pref("network.dns.disablePrefetch", true);
pref("network.dns.disablePrefetchFromHTTPS", true);
pref("network.predictor.enabled", false);
pref("network.predictor.enable-prefetch", false);
pref("network.http.speculative-parallel-limit", 0);
pref("browser.places.speculativeConnect.enabled", false);
pref("browser.send_pings", false);
pref("beacon.enabled", true);
pref("browser.safebrowsing.malware.enabled", false);
pref("browser.safebrowsing.phishing.enabled", false);
pref("browser.safebrowsing.downloads.enabled", false);
pref("browser.safebrowsing.downloads.remote.enabled", false);
pref("browser.safebrowsing.downloads.remote.url", "");
pref("browser.safebrowsing.provider.google.updateURL", "");
pref("browser.safebrowsing.provider.google.gethashURL", "");
pref("browser.safebrowsing.provider.google4.updateURL", "");
pref("browser.safebrowsing.provider.google4.gethashURL", "");
pref("browser.safebrowsing.provider.google5.updateURL", "");
pref("browser.safebrowsing.provider.google5.gethashURL", "");
pref("browser.safebrowsing.blockedURIs.enabled", false);
pref("geo.provider.network.url", "");
pref("geo.provider.use_gpsd", false);
pref("geo.provider.use_geoclue", false);
pref("browser.region.network.url", "");
pref("browser.region.update.enabled", false);
pref("media.gmp-gmpopenh264.enabled", true);
pref("media.gmp-manager.updateEnabled", true);
pref("browser.translations.automaticallyPopup", false);
pref("browser.contentanalysis.enabled", false);
pref("dom.push.connection.enabled", true);
pref("toolkit.backgroundtasks.enabled", false);

// ---------------------------------------------------------------------------
// Tracking protection, cookies, HTTPS
// ---------------------------------------------------------------------------
pref("browser.contentblocking.category", "strict");
pref("privacy.trackingprotection.enabled", true);
pref("privacy.trackingprotection.socialtracking.enabled", true);
pref("privacy.trackingprotection.emailtracking.enabled", true);
pref("privacy.fingerprintingProtection", true);
pref("network.cookie.cookieBehavior", 5);
// What Firefox's strict category sets beyond the prefs above, as defaults
// so a new profile has them from its first page and not only once Hune
// has chosen the category (hune.privacy.strictApplied, about 3 s after the
// first start; QA-REPORT.md finding 5).
pref("privacy.annotate_channels.strict_list.enabled", true);
pref("privacy.bounceTrackingProtection.mode", 1);
pref("privacy.trackingprotection.consentmanager.skip.pbmode.enabled", false);
pref("network.http.referer.disallowCrossSiteRelaxingDefault.top_navigation", true);
pref("privacy.partition.network_state.ocsp_cache", true);
pref("privacy.query_stripping.enabled", true);
pref("privacy.query_stripping.enabled.pbmode", true);
pref("privacy.globalprivacycontrol.enabled", true);
pref("privacy.donottrackheader.enabled", false);
pref("network.http.referer.XOriginTrimmingPolicy", 2);
pref("dom.security.https_only_mode", true);
pref("dom.security.https_only_mode_send_http_background_request", false);
pref("security.ssl.require_safe_negotiation", true);
pref("security.tls.enable_0rtt_data", false);
pref("network.trr.mode", 5);
pref("network.IDN_show_punycode", true);
pref("browser.urlbar.trimHttps", false);
pref("pdfjs.enableScripting", false);
pref("xpinstall.signatures.required", true);
pref("extensions.enabledScopes", 5);
pref("browser.download.start_downloads_in_tmp_dir", true);
pref("browser.helperApps.deleteTempFileOnExit", true);
pref("browser.uitour.enabled", false);
pref("permissions.manager.defaultsUrl", "");
pref("webchannel.allowObject.urlWhitelist", "");

// ---------------------------------------------------------------------------
// DRM: off by default, switchable in settings. Hune requests no licence.
// ---------------------------------------------------------------------------
pref("media.eme.enabled", false);
pref("media.gmp-widevinecdm.enabled", false);
pref("media.gmp-widevinecdm.visible", true);
pref("media.gmp-widevinecdm.allow-chromium-update", false);
pref("browser.eme.ui.enabled", true);

// ---------------------------------------------------------------------------
// Light by default (G7): see gecko/docs/light.md for the source of each.
// Fission (site isolation) stays on.
// ---------------------------------------------------------------------------
// One spare web process waits in the background, not Firefox's three: the
// first page of a session (and the next site) starts in it at once. Off
// since G7 for memory; back on for the blank first pages (#49) and the
// slow first YouTube load (bugs-coeur B5); figures in JOURNAL.md
// 2026-12-05 "B5" and docs/light.md.
pref("dom.ipc.processPrelaunch.enabled", true);
pref("dom.ipc.processPrelaunch.fission.number", 1);
pref("browser.tabs.unloadOnLowMemory", true);
pref("browser.low_commit_space_threshold_percent", 20);
pref("browser.tabs.min_inactive_duration_before_unload", 600000);
pref("browser.sessionstore.restore_on_demand", true);
pref("browser.sessionstore.restore_pinned_tabs_on_demand", true);
pref("browser.sessionstore.restore_tabs_lazily", true);
pref("browser.sessionstore.interval", 60000);
pref("media.autoplay.default", 1);
// Full screen (a video, a game): no black fade in and out (Firefox's
// "200 200" ms). The "is now full screen" notice guards against a page
// drawing a fake browser bar, so it stays, but as a small pill shown for
// 1.5 s (Firefox: 3 s), styled in hune.css; Thomas, 2026-12-05.
pref("full-screen-api.transition-duration.enter", "0 0");
pref("full-screen-api.transition-duration.leave", "0 0");
pref("full-screen-api.warning.timeout", 1500);
// Same notice when a site takes the keyboard in full screen (Esc held).
pref("full-screen-api.keyboardlock-warning.timeout", 1500);
pref("media.autoplay.blocking_policy", 0);
pref("browser.newtab.preload", false);
// Floorp's inactivity unloading: tabs unused for 30 min go to sleep when the
// browser holds more than 1.5 GB (Firefox's discard keeps history, scroll
// and form data through session restore).
pref("hune.tabs.autoUnload", '{"enabled":true,"memoryThresholdMB":1536,"minInactiveMinutes":30,"excludePatterns":[]}');
pref("hune.memory.idleReclaim", '{"enabled":true,"idleThresholdSec":300,"pollIntervalSec":60,"minIntervalSec":600,"minResidentMB":600,"reclaimOnGhostWindows":true}');

// ---------------------------------------------------------------------------
// Interface defaults
// ---------------------------------------------------------------------------
// The bookmarks bar under the address bar, always (Thomas, 2026-12-03).
pref("browser.toolbars.bookmarks.visibility", "always");
pref("browser.startup.page", 3);
pref("browser.tabs.warnOnClose", false);
pref("browser.shell.checkDefaultBrowser", false);
pref("browser.compactmode.show", true);
pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
pref("svg.context-properties.content.enabled", true);
pref("layout.css.prefers-color-scheme.content-override", 2);
pref("browser.theme.toolbar-theme", 2);
pref("browser.theme.content-theme", 2);
// Empty: Firefox uses the system's language when it is built in
// (hune/langpacks.ts), English otherwise. Also the language of Hune's own
// pages; chosen in the onboarding or in Settings > Language.
pref("intl.locale.requested", "");
// The taskbar icon picker (Windows) offers Floorp's and Firefox's icons.
pref("browser.shell.customIcon.enabled", false);
pref("hune.theme.mode", "system");
pref("hune.compact.enabled", false);
// What compact mode hides: "full" (tabs and top bar), "top" or "left".
pref("hune.compact.mode", "full");
// Hune's own shortcuts changed or turned off in Settings > Shortcuts
// (palette, compact, history): JSON, empty means Firefox's keys
// (browser-features/chrome/common/hune-theme/shortcuts.ts).
pref("hune.shortcuts", "{}");

// ---------------------------------------------------------------------------
// Layout (G5): vertical tabs in a left sidebar, the page as an inset card.
// The look itself is hune/chrome/theme/hune.css.
// ---------------------------------------------------------------------------
pref("sidebar.revamp", true);
pref("sidebar.verticalTabs", true);
pref("sidebar.visibility", "always-show");
pref("sidebar.verticalTabs.dragToPinPromo.dismissed", true);
pref("sidebar.main.tools", "bookmarks,history");
pref("sidebar.new-sidebar.has-used", true);
pref("hune.panelSidebar.enabled", false);
pref("browser.tabs.inTitlebar", 1);
pref("browser.uidensity", 0);

// ---------------------------------------------------------------------------
// Features (G6)
// ---------------------------------------------------------------------------
// Ctrl+Tab: most recently used order with page previews.
pref("browser.ctrlTab.sortByRecentlyUsed", true);
// Tab folders: Firefox tab groups, shown in the vertical tab list.
pref("browser.tabs.groups.enabled", true);
pref("browser.tabs.groups.smart.enabled", false);

// ---------------------------------------------------------------------------
// Onboarding (G8): about:welcome, opened once on first run.
// ---------------------------------------------------------------------------
pref("hune.onboarding.done", false);
pref("hune.onboarding.shown", false);
// Firefox's import wizard opens in a settings tab (not a standalone window).
pref("browser.migrate.content-modal.about-welcome-behavior", "default");

// G10: no saved addresses or cards by default (Firefox would offer to
// remember them); passwords stay on, local only.
pref("extensions.formautofill.addresses.enabled", false);
pref("extensions.formautofill.creditCards.enabled", false);
// PDF viewer: no "PDFs just got easier" promo bar.
pref("pdfjs.featuresNotificationDismissed", true);
// Firefox 161 decides with an impression budget, not the pref above
// (chrome/pdfjs/content/PdfJsFeaturesNotification.sys.mjs): 0 means never.
pref("pdfjs.featuresNotificationImpressionLimit", 0);

// Ctrl+T opens the launcher (blurred window, floating address field); the
// "+" button keeps opening the plain new tab page (Thomas, 2026-12-03).
pref("hune.launcher.enabled", true);
// Where a new tab opens: -1 Firefox's place, 0 at the end, 1 next to the
// current tab. Floorp's "tab" feature wrote it at every start; that feature
// is left out of the bundle (browser-features/chrome/common/mod.ts) and the
// new tab command (workspaces override of BrowserCommands.openTab) reads it
// with no default, so on a new profile Ctrl+T and the "+" button did
// nothing (JOURNAL.md 2026-12-05, "Ctrl+T does nothing").
pref("hune.browser.tabs.openNewTabPosition", -1);
// New tab page sections, chosen in its own panel. Weather is off: when on,
// the typed city goes to Open-Meteo (docs/connections.md).
pref("hune.newtab.clock", true);
pref("hune.newtab.frequent", true);
pref("hune.newtab.tasks", true);
// The tasks themselves (JSON list), kept on this device only.
pref("hune.newtab.tasks.items", "[]");
pref("hune.newtab.closed", true);
pref("hune.newtab.recent", false);
// New tab wallpaper (Settings > Wallpaper): "dunes" (Hune's pictures, day
// and night), "colour", "gradient", "photos" (the photo pack, one photo per
// launch) or "custom" (an image the user picked, copied into the profile as
// hune-newtab-background; it never leaves the device).
// Floorp's shortcuts without its zen mode (Ctrl+Alt+Z hid the top bar):
// Hune's compact modes on Ctrl+B do that job. F2 keeps the command palette.
pref("hune.keyboardshortcut.config", "{\"schemaVersion\":2,\"enabled\":true,\"shortcuts\":{\"floorp-toggle-command-palette\":{\"key\":\"F2\",\"modifiers\":{\"alt\":false,\"ctrl\":false,\"meta\":false,\"shift\":false},\"action\":\"floorp-toggle-command-palette\"}}}");

// Old sleeping tabs outside folders fold under the "Earlier" heading, closed
// by default, so a long list stays short (the heading opens it).
pref("hune.tabs.foldEarlier", true);
pref("hune.tabs.earlierFolded", true);
pref("hune.newtab.background", "dunes");
// Colour: a token name (base, sand, honey, rose, sage) or "#rrggbb".
pref("hune.newtab.background.colour", "base");
// Gradient: dusk, dunes, honey, rose or sage.
pref("hune.newtab.background.gradient", "dusk");
// Photo pack address (https, a photos.json with the pictures next to it).
// Empty on purpose: no pack is fetched and no request is made until one is
// set; Hune would then check it at most once a week (docs/connections.md).
pref("hune.wallpaper.packUrl", "");
// Whether the tasks drawer stays open from one new tab to the next.
pref("hune.newtab.tasks.open", false);
pref("hune.newtab.weather", false);
pref("hune.newtab.weather.city", "");
// New spaces get their own container (own cookies and sign-ins); the space
// dialog can pick another one or none (Thomas, 2026-12-03).
pref("hune.spaces.ownContainer", true);
// Videos and spaces (Thomas, 2026-12-05, bugs-coeur B7), both switches in
// Settings > Tabs. Switching space pauses the videos playing in the space
// left; music and picture-in-picture keep playing (hune-media).
pref("hune.media.pauseVideosOnSpaceSwitch", true);
// Switching tab leaves a video alone; on, Firefox moves a playing video to
// its floating player. Off, as in Firefox, until the user wants it.
pref("media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled", false);
// No floating picture-in-picture button over videos (Thomas, 2026-12-06,
// issue 57): it sat on top of every player. The player stays in the menu.
pref("media.videocontrols.picture-in-picture.video-toggle.enabled", false);
// Folding a tab folder puts its tabs to sleep (Thomas, 2026-12-03).
pref("hune.tabs.folderSleep", true);
// Cookie banners hidden on web pages (hune/chrome/theme/cookies.css): Firefox
// 161 has no cookie banner service left (Thomas, 2026-12-03).
pref("hune.cookies.hideBanners", true);
// Set by Hune once it has chosen strict tracking protection for the profile
// (Firefox recomputes the category from its own prefs at startup, so a
// default value alone ends up as "standard").
pref("hune.privacy.strictApplied", false);

// Glance: a link clicked with this modifier opens in a floating card over
// the page. "alt" (default), "ctrl-alt" or "off". Not Shift, which already
// opens links in a new window and is used for that.
pref("hune.glance.modifier", "alt");

// Menu items hidden in the page and tab menus (Settings > Menus): element
// ids, comma separated. By default the ones most people never use: e-mail
// a file, desktop background, send to device, the AI "smart" entries and
// the mini window; and the ones Hune does another way: containers (a space
// keeps its own), select all tabs, bookmark tab (the star).
pref("hune.menus.hidden", "context_reopenInContainer,context-openlinkinusercontext-menu,context_selectAllTabs,context_bookmarkTab,context-sendimage,context-sendvideo,context-sendaudio,context-setDesktopBackground,context-sendlinktodevice,context-sendpagetodevice,context-openlinksmartwindow,context-create-aitab,context_createAITab,context-use-mini-window,context-inspect-a11y,use-relay-mask,context_askChat,context_askChatSummarize");

// Space snapshots (right click the space's name): addresses and titles of a
// space's tabs, at most five per space, kept in the profile. JSON.
pref("hune.spaces.snapshots", "");

// Default browser reminder (hune/chrome/modules/HuneDefaultReminder.sys.mjs):
// one card on the 3rd launch when Hune is not the default. "enabled" false
// turns it off; "launches" and "done" are the module's own state.
pref("hune.defaultReminder.enabled", true);
pref("hune.defaultReminder.launches", 0);
pref("hune.defaultReminder.done", false);
