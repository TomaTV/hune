/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Split view, Hune's part. Floorp's split view does the splitting (up to
// four panes, layouts, dropping a tab on the page with a preview of where
// it goes, dragging panes to reorder, the tab menu). Hune adds two buttons
// on the pane of the selected tab:
// - Fill: that pane takes the whole split, the others wait; again to go back.
// - Take out: the tab leaves the split and stays open as a plain tab.

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { onCleanup } from "solid-js";
import { remainingPanes } from "./panes.ts";
import {
  ACTIVE_PANE_ATTR,
  MAX_PANE_ATTR,
  MAXIMIZED_ATTR,
  TOOLS_CLASS,
} from "./types.ts";
import { tr } from "../hune-theme/locale.ts";

const HTML = "http://www.w3.org/1999/xhtml";

type Tab = XULElement & { linkedPanel: string; selected: boolean };

interface SplitView {
  tabs: Tab[];
  unsplitTabs(): void;
}

interface BrowserWindow {
  gBrowser?: {
    selectedTab: Tab;
    activeSplitView?: SplitView | null;
    tabContainer: EventTarget;
    addTabSplitView(tabs: Tab[]): unknown;
  };
}

@noraComponent(import.meta.hot)
export default class HuneSplit extends NoraComponentBase {
  init(): void {
    const win = globalThis as unknown as BrowserWindow & Window;
    const gb = win.gBrowser;
    const panels = document.getElementById("tabbrowser-tabpanels");
    if (!gb || !panels) return;

    const tabOf = (panel: Element): Tab | undefined =>
      gb.activeSplitView?.tabs.find((t) => t.linkedPanel === panel.id);

    const restore = () => {
      panels.removeAttribute(MAXIMIZED_ATTR);
      for (const p of panels.querySelectorAll(`[${MAX_PANE_ATTR}]`)) {
        p.removeAttribute(MAX_PANE_ATTR);
      }
    };

    const fill = (panel: Element) => {
      if (panel.hasAttribute(MAX_PANE_ATTR)) return restore();
      restore();
      panel.setAttribute(MAX_PANE_ATTR, "true");
      panels.setAttribute(MAXIMIZED_ATTR, "true");
      update();
    };

    const takeOut = (panel: Element) => {
      const split = gb.activeSplitView;
      const tab = tabOf(panel);
      if (!split || !tab) return;
      restore();
      const rest = remainingPanes(split.tabs, tab);
      try {
        split.unsplitTabs();
        if (rest.length) {
          gb.addTabSplitView(rest);
          gb.selectedTab = rest[0];
        }
      } catch (e) {
        console.error("[HuneSplit] take out", e);
      }
    };

    const button = (
      kind: string,
      onClick: (panel: Element) => void,
    ): HTMLButtonElement => {
      const b = document.createElementNS(HTML, "button") as HTMLButtonElement;
      b.className = `hune-pane-${kind}`;
      b.addEventListener("mousedown", (e) => e.stopPropagation());
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const panel = b.closest(".split-view-panel");
        if (panel) onClick(panel);
      });
      return b;
    };

    const tools = (): HTMLElement => {
      const box = document.createElementNS(HTML, "div") as HTMLElement;
      box.className = TOOLS_CLASS;
      box.append(button("fill", fill), button("out", takeOut));
      return box;
    };

    const label = (box: Element, filled: boolean) => {
      const [f, o] = box.children;
      const fillText = filled ? tr("Back to the split") : tr("Fill the split");
      f.setAttribute("title", fillText);
      f.setAttribute("aria-label", fillText);
      f.toggleAttribute("aria-pressed", filled);
      o.setAttribute("title", tr("Take out of the split"));
      o.setAttribute("aria-label", tr("Take out of the split"));
    };

    let queued = false;
    function update(): void {
      queued = false;
      const split = gb?.activeSplitView;
      const ids = new Set(split?.tabs.map((t) => t.linkedPanel) ?? []);
      if (!split) restore();
      for (const panel of panels!.children) {
        const inSplit = ids.has(panel.id);
        let box = panel.querySelector(`:scope > .${TOOLS_CLASS}`);
        if (!inSplit) {
          box?.remove();
          panel.removeAttribute(ACTIVE_PANE_ATTR);
          panel.removeAttribute(MAX_PANE_ATTR);
          continue;
        }
        if (!box) {
          box = tools();
          panel.append(box);
        }
        label(box, panel.hasAttribute(MAX_PANE_ATTR));
        panel.toggleAttribute(
          ACTIVE_PANE_ATTR,
          panel.id === gb?.selectedTab.linkedPanel,
        );
      }
    }
    const schedule = () => {
      if (queued) return;
      queued = true;
      win.requestAnimationFrame(update);
    };

    const observer = new MutationObserver(schedule);
    observer.observe(panels, {
      childList: true,
      attributes: true,
      attributeFilter: ["class", "data-floorp-split"],
    });
    gb.tabContainer.addEventListener("TabSelect", schedule);
    schedule();

    onCleanup(() => {
      observer.disconnect();
      gb.tabContainer.removeEventListener("TabSelect", schedule);
      restore();
      for (const box of panels.querySelectorAll(`.${TOOLS_CLASS}`)) {
        box.remove();
      }
    });
  }
}
