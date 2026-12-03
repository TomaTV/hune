// SPDX-License-Identifier: MPL-2.0
//
// Hune's updater (docs/releases.md). Firefox's updater is off and removed
// from the package: it only installs MAR files signed by Mozilla's or
// Floorp's keys.
//
// At every launch, once the first window is up and the browser is idle
// ("browser-idle-startup", hune.manifest), Hune reads the release manifest
// written by hune/release.ts (hune.update.manifest: the latest GitHub
// release), checks its Ed25519 signature with the key this build carries
// (HuneBuild.mjs, from hune/release-public-key.txt), and compares versions.
// When the release is newer, its Windows portable zip is downloaded into
// the profile (hune-update/) in the background and its size and SHA-256
// checked against the signed manifest. Only then the main menu button gets
// a dot and the main menu an entry, "Update ready, restart to update".
// The entry quits Hune and starts the install script (INSTALL_SCRIPT in
// HuneUpdateCore.mjs), which waits for Hune to exit, swaps the install
// folder and starts the new Hune.
//
// An install folder Hune cannot replace (an install for all users, in
// Program Files) gets nothing downloaded: the dot and an entry "Update
// available, download the installer" that opens the release page
// (hune.update.page).
//
// Nothing is offered without a valid signature and a matching file. A
// failure is written to the browser console ("[hune-update]") and shows
// nothing in the window. hune.update.enabled = false turns it all off.

import { PUBLIC_KEY, VERSION } from "resource://hune-modules/HuneBuild.mjs";
import {
  checkDownload,
  compareVersions,
  hex,
  INSTALL_SCRIPT,
  MANIFEST_MAX_BYTES,
  parseManifest,
  pickFile,
  safeScriptArgument,
  verifyManifest,
} from "resource://hune-modules/HuneUpdateCore.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AppConstants: "resource://gre/modules/AppConstants.sys.mjs",
});

const TAG = "[hune-update]";
const PREF_ENABLED = "hune.update.enabled";
const PREF_MANIFEST = "hune.update.manifest";
const PREF_PAGE = "hune.update.page";
const MENU_ITEM = "hune-appmenu-update";
const MENU_BUTTON = "PanelUI-menu-button";
const CHUNK = 4 * 1024 * 1024;

// English and French written; the others machine-drafted, to be reviewed
// (same rule as hune-theme/locale.ts).
const LABEL = {
  en: "Update ready, restart to update",
  fr: "Mise à jour prête, redémarrer pour l'installer",
  es: "Actualización lista, reinicia para actualizar",
  de: "Update bereit, zum Aktualisieren neu starten",
  it: "Aggiornamento pronto, riavvia per aggiornare",
  pt: "Atualização pronta, reinicie para atualizar",
  ru: "Обновление готово, перезапустите для установки",
  zh: "更新已就绪，重启以完成更新",
  ja: "アップデートの準備ができました。再起動して更新",
  ko: "업데이트 준비 완료, 다시 시작하여 업데이트",
  hi: "अपडेट तैयार है, अपडेट के लिए फिर से शुरू करें",
  ar: "التحديث جاهز، أعد التشغيل للتحديث",
};

// When the install folder cannot be replaced (see the top of this file).
const LABEL_AVAILABLE = {
  en: "Update available, download the installer",
  fr: "Mise à jour disponible, télécharger l'installeur",
  es: "Actualización disponible, descarga el instalador",
  de: "Update verfügbar, Installationsprogramm herunterladen",
  it: "Aggiornamento disponibile, scarica il programma di installazione",
  pt: "Atualização disponível, baixe o instalador",
  ru: "Доступно обновление, скачайте установщик",
  zh: "有可用更新，下载安装程序",
  ja: "アップデートがあります。インストーラーをダウンロード",
  ko: "업데이트가 있습니다. 설치 프로그램 다운로드",
  hi: "अपडेट उपलब्ध है, इंस्टॉलर डाउनलोड करें",
  ar: "يتوفر تحديث، نزّل المثبّت",
};

function label() {
  const lang = Services.locale.appLocaleAsBCP47.split("-")[0];
  const labels = state.status === "available" ? LABEL_AVAILABLE : LABEL;
  return labels[lang] ?? labels.en;
}

/** idle, checking, downloading, ready, available, failed */
const state = {
  status: "idle",
  version: "",
  zip: "",
  sha256: "",
  page: "",
};
let started = false;

function updateDir() {
  return PathUtils.join(PathUtils.profileDir, "hune-update");
}

function fail(message) {
  state.status = "failed";
  console.error(`${TAG} ${message}`);
}

/** https, or http on this computer only (tests). */
function allowedUrl(text) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(url.hostname));
  } catch {
    return false;
  }
}

