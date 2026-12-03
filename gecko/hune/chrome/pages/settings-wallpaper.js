// SPDX-License-Identifier: MPL-2.0
//
// Settings > Wallpaper: what the new tab page shows behind its content.
// Five modes (Hune's deserts, a plain colour, a gradient, the photo
// collection, the user's own image), each writing the prefs that
// newtab.js reads and watches, so an open new tab changes at once.
// The photo collection stays greyed out while the pack is empty
// (hune/chrome/modules/HuneWallpaper.sys.mjs). Runs with the system
// principal, in about:settings.

"use strict";

(() => {
  const t = globalThis.HuneI18n?.t ?? ((s) => s);
  const prefs = Services.prefs;
  const wp = ChromeUtils.importESModule(
    "resource://hune-modules/HuneWallpaper.sys.mjs",
  );

  const MODES = [
    ["dunes", "Hune deserts", "deserts"],
    ["colour", "Plain colour", "colour"],
    ["gradient", "Gradient", "gradient"],
    ["photos", "Photo collection", "photos"],
    ["custom", "Your image", "image"],
  ];
  const COLOUR_NAMES = {
    base: "Base",
    sand: "Sand",
    honey: "Honey",
    rose: "Rose",
    sage: "Sage",
  };
  const GRADIENT_NAMES = {
    dusk: "Dusk",
    dunes: "Dunes",
    honey: "Honey",
    rose: "Rose",
    sage: "Sage",
  };

  const IMAGE_FILE = "hune-newtab-background";
  // Bumped when a new picture is chosen, so every open new tab reloads it.
  const IMAGE_VERSION = "hune.newtab.background.version";
  const IMAGE_MAX_SIDE = 2560;
  const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
  const imagePath = () => PathUtils.join(PathUtils.profileDir, IMAGE_FILE);

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  function tile(label, swatchClass, onClick) {
    const b = el("button", "wp-tile");
    b.type = "button";
    b.setAttribute("role", "radio");
    const swatch = el("span", "wp-swatch " + swatchClass);
    b.append(swatch, el("span", "", label));
    b.addEventListener("click", onClick);
    return { b, swatch };
  }

  function toDataUrl(bytes) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(new Blob([bytes], { type: "image/webp" }));
    });
  }

  function mount(host) {
    const root = el("div", "wp");
    host.append(root);

    let hasImage = false;
    const selected = () => {
      const kind = prefs.getStringPref(wp.PREFS.background, "dunes");
      return kind === "plain" ? "colour" : kind;
    };
    const picker = el("input");
    picker.type = "file";
    picker.hidden = true;
    picker.accept = "image/png,image/jpeg,image/webp,image/avif,image/gif";

    const modes = el("div", "wp-modes");
    modes.setAttribute("role", "radiogroup");
    modes.setAttribute("aria-label", t("Wallpaper"));
    const modeTiles = new Map();
    for (const [mode, label, swatchClass] of MODES) {
      const made = tile(t(label), swatchClass, () => {
        if (mode === "custom" && (!hasImage || selected() === "custom")) {
          picker.click();
          return;
        }
        prefs.setStringPref(wp.PREFS.background, mode);
      });
      modeTiles.set(mode, made);
      modes.append(made.b);
    }
    const note = el("p", "wp-note");
    root.append(modes, note);

    // Colour: the tokens, then any colour.
    const colourBox = el("div", "wp-detail");
    const colourTiles = el("div", "wp-tiles");
    colourTiles.setAttribute("role", "radiogroup");
    colourTiles.setAttribute("aria-label", t("Plain colour"));
    const colourMap = new Map();
    for (const token of wp.COLOURS) {
      const made = tile(t(COLOUR_NAMES[token]), "", () => {
        prefs.setStringPref(wp.PREFS.colour, token);
      });
      made.swatch.style.background = `var(--wp-${token})`;
      colourMap.set(token, made.b);
      colourTiles.append(made.b);
    }
    const free = el("label", "wp-tile");
    const freeInput = el("input", "wp-colour-input");
    freeInput.type = "color";
    freeInput.value = "#f0c060";
    freeInput.addEventListener("input", () => {
      prefs.setStringPref(wp.PREFS.colour, freeInput.value);
    });
    free.append(freeInput, el("span", "", t("Other colour")));
    colourTiles.append(free);
    colourBox.append(colourTiles);

    // Gradient.
    const gradientBox = el("div", "wp-detail");
    const gradientTiles = el("div", "wp-tiles");
    gradientTiles.setAttribute("role", "radiogroup");
    gradientTiles.setAttribute("aria-label", t("Gradient"));
    const gradientMap = new Map();
    for (const name of wp.GRADIENTS) {
      const made = tile(t(GRADIENT_NAMES[name]), "", () => {
        prefs.setStringPref(wp.PREFS.gradient, name);
      });
      made.swatch.style.background = `var(--wp-g-${name})`;
      gradientMap.set(name, made.b);
      gradientTiles.append(made.b);
    }
    gradientBox.append(gradientTiles);

    // The user's own image.
    const imageBox = el("div", "wp-detail");
    const imageRow = el("div", "wp-row");
    const imageButton = el("button", "action", t("Choose an image…"));
    imageButton.type = "button";
    const imageNote = el("p", "wp-note", t("Your image stays on this device."));
    imageRow.append(imageButton, imageNote);
    imageBox.append(imageRow, picker);
    imageButton.addEventListener("click", () => picker.click());

    root.append(colourBox, gradientBox, imageBox);

    async function readImage() {
      try {
        const bytes = await IOUtils.read(imagePath());
        const url = await toDataUrl(bytes);
        modeTiles.get("custom").swatch.style.backgroundImage = `url("${url}")`;
        hasImage = true;
      } catch (_) {
        modeTiles.get("custom").swatch.style.backgroundImage = "";
        hasImage = false;
      }
      imageNote.textContent = t(
        hasImage
          ? "Your image stays on this device. Choose it again to change it."
          : "Your image stays on this device.",
      );
    }

    picker.addEventListener("change", async () => {
      const picked = picker.files?.[0];
      picker.value = "";
      if (!picked) return;
      if (picked.size > IMAGE_MAX_BYTES || !/^image\//.test(picked.type)) {
        imageNote.textContent = t("Pick an image under 20 MB.");
        return;
      }
      let bytes;
      try {
        // Decoded once here and kept at screen size, so each new tab loads a
        // small picture; a file that is not a picture stops here.
        const bitmap = await createImageBitmap(picked);
        const scale = Math.min(
          1,
          IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height),
        );
        const canvas = new OffscreenCanvas(
          Math.max(1, Math.round(bitmap.width * scale)),
          Math.max(1, Math.round(bitmap.height * scale)),
        );
        canvas.getContext("2d").drawImage(
          bitmap,
          0,
          0,
          canvas.width,
          canvas.height,
        );
        bitmap.close();
        const blob = await canvas.convertToBlob({
          type: "image/webp",
          quality: 0.88,
        });
        bytes = new Uint8Array(await blob.arrayBuffer());
      } catch (_) {
        imageNote.textContent = t("This file could not be read.");
        return;
      }
      try {
        await IOUtils.write(imagePath(), bytes);
        prefs.setStringPref(wp.PREFS.background, "custom");
        prefs.setIntPref(IMAGE_VERSION, prefs.getIntPref(IMAGE_VERSION, 0) + 1);
        await readImage();
      } catch (e) {
        console.error("[HuneWallpaperSettings] image", e);
        imageNote.textContent = t("This file could not be read.");
      }
    });

    let pack = { state: "empty", photos: [] };
    function paint() {
      const mode = selected();
      for (const [name, made] of modeTiles) {
        made.b.setAttribute("aria-checked", String(name === mode));
      }
      modeTiles.get("photos").b.disabled = pack.state !== "ok";

      const colour = wp.readColour(
        prefs.getStringPref(wp.PREFS.colour, "base"),
      );
      for (const [token, b] of colourMap) {
        b.setAttribute("aria-checked", String(colour.token === token));
      }
      if (colour.hex) freeInput.value = colour.hex;
      freeInput.setAttribute("aria-checked", String(!!colour.hex));
      const gradient = wp.readGradient(
        prefs.getStringPref(wp.PREFS.gradient, "dusk"),
      );
      for (const [name, b] of gradientMap) {
        b.setAttribute("aria-checked", String(name === gradient));
      }
      colourBox.hidden = mode !== "colour";
      gradientBox.hidden = mode !== "gradient";
      imageBox.hidden = mode !== "custom";

      const failure = prefs.getStringPref(wp.PREFS.packError, "");
      let text = "";
      if (pack.state === "ok") {
        text = t("A new photo is picked each time Hune starts.");
      } else if (pack.state === "error") {
        text = t("The photo pack could not be read.") + " " + pack.error;
      } else {
        text = t(
          "No photos yet. The photo collection stays off until a photo pack is on this device.",
        );
      }
      if (failure) {
        text += " " + t("The last photo pack update failed.") + " " + failure;
      }
      note.textContent = text;
      note.classList.toggle("warn", pack.state !== "ok");
      note.hidden = mode !== "photos" && pack.state === "ok" && !failure;
    }

    async function refresh() {
      try {
        pack = await wp.loadPack();
      } catch (e) {
        console.error("[HuneWallpaperSettings] pack", e);
        pack = { state: "error", photos: [], error: String(e.message ?? e) };
      }
      paint();
    }

    const watched = [
      wp.PREFS.background,
      wp.PREFS.colour,
      wp.PREFS.gradient,
      wp.PREFS.packUpdated,
      wp.PREFS.packError,
    ];
    const observer = {
      observe: (_s, _t, name) => {
        if (name === wp.PREFS.packUpdated) refresh();
        else paint();
      },
    };
    for (const n of watched) prefs.addObserver(n, observer);
    addEventListener("unload", () => {
      for (const n of watched) prefs.removeObserver(n, observer);
    });

    paint();
    readImage();
    refresh();
    // Settings is a good moment to look for a pack when one is due.
    wp.maybeRefreshPack();
  }

  globalThis.HuneWallpaperSettings = { mount };
})();
