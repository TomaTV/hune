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
// checked against the signed manifest.
//
// With an update server (hune.update.baseUrl set), Hune downloads only what
// changed: the manifest lists, with its SHA-256, a per-file list of the
// release (path, size, SHA-256, compressed size of every file). Hune
// compares it with the files of its install folder, downloads each changed
// file on its own (gzip, files/<sha256>.gz), checks its size and SHA-256
// and stages it in hune-update/files/; the install script then replaces
// those files only. The full zip is the fallback when too much changed
// (a runtime update). Only then the main menu button gets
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
  allowedUrl,
  changesText,
  checkDownload,
  compareVersions,
  hex,
  INDEX_MAX_BYTES,
  INSTALL_SCRIPT,
  MANIFEST_MAX_BYTES,
  parseIndex,
  parseManifest,
  pickFile,
  pickIndex,
  planUpdate,
  safeScriptArgument,
  updateUrls,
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
const PREF_BASE = "hune.update.baseUrl";
const PARALLEL = 4;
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
  /** "zip": the full zip; "files": only changed files, staged */
  mode: "zip",
  version: "",
  zip: "",
  sha256: "",
  page: "",
  /** files mode: the staging folder and the SHA-256 of its changes.txt */
  stage: "",
  /** files mode: what was planned, for the console and tests */
  changed: 0,
  removed: 0,
  bytes: 0,
};
let started = false;

function updateDir() {
  return PathUtils.join(PathUtils.profileDir, "hune-update");
}

function installDir() {
  return Services.dirsvc.get("XREExeF", Ci.nsIFile).parent.path;
}

function fail(message) {
  state.status = "failed";
  console.error(`${TAG} ${message}`);
}

/** Everything in hune-update/ but the install script's last report. */
async function clearDownloads(dir) {
  if (!(await IOUtils.exists(dir))) return;
  for (const child of await IOUtils.getChildren(dir)) {
    if (PathUtils.filename(child) !== "install.log") {
      await IOUtils.remove(child, { recursive: true });
    }
  }
}

async function sha256Hex(bytes) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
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

/**
 * Streams `url` (gzip) into `target`, unpacking it on the way: never more
 * than `compressed` bytes read nor `size` bytes written (a file larger
 * than the signed list says is cut off at once). Returns the size and
 * SHA-256 of what was written.
 */
async function downloadGzip(url, compressed, size, target) {
  const res = await fetch(url, { cache: "no-store", credentials: "omit" });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  let received = 0;
  const limit = new TransformStream({
    transform(chunk, controller) {
      received += chunk.length;
      if (received > compressed) {
        controller.error(new Error("larger than the signed list says"));
      } else {
        controller.enqueue(chunk);
      }
    },
  });
  const reader = res.body.pipeThrough(limit)
    .pipeThrough(new DecompressionStream("gzip")).getReader();
  const hash = Cc["@mozilla.org/security/hash;1"].createInstance(
    Ci.nsICryptoHash,
  );
  hash.init(Ci.nsICryptoHash.SHA256);
  await IOUtils.write(target, new Uint8Array(0));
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
    await IOUtils.write(target, buffer, { mode: "append" });
    pending = [];
    pendingBytes = 0;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > size) {
      await reader.cancel();
      throw new Error("unpacks larger than the signed list says");
    }
    hash.update(value, value.length);
    pending.push(value);
    pendingBytes += value.length;
    if (pendingBytes >= CHUNK) await flush();
  }
  await flush();
  const binary = hash.finish(false);
  return {
    size: total,
    sha256: hex(Uint8Array.from(binary, (c) => c.charCodeAt(0))),
  };
}

