// SPDX-License-Identifier: MPL-2.0

// Hune: Floorp features Hune does not use are left out of the bundle (they
// ran at startup for nothing, or did what Hune does another way). Their
// folders stay, because kept features import modules from some of them.
// See hune/TOUCHED.md.
export function getFeaturesCommonEntries() {
  return import.meta.glob([
    "./*/index.ts",
    "!./addons/index.ts",
    "!./browser-share-mode/index.ts",
    "!./browser-tab-color/index.ts",
    "!./external-browser/index.ts",
    "!./firefox-sidebar/index.ts",
    "!./flex-order/index.ts",
    "!./hub-panel-menu/index.ts",
    "!./mouse-gesture/index.ts",
    "!./panel-sidebar/index.ts",
    "!./private-container/index.ts",
    "!./profile-manager/index.ts",
    "!./pwa/index.ts",
    "!./qr-code-generator/index.ts",
    "!./reboot-panel-menu/index.ts",
    "!./reverse-sidebar-position/index.ts",
    "!./statusbar/index.ts",
    "!./tab/index.ts",
    "!./tab-inline-edit/index.ts",
    "!./tab-refresh/index.ts",
    "!./tab-stacks/index.ts",
    "!./tab-strip-wheel-guard/index.ts",
    "!./tabbar/index.ts",
    "!./ui-custom/index.ts",
    "!./undo-closed-tab/index.ts",
    "!./window-drag/index.ts",
    "!./zen-mode/index.ts",
  ]);
}
