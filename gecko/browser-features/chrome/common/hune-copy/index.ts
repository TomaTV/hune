/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A copy button in the address field, next to the star: one click copies
// the page's address as it is. When the address carries tracking
// parameters (utm_, fbclid…), the note that confirms the copy offers
// "Without tracking", which copies it again cleaned by Firefox's own list
// (the same as its "Copy Clean Link"); what is behind the address is kept
// unless asked.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { cleanerVersion, isCopyable } from "./link.ts";
import { COPY_BUTTON_ID, TOAST_ID, TOAST_MS } from "./types.ts";
import { tr } from "../hune-theme/locale.ts";

const XHTML = "http://www.w3.org/1999/xhtml";

interface BrowserWindow {
  gBrowser?: {
    currentURI?: nsIURI;
    tabContainer: EventTarget;
    addProgressListener(l: unknown): void;
    removeProgressListener(l: unknown): void;
  };
}

function copy(text: string): void {
  const helper = Cc["@mozilla.org/widget/clipboardhelper;1"].getService(
    Ci.nsIClipboardHelper,
  );
  helper.copyString(text);
}

function stripped(uri: nsIURI): string | null {
  try {
    const stripper = Cc["@mozilla.org/url-query-string-stripper;1"]
      .getService(Ci.nsIURLQueryStringStripper);
    return stripper.stripForCopyOrShare(uri)?.displaySpec ?? null;
  } catch (_) {
    return null;
  }
}

@noraComponent(import.meta.hot)
export default class HuneCopy extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow & Window;
    const doc = document;

    const button = doc.createXULElement("hbox");
    button.id = COPY_BUTTON_ID;
    button.className = "urlbar-page-action";
    button.setAttribute("role", "button");
    button.setAttribute("tooltiptext", tr("Copy the address"));
    const image = doc.createXULElement("image");
    image.className = "urlbar-icon";
    button.append(image);
    const star = doc.getElementById("star-button-box");
    if (star) star.before(button);
    else doc.getElementById("page-action-buttons")?.append(button);

    const toast = doc.createElementNS(XHTML, "div") as HTMLDivElement;
    toast.id = TOAST_ID;
    toast.hidden = true;
    toast.setAttribute("role", "status");
    const text = doc.createElementNS(XHTML, "span");
    const clean = doc.createElementNS(XHTML, "button") as HTMLButtonElement;
    clean.type = "button";
    clean.textContent = tr("Without tracking");
    toast.append(text, clean);
    doc.body?.append(toast);

    let timer = 0;
    let cleaned: string | null = null;
    const say = (message: string, offer: string | null) => {
      text.textContent = message;
      cleaned = offer;
      clean.hidden = !offer;
      const field = doc.getElementById("urlbar")?.getBoundingClientRect();
      if (field) {
        toast.style.left = `${field.right - 8}px`;
        toast.style.top = `${field.bottom + 8}px`;
      }
      toast.hidden = false;
      win.clearTimeout(timer);
      timer = win.setTimeout(() => (toast.hidden = true), TOAST_MS);
    };

    const onCopy = (e: Event) => {
      if (e.type === "mousedown" && (e as MouseEvent).button !== 0) return;
      if (e.type === "keypress") {
        const k = (e as KeyboardEvent).key;
        if (k !== "Enter" && k !== " ") return;
      }
      const current = win.gBrowser?.currentURI;
      if (!current || !isCopyable(current.spec)) return;
      // Without a user name and password written in the address
      // (https://user:secret@host), which the address bar hides too.
      const uri = Services.io.createExposableURI(current);
      e.preventDefault();
      e.stopPropagation();
      copy(uri.displaySpec);
      say(tr("Address copied"), cleanerVersion(uri.displaySpec, stripped(uri)));
    };
    button.addEventListener("mousedown", onCopy);
    button.addEventListener("keypress", onCopy);
    clean.addEventListener("click", () => {
      if (!cleaned) return;
      copy(cleaned);
      say(tr("Copied without tracking"), null);
    });

    // Nothing to copy on an empty tab: the button hides.
    const update = () => {
      button.hidden = !isCopyable(win.gBrowser?.currentURI?.spec ?? "");
    };
    const progress = {
      onLocationChange: update,
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener"]),
    };
    win.gBrowser?.addProgressListener(progress);
    win.gBrowser?.tabContainer.addEventListener("TabSelect", update);
    update();

    onCleanup(() => {
      win.gBrowser?.removeProgressListener(progress);
      win.gBrowser?.tabContainer.removeEventListener("TabSelect", update);
      button.remove();
      toast.remove();
    });
  }
}
