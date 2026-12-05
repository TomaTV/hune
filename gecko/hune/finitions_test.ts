// SPDX-License-Identifier: MPL-2.0
//
// Visual finishing pass (finitions-visuelles): what the sources promise for
// the space dots, the space shortcut, the layout motion and the bookmarks bar.
// The behaviour itself is exercised on the CI's visual run (hune/visual.ts).
//
//   deno test -A hune/finitions_test.ts

import * as path from "@std/path";

const root = path.fromFileUrl(new URL("../", import.meta.url));
const read = (p: string) =>
  Deno.readTextFileSync(path.join(root, p)).replaceAll("\r\n", "\n");

// hune.css only imports its area files (redesign T0): read them in order.
const css = [
  ...read("hune/chrome/theme/hune.css").matchAll(
    /@import url\("([^"]+)"\);/g,
  ),
].map((m) => read(`hune/chrome/theme/${m[1]}`)).join("\n");
const theme = "browser-features/chrome/common/hune-theme/";
const index = read(theme + "index.ts");
const spaces = read("browser-features/chrome/common/hune-spaces/index.ts");

function assert(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

Deno.test("CA-02 : a space dot switches to its space, with a hit area to match", () => {
  assert(
    /dot\.addEventListener\("click",[\s\S]*?service\.changeWorkspace\(s\.id\)/
      .test(spaces),
    "the dot's click calls changeWorkspace(s.id)",
  );
  assert(
    /\.hune-spaces-dot::after\s*\{[^}]*inset:\s*-8px/.test(css),
    "the dot's click area is larger than 6px",
  );
});

Deno.test("CA-02 : Ctrl+Alt+Right/Left switch space, not Ctrl+digit", () => {
  const sc = read(theme + "shortcuts.ts");
  assert(sc.includes('"hune-key-space-next"'), "next key");
  assert(sc.includes('"hune-key-space-prev"'), "previous key");
  assert(!/VK_RIGHT[^}]*modifiers:\s*"accel"\s*[},]/.test(sc), "Ctrl alone");
  assert(
    /"hune-key-space-next":[\s\S]*?changeWorkspaceToNext/.test(index),
    "next runs changeWorkspaceToNext",
  );
  assert(
    /"hune-key-space-prev":[\s\S]*?changeWorkspaceToPrevious/.test(index),
    "previous runs changeWorkspaceToPrevious",
  );
  const settings = read("hune/chrome/pages/settings.js");
  assert(settings.includes('"Ctrl+Alt+Right", "Next space"'), "listed: next");
  assert(
    settings.includes('"Ctrl+Alt+Left", "Previous space"'),
    "listed: previous",
  );
});

Deno.test("CA-03 : the layout motion is one cross-fade, its length a pref", () => {
  const prefs = read("hune/prefs/hune.js");
  assert(
    /^pref\("hune\.ui\.animation\.duration", 220\);$/m.test(prefs),
    "pref with a default",
  );
  assert(index.includes("startViewTransition(change)"), "one transition");
  assert(index.includes("ANIMATION_PREF"), "the pref is read");
  assert(
    /:root\[hune-layout-switching\]::view-transition-old\(root\)[\s\S]*?animation-duration:\s*var\(--hune-anim\)/
      .test(css),
    "the cross-fade takes the pref's length",
  );
  assert(
    /:root\[hune-layout-switching\] :is\(#sidebar-container, #navigator-toolbox\)\s*\{\s*transition:\s*none/
      .test(css),
    "no slide on top of the cross-fade",
  );
  assert(!/transition:[^;]*\.28s/.test(css), "no fixed 0.28s slide left");
});

Deno.test("CA-01 : logos come from the engines and the installed browsers, not letters", () => {
  const imp = read("hune/chrome/pages/import.js");
  assert(!imp.includes("source.name.slice(0, 1)"), "no letter avatar left");
  assert(imp.includes("moz-icon://"), "icon read from the installed program");
  for (const page of ["settings", "welcome"]) {
    assert(
      read(`hune/chrome/pages/${page}.js`).includes("engine.getIconURL"),
      `${page}: engine icons`,
    );
    assert(
      !read(`hune/chrome/pages/${page}.js`).includes("b.prepend(img)"),
      `${page}: the engine name stays the first child (qa.ts reads it)`,
    );
    assert(
      /img-src[^;]*moz-icon:/.test(read(`hune/chrome/pages/${page}.html`)),
      `${page}: the page may show moz-icon images`,
    );
  }
});

Deno.test("CA-01 : an empty bookmarks bar shows nothing; icons are 16px", () => {
  assert(
    /#personal-toolbar-empty\s*\{\s*display:\s*none/.test(css),
    "the hint is hidden",
  );
  assert(
    /bookmark-item > \.toolbarbutton-icon\s*\{[^}]*width:\s*16px/.test(css),
    "icons at 16px",
  );
});
