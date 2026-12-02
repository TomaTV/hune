/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The spaces switcher at the bottom left of the tab sidebar (G6), as in the
// Servo prototype: the current space's name and one dot per space. Spaces
// are Floorp's workspaces; this only draws a Hune control on top of them.
//   click a dot: switch to that space
//   click the name: next space    right click the name: rename, icon, container
//   "+": new space
//   mouse wheel over the switcher: previous / next space

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { createEffect, createRoot, onCleanup } from "solid-js";
import Workspaces from "../workspaces/index.ts";
import {
  selectedWorkspaceID,
  workspacesDataStore,
} from "../workspaces/data/data.ts";
import { enabled } from "../workspaces/data/config.ts";

const SWITCHER_ID = "hune-spaces";

interface SpaceView {
  id: string;
  name: string;
  selected: boolean;
}

function spaces(): SpaceView[] {
  const current = selectedWorkspaceID();
  const result: SpaceView[] = [];
  const data = workspacesDataStore.data as unknown as Map<
    string,
    { name: string }
  >;
  for (const id of workspacesDataStore.order) {
    const ws = data.get(id);
    if (ws) result.push({ id, name: ws.name, selected: id === current });
  }
  return result;
}

@noraComponent(import.meta.hot)
export default class HuneSpaces extends NoraComponentBase {
  init(): void {
    const container = document.getElementById("sidebar-container");
    if (!container) return;

    const root = document.createElement("div");
    root.id = SWITCHER_ID;
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", "Spaces");
    const name = document.createElement("button");
    name.className = "hune-spaces-name";
    const dots = document.createElement("div");
    dots.className = "hune-spaces-dots";
    const add = document.createElement("button");
    add.className = "hune-spaces-add";
    add.title = "New space";
    add.setAttribute("aria-label", "New space");
    add.textContent = "+";
    add.addEventListener("click", () => {
      const service = ctx();
      if (!service) return;
      const id = service.createNoNameWorkspace();
      service.changeWorkspace(id);
      void service.manageWorkspaceFromDialog(id);
    });
    root.append(name, dots, add);
    container.append(root);

    const ctx = () => Workspaces.getCtx(window);
    name.addEventListener("click", () => ctx()?.changeWorkspaceToNext());
    name.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      // Floorp's dialog: rename, icon, container of the current space.
      void ctx()?.manageWorkspaceFromDialog();
    });
    root.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.deltaY > 0) ctx()?.changeWorkspaceToNext();
      else if (e.deltaY < 0) ctx()?.changeWorkspaceToPrevious();
    }, { passive: false });

    const dispose = createRoot((dispose) => {
      createEffect(() => {
        const list = enabled() ? spaces() : [];
        root.hidden = list.length === 0;
        const current = list.find((s) => s.selected);
        name.textContent = current?.name ?? "";
        name.title = list.length > 1
          ? `${current?.name ?? ""}: click for the next space`
          : current?.name ?? "";
        dots.replaceChildren(
          ...list.map((s) => {
            const dot = document.createElement("button");
            dot.className = "hune-spaces-dot";
            dot.title = s.name;
            dot.setAttribute("aria-label", s.name);
            if (s.selected) dot.setAttribute("aria-current", "true");
            dot.addEventListener("click", () => {
              const service = ctx();
              if (service?.isWorkspaceID(s.id)) service.changeWorkspace(s.id);
            });
            return dot;
          }),
        );
      });
      return dispose;
    });

    onCleanup(() => {
      dispose();
      root.remove();
    });
  }
}
