/* -*- indent-tabs-mode: nil; js-indent-level: 2 -*-
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { modalSize } from "../data/data";
import { launchDevPorts } from "#modules/common/dev-port-offset.ts";

/** Launch-local dev port resolver (FDH Gate 2 task 2-B). */
const launchDevPort = launchDevPorts();

export function ModalBrowser() {
  // Production loads a chrome:// page, which runs in the parent process: a
  // remote browser would first start a web content process for about:blank
  // and drop it, and that throwaway process kept Gecko from ever writing
  // its script cache (ScriptPreloader waits for the first web process's
  // scripts). Only the dev server's http:// page needs a remote browser.
  // In production this browser runs in the parent process: it must never
  // load or link to web content.
  return (
    <xul:browser
      id="modal-child-browser"
      type="content"
      remote={import.meta.env.DEV ? "true" : undefined}
      maychangeremoteness={import.meta.env.DEV ? "true" : undefined}
      messagemanagergroup="browsers"
      src={import.meta.env.DEV
        ? launchDevPort.httpOrigin("modalChild", "/")
        : "chrome://noraneko-modal-child/content/index.html"}
      flex="1"
      style={{
        "width": modalSize().width ? `${modalSize().width}px` : "800px",
        "height": modalSize().height ? `${modalSize().height}px` : "600px",
        "max-width": modalSize().maxWidth
          ? `${modalSize().maxWidth}px`
          : "none",
        "max-height": modalSize().maxHeight
          ? `${modalSize().maxHeight}px`
          : "calc(100vh - 32px)",
        "position": "fixed",
        "top": "50%",
        "transform": "translateY(-50%)",
        "border-radius": "10px",
      }}
    />
  );
}