async function fetchManifest(url) {
  const res = await fetch(url, { cache: "no-store", credentials: "omit" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MANIFEST_MAX_BYTES) {
    throw new Error("manifest too large");
  }
  return res.text();
}

/** Streams `url` into `target`, never more than the manifest's size. */
async function download(url, size, target) {
  const res = await fetch(url, { cache: "no-store", credentials: "omit" });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  await IOUtils.remove(target, { ignoreAbsent: true });
  const reader = res.body.getReader();
  let total = 0;
  let pending = [];
  let pendingBytes = 0;
  const flush = async () => {
    if (!pendingBytes) return;
    const buffer = new Uint8Array(pendingBytes);
    let offset = 0;
    for (const chunk of pending) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
    await IOUtils.write(target, buffer, { mode: "appendOrCreate" });
    pending = [];
    pendingBytes = 0;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > size) {
      await reader.cancel();
      throw new Error("larger than the signed manifest says");
    }
    pending.push(value);
    pendingBytes += value.length;
    if (pendingBytes >= CHUNK) await flush();
  }
  await flush();
}

/** Size and SHA-256 of a file on disk, read in chunks off the main thread. */
async function hashFile(path) {
  const hash = Cc["@mozilla.org/security/hash;1"].createInstance(
    Ci.nsICryptoHash,
  );
  hash.init(Ci.nsICryptoHash.SHA256);
  const { size } = await IOUtils.stat(path);
  for (let offset = 0; offset < size; offset += CHUNK) {
    const bytes = await IOUtils.read(path, {
      offset,
      maxBytes: Math.min(CHUNK, size - offset),
    });
    hash.update(bytes, bytes.length);
  }
  const binary = hash.finish(false);
  return {
    size,
    sha256: hex(Uint8Array.from(binary, (c) => c.charCodeAt(0))),
  };
}

/** What the install script wrote last time, in the console; then gone. */
async function reportLastInstall() {
  const file = PathUtils.join(updateDir(), "install.log");
  if (!(await IOUtils.exists(file))) return;
  const lines = (await IOUtils.readUTF8(file)).split(/\r?\n/).map((l) =>
    l.trim()
  ).filter(Boolean);
  const last = lines.at(-1) ?? "";
  if (last === "installed") {
    console.info(`${TAG} update installed: Hune ${VERSION}`);
  } else if (last.startsWith("failed")) {
    console.error(`${TAG} the last update was not installed: ${last}`);
  } else {
    console.error(`${TAG} the install script stopped before its end`);
  }
  await IOUtils.remove(file);
}

/**
 * Whether the install script could replace the install folder: it creates
 * `<folder>.update` next to it and renames the folder, so the folder that
 * holds it must be writable. Not true for Program Files without admin.
 */