/** The per-file list: downloaded in memory, checked, unpacked, parsed. */
async function fetchIndex(url, file, version) {
  const res = await fetch(url, { cache: "no-store", credentials: "omit" });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > file.size) {
      await reader.cancel();
      throw new Error("larger than the signed manifest says");
    }
    chunks.push(value);
  }
  const gz = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    gz.set(chunk, offset);
    offset += chunk.length;
  }
  const reason = checkDownload(file, total, await sha256Hex(gz));
  if (reason) throw new Error(reason);
  const text = new TextDecoder().decode(
    await new Response(
      new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
  if (text.length > INDEX_MAX_BYTES) throw new Error("too large");
  return parseIndex(text, version);
}

/** Every file of the install folder: lowercase relative path → path, size. */
async function listInstalled(root) {
  const out = new Map();
  const walk = async (dir, prefix) => {
    for (const child of await IOUtils.getChildren(dir)) {
      const rel = `${prefix}${PathUtils.filename(child)}`;
      const info = await IOUtils.stat(child);
      if (info.type === "directory") await walk(child, `${rel}/`);
      else out.set(rel.toLowerCase(), { path: rel, size: info.size });
    }
  };
  await walk(root, "");
  return out;
}

/** Runs `fn` on every item, `n` at a time; the first error stops it. */
async function eachParallel(items, n, fn) {
  let next = 0;
  let error = null;
  const worker = async () => {
    while (!error && next < items.length) {
      try {
        await fn(items[next++]);
      } catch (e) {
        error ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  if (error) throw error;
}

/**
 * The staged files of changes.txt still have their size and SHA-256.
 * Returns the reason they do not, or "".
 */
async function checkStaged(stage) {
  const lines = (await IOUtils.readUTF8(PathUtils.join(stage, "changes.txt")))
    .split("\r\n").filter(Boolean);
  for (const line of lines) {
    const [op, sha256, size] = line.split(" ");
    if (op !== "put") continue;
    const file = PathUtils.join(stage, sha256);
    if (!(await IOUtils.exists(file))) return `${sha256} missing`;
    const h = await hashFile(file);
    const reason = checkDownload(
      { name: sha256, size: Number(size), sha256 },
      h.size,
      h.sha256,
    );
    if (reason) return `${sha256}: ${reason}`;
  }
  return "";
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
    const urls = updateUrls(
      Services.prefs.getStringPref(PREF_BASE, ""),
      Services.prefs.getStringPref(PREF_MANIFEST, ""),
    );
    if (!urls) {
      fail(
        `${PREF_BASE} or ${PREF_MANIFEST} is not an https address: no check`,
      );
      return;
    }
    const url = urls.manifest;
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
    // A zip already downloaded and checked is used as is; otherwise, with
    // an update server, only the changed files when that is smaller.
    const index = urls.files ? pickIndex(body, "windows") : null;
    if (reason && index) {
      let staged;
      try {
        staged = await this.stageFiles(body, text, index, file, urls);
      } catch (e) {
        await clearDownloads(dir);
        fail(`update ${body.version} refused: ${e.message ?? e}`);
        return;
      }
      if (staged) {
        renderAll();
        return;
      }
    }
    Object.assign(state, { mode: "zip", stage: "" });
    if (reason) {
      await clearDownloads(dir);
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

  /**
   * Files mode: stages only the files that differ from the install folder.
   * Returns true when staged (state "ready"), false when the full zip is
   * the better download (plan "zip"); throws when something does not match
   * the signed manifest or a download fails.
   */
  async stageFiles(body, text, index, zipFile, urls) {
    const dir = updateDir();
    const stage = PathUtils.join(dir, "files");
    const ready = (listSha, plan) => {
      Object.assign(state, {
        status: "ready",
        mode: "files",
        version: body.version,
        stage,
        sha256: listSha,
        zip: "",
        changed: plan.changed,
        removed: plan.removed,
        bytes: plan.bytes,
      });
      console.info(
        `${TAG} Hune ${body.version}: ${plan.changed} changed file(s) downloaded and checked (${plan.bytes} bytes), ${plan.removed} to remove`,
      );
      return true;
    };
    // Staged by an earlier launch for this same manifest: check, reuse.
    const list = PathUtils.join(stage, "changes.txt");
    const kept = PathUtils.join(stage, "hune-release.json");
    if (
      (await IOUtils.exists(list)) && (await IOUtils.exists(kept)) &&
      (await IOUtils.readUTF8(kept)) === text &&
      !(await checkStaged(stage))
    ) {
      const lines = (await IOUtils.readUTF8(list)).split("\r\n");
      return ready(await sha256Hex(await IOUtils.read(list)), {
        changed: lines.filter((l) => l.startsWith("put ")).length,
        removed: lines.filter((l) => l.startsWith("del ")).length,
        bytes: 0,
      });
    }
    await IOUtils.remove(stage, { recursive: true, ignoreAbsent: true });
    state.status = "downloading";
    const files = await fetchIndex(
      new URL(index.name, urls.manifest).href,
      index,
      body.version,
    );
    const root = installDir();
    const installed = await listInstalled(root);
    for (const f of files.files) {
      const have = installed.get(f.path.toLowerCase());
      if (!have || have.size !== f.size) continue;
      try {
        have.sha256 = (await hashFile(
          PathUtils.join(root, ...have.path.split("/")),
        )).sha256;
      } catch {
        // unreadable: downloaded again
      }
    }
    const plan = planUpdate(files, installed, zipFile.size);
    if (plan.mode === "zip") {
      console.info(`${TAG} Hune ${body.version}: full zip (${plan.reason})`);
      return false;
    }
    await clearDownloads(dir);
    await IOUtils.makeDirectory(stage);
    const unique = [...new Map(plan.put.map((f) => [f.sha256, f])).values()];
    await eachParallel(unique, PARALLEL, async (f) => {
      const target = PathUtils.join(stage, f.sha256);
      let reason;
      try {
        const h = await downloadGzip(
          `${urls.files}${f.sha256}.gz`,
          f.compressed,
          f.size,
          target,
        );
        reason = checkDownload(
          { name: f.path, size: f.size, sha256: f.sha256 },
          h.size,
          h.sha256,
        );
      } catch (e) {
        reason = String(e.message ?? e);
      }
      if (reason) throw new Error(`${f.path}: ${reason}`);
    });
    const listText = changesText(plan);
    await IOUtils.writeUTF8(list, listText);
    await IOUtils.writeUTF8(kept, text);
    return ready(await sha256Hex(new TextEncoder().encode(listText)), {
      changed: plan.put.length,
      removed: plan.remove.length,
      bytes: plan.bytes,
    });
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
    if (state.mode === "files") {
      // Each staged file is hashed again right before the swap.
      const reason = await checkStaged(state.stage);
      if (reason) {
        await clearDownloads(dir);
        fail(`staged update refused: ${reason}`);
        renderAll();
        return;
      }
    }
    const script = PathUtils.join(dir, "hune-update.cmd");
    const args = [
      String(Services.appinfo.processID),
      exe.parent.path,
      state.mode === "files" ? state.stage : state.zip,
      state.sha256,
      PathUtils.profileDir,
      PathUtils.join(dir, "install.log"),
      state.version,
      state.mode,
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
