/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Space snapshots: the addresses and titles of a space's tabs at a moment,
// kept in the profile (pref hune.spaces.snapshots) to open again later.
// Addresses only: no cookies, no page state.

export const SNAPSHOTS_PREF = "hune.spaces.snapshots";
/** Snapshots kept per space; the oldest goes first. */
export const SNAPSHOTS_MAX = 5;

export interface SnapshotTab {
  url: string;
  title: string;
}

export interface Snapshot {
  /** Milliseconds since the epoch. */
  at: number;
  tabs: SnapshotTab[];
}

/** Space id -> its snapshots, newest first. */
export type SnapshotStore = Record<string, Snapshot[]>;

/** Reads the pref's JSON, dropping anything malformed. */
export function parseStore(raw: string): SnapshotStore {
  let data: unknown;
  try {
    data = JSON.parse(raw || "{}");
  } catch {
    return {};
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const store: SnapshotStore = {};
  for (const [id, list] of Object.entries(data as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const snaps = list.flatMap((s): Snapshot[] => {
      if (!s || typeof s !== "object") return [];
      const { at, tabs } = s as { at?: unknown; tabs?: unknown };
      if (typeof at !== "number" || !Array.isArray(tabs)) return [];
      const clean = tabs.flatMap((t): SnapshotTab[] => {
        const { url, title } = (t ?? {}) as { url?: unknown; title?: unknown };
        return typeof url === "string" && isRestorable(url)
          ? [{ url, title: typeof title === "string" ? title : url }]
          : [];
      });
      return clean.length ? [{ at, tabs: clean }] : [];
    });
    if (snaps.length) store[id] = snaps.slice(0, SNAPSHOTS_MAX);
  }
  return store;
}

/** Addresses worth keeping in a snapshot (not blank or internal pages). */
export function isRestorable(url: string): boolean {
  return /^(https?|file):/i.test(url);
}

/** The store with a new snapshot first for that space, at most `max`. */
export function addSnapshot(
  store: SnapshotStore,
  spaceId: string,
  snap: Snapshot,
  max = SNAPSHOTS_MAX,
): SnapshotStore {
  const tabs = snap.tabs.filter((t) => isRestorable(t.url));
  if (!tabs.length) return store;
  const list = [{ at: snap.at, tabs }, ...(store[spaceId] ?? [])].slice(0, max);
  return { ...store, [spaceId]: list };
}
