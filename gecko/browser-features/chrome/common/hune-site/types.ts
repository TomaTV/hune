/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const SECTION_ID = "hune-site-section";
export const READER_SHEET = "chrome://hune/content/reader.css";
/** Firefox's site panel (the shield in the address field). */
export const TRUST_PANEL_ID = "trustpanel-popup";

export interface Permission {
  id: string;
  state: number;
  scope: number;
}

export interface PermissionRow {
  id: string;
  label: string;
  /** False for a permission set by an enterprise policy. */
  removable: boolean;
}

/**
 * The rows of the permissions list: only permissions with a name, by name,
 * each once.
 */
export function permissionRows(
  list: Permission[],
  labelOf: (id: string) => string | null,
  policyScope: number,
): PermissionRow[] {
  const seen = new Set<string>();
  const rows: PermissionRow[] = [];
  for (const p of list) {
    const label = labelOf(p.id);
    if (!label || seen.has(p.id)) continue;
    seen.add(p.id);
    rows.push({ id: p.id, label, removable: p.scope !== policyScope });
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}
