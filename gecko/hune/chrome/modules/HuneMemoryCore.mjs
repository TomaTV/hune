// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck: plain JavaScript shared with the memory page; tested by hune/memory_test.ts
//
// The parts of Hune's memory page (hune/chrome/pages/memory.js) that need no
// browser: reading the spaces (read only, from the prefs the workspaces and
// hune-spaces features write), sharing a process's memory between its tabs,
// and building what the page draws, tabs grouped by space.

export const SPACES_STORE_PREF = "hune.workspaces.v4.store";
export const SPACES_LOOKS_PREF = "hune.spaces.looks";

/** The colour keys of hune-spaces/looks.ts, as the space bar paints them. */
export const SPACE_COLORS = {
  dusk: "#E0763A",
  rose: "#D2697D",
  ochre: "#C8962C",
  sage: "#6F9A6B",
  teal: "#2F9A92",
  sky: "#4C8CC4",
  violet: "#8C7BD6",
  ink: "#7A6A58",
};

function readJson(text) {
  try {
    const v = JSON.parse(text || "{}");
    return v && typeof v === "object" ? v : {};
  } catch (_) {
    return {};
  }
}

/** The spaces in their order: [{ id, name, color }]; none if there are none. */
export function readSpaces(prefs) {
  const store = readJson(prefs.getStringPref(SPACES_STORE_PREF, "{}"));
  const looks = readJson(prefs.getStringPref(SPACES_LOOKS_PREF, "{}"));
  const data = new Map(Array.isArray(store.data) ? store.data : []);
  const order = Array.isArray(store.order) ? store.order : [];
  const spaces = [];
  for (const id of order) {
    const space = data.get(id);
    if (!space || typeof space.name !== "string") continue;
    const key = looks[id]?.color;
    spaces.push({
      id,
      name: space.name,
      color: Object.hasOwn(SPACE_COLORS, key) ? SPACE_COLORS[key] : null,
    });
  }
  return {
    spaces,
    defaultId: typeof store.defaultID === "string" ? store.defaultID : "",
  };
}

/**
 * The memory of each tab: its process's memory divided by the tabs that
 * process holds (one process per site). tabs: [{ pid }] (pid null for a
 * sleeping or built-in tab); procs: Map pid -> bytes.
 */
export function shareMemory(tabs, procs) {
  const held = new Map();
  for (const t of tabs) {
    if (t.pid != null && procs.has(t.pid)) {
      held.set(t.pid, (held.get(t.pid) ?? 0) + 1);
    }
  }
  return tabs.map((t) =>
    t.pid != null && procs.has(t.pid) ? procs.get(t.pid) / held.get(t.pid) : 0
  );
}

/**
 * What the page draws. tabs: [{ spaceId, asleep, memory, ...}]; total: all
 * Hune processes, in bytes. A tab with no known space belongs to the
 * default one (or the first); with no space at all there is one nameless
 * group. Awake tabs come first, the heaviest first.
 */
export function buildReport({ total, tabs, spaces, defaultId }) {
  const groups = spaces.length
    ? spaces.map((s) => ({ ...s, tabs: [] }))
    : [{ id: "", name: "", color: null, tabs: [] }];
  const byId = new Map(groups.map((g) => [g.id, g]));
  const fallback = byId.get(defaultId) ?? groups[0];
  for (const tab of tabs) (byId.get(tab.spaceId) ?? fallback).tabs.push(tab);
  for (const g of groups) {
    g.tabs.sort((a, b) => (a.asleep - b.asleep) || (b.memory - a.memory));
    g.memory = g.tabs.reduce((n, t) => n + t.memory, 0);
    g.awake = g.tabs.filter((t) => !t.asleep).length;
  }
  const tabsMemory = groups.reduce((n, g) => n + g.memory, 0);
  return {
    total,
    groups,
    tabCount: tabs.length,
    // The interface, the extensions and whatever no tab owns.
    other: Math.max(0, total - tabsMemory),
  };
}