async function installFolderReplaceable() {
  const exe = Services.dirsvc.get("XREExeF", Ci.nsIFile);
  const probe = `${exe.parent.path}.hune-write-test`;
  try {
    await IOUtils.makeDirectory(probe, { ignoreExisting: true });
    await IOUtils.remove(probe, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

function render(win) {
  const doc = win.document;
  const ready = state.status === "ready" || state.status === "available";
  doc.getElementById(MENU_BUTTON)?.toggleAttribute("hune-update", ready);
  let item = doc.getElementById(MENU_ITEM);
  if (!item && ready) {
    const body = doc.querySelector("#appMenu-mainView > .panel-subview-body");
    if (!body) return; // the menu is built when it first opens
    item = doc.createXULElement("toolbarbutton");
    item.id = MENU_ITEM;
    item.className = "subviewbutton";
    item.addEventListener("command", () => {
      if (state.status === "available") {
        win.openTrustedLinkIn(state.page, "tab");
        win.PanelUI?.hide();
      } else {
        HuneUpdate.restartToUpdate();
      }
    });
    body.prepend(item);
  }
  if (item) {
    item.setAttribute("label", label());
    item.hidden = !ready;
  }
}

function renderAll() {
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    render(win);
  }
}

function launchScript(script, args) {
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(script);
  const process = Cc["@mozilla.org/process/util;1"].createInstance(
    Ci.nsIProcess,
  );
  process.init(file);
  process.startHidden = true;
  process.noShell = true;
  process.runw(false, args, args.length);
}

export const HuneUpdate = {
  /** "browser-idle-startup" (hune.manifest): once per launch. */
  startup() {
    if (started) return;
    started = true;
    this.check().catch((e) => fail(`check failed: ${e}`));
  },

  /** "browser-window-delayed-startup" (hune.manifest): every window. */
  initWindow(win) {
    win.document.addEventListener("ViewShowing", (e) => {
      if (e.target?.id === "appMenu-mainView") render(win);
    }, true);
    render(win);
  },

  get state() {
    return { ...state };
  },

  async check() {
    if (!Services.prefs.getBoolPref(PREF_ENABLED, true)) {
      console.info(`${TAG} off (${PREF_ENABLED} = false)`);
      return;
    }
    if (lazy.AppConstants.platform !== "win") {
      console.info(`${TAG} automatic updates are for Windows only for now`);
      return;
    }
    if (!PUBLIC_KEY) {
      console.warn(`${TAG} this build carries no release key: no check`);
      return;
    }
    await reportLastInstall();
    const url = Services.prefs.getStringPref(PREF_MANIFEST, "");
    if (!allowedUrl(url)) {
      fail(`${PREF_MANIFEST} is not an https address: no check`);
      return;
    }
    state.status = "checking";
    let text;
    try {
      text = await fetchManifest(url);
    } catch (e) {
      fail(`could not read the release manifest ${url}: ${e.message ?? e}`);
      return;
    }
    let manifest;
    try {
      manifest = parseManifest(text);
    } catch (e) {
      fail(`release manifest refused: ${e.message ?? e}`);
      return;
    }
    if (
      !(await verifyManifest(manifest.body, manifest.signature, PUBLIC_KEY))
    ) {
      fail("release manifest refused: its signature is not this build's key");
      return;
    }
    const { body } = manifest;
    if (compareVersions(body.version, VERSION) <= 0) {
      console.info(`${TAG} Hune ${VERSION} is up to date (${body.version})`);
      await IOUtils.remove(updateDir(), {
        recursive: true,
        ignoreAbsent: true,
      });
      state.status = "idle";
      return;
    }
    if (!(await installFolderReplaceable())) {
      const page = Services.prefs.getStringPref(PREF_PAGE, "");
      if (!allowedUrl(page)) {
        fail(
          `${PREF_PAGE} is not an https address: Hune ${body.version} not offered`,
        );
        return;
      }
      Object.assign(state, {
        status: "available",
        version: body.version,
        page,
      });
      console.info(
        `${TAG} Hune ${body.version} is out; this install folder cannot be replaced (installed for all users?): nothing downloaded, the release page is offered`,
      );
      renderAll();
      return;
    }
    const file = pickFile(body, "windows");
    if (!file) {
      fail(`release ${body.version} has no Windows portable zip`);
      return;
    }
    const dir = updateDir();
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    const zip = PathUtils.join(dir, file.name);
    let reason = "not downloaded";
    if (await IOUtils.exists(zip)) {
      const h = await hashFile(zip);
      reason = checkDownload(file, h.size, h.sha256);
    }
    if (reason) {
      for (const child of await IOUtils.getChildren(dir)) {
        if (PathUtils.filename(child) !== "install.log") {
          await IOUtils.remove(child, { recursive: true });
        }
      }
      state.status = "downloading";
      const part = `${zip}.part`;
      try {
        await download(new URL(file.name, url).href, file.size, part);
        const h = await hashFile(part);
        reason = checkDownload(file, h.size, h.sha256);
      } catch (e) {
        reason = String(e.message ?? e);
      }
      if (reason) {
        await IOUtils.remove(part, { ignoreAbsent: true });
        fail(`download of ${file.name} refused: ${reason}`);
        return;
      }
      await IOUtils.move(part, zip);
    }
    await IOUtils.writeUTF8(PathUtils.join(dir, "hune-release.json"), text);
    Object.assign(state, {
      status: "ready",
      version: body.version,
      zip,
      sha256: file.sha256,
    });
    console.info(`${TAG} Hune ${body.version} downloaded and checked`);
    renderAll();
  },

  /** The menu entry: quit, and let the install script do the rest. */
  async restartToUpdate() {
    if (state.status !== "ready") return;
    const exe = Services.dirsvc.get("XREExeF", Ci.nsIFile);
    if (exe.leafName.toLowerCase() !== "hune.exe") {
      fail(`not started from hune.exe (${exe.leafName}): not installed`);
      return;
    }
    const dir = updateDir();
    const script = PathUtils.join(dir, "hune-update.cmd");
    const args = [
      String(Services.appinfo.processID),
      exe.parent.path,
      state.zip,
      state.sha256,
      PathUtils.profileDir,
      PathUtils.join(dir, "install.log"),
      state.version,
    ];
    if (!args.every(safeScriptArgument)) {
      fail("a folder name holds % or a quote: install the update by hand");
      return;
    }
    await IOUtils.writeUTF8(script, INSTALL_SCRIPT);
    // The script starts only once the quit is certain: a quit cancelled
    // by a page ("Leave page?") leaves everything as it was.
    const observer = {
      observe() {
        Services.obs.removeObserver(observer, "quit-application-granted");
        try {
          launchScript(script, args);
        } catch (e) {
          console.error(`${TAG} could not start the install script: ${e}`);
        }
      },
    };
    Services.obs.addObserver(observer, "quit-application-granted");
    const cancel = Cc["@mozilla.org/supports-PRBool;1"].createInstance(
      Ci.nsISupportsPRBool,
    );
    Services.obs.notifyObservers(cancel, "quit-application-requested");
    if (cancel.data) {
      Services.obs.removeObserver(observer, "quit-application-granted");
      return;
    }
    Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
    if (!Services.startup.shuttingDown) {
      Services.obs.removeObserver(observer, "quit-application-granted");
    }
  },
};
