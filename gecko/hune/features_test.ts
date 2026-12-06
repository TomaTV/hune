// SPDX-License-Identifier: MPL-2.0
//
// Runs the pure-logic tests of Hune's chrome features under Deno (G13).
// The same files also run in the browser through Floorp's colocated test
// runner; none of these tests needs a browser global.
//
//   deno test -A --unstable-sloppy-imports hune/

/// <reference path="../libs/@types/gecko/index.d.ts" />

import { runAllTests as hunePages } from "../browser-features/chrome/common/hune-pages/test/hunePages.test.ts";
import { runAllTests as huneTheme } from "../browser-features/chrome/common/hune-theme/test/huneTheme.test.ts";
import { runAllTests as huneTabs } from "../browser-features/chrome/common/hune-tabs/test/huneTabs.test.ts";
import { runAllTests as huneMenus } from "../browser-features/chrome/common/hune-menus/test/huneMenus.test.ts";
import { runAllTests as huneSpaces } from "../browser-features/chrome/common/hune-spaces/test/huneSpaces.test.ts";
import { runAllTests as huneSplit } from "../browser-features/chrome/common/hune-split/test/huneSplit.test.ts";
import { runAllTests as hunePrivacy } from "../browser-features/chrome/common/hune-privacy/test/hunePrivacy.test.ts";
import { runAllTests as huneLauncher } from "../browser-features/chrome/common/hune-launcher/test/huneLauncher.test.ts";
import { runAllTests as huneSpacesLooks } from "../browser-features/chrome/common/hune-spaces/test/huneSpacesLooks.test.ts";
import { runAllTests as huneSite } from "../browser-features/chrome/common/hune-site/test/huneSite.test.ts";
import { runAllTests as huneCopy } from "../browser-features/chrome/common/hune-copy/test/huneCopy.test.ts";
import { runAllTests as huneZoom } from "../browser-features/chrome/common/hune-zoom/test/huneZoom.test.ts";
import { runAllTests as huneMedia } from "../browser-features/chrome/common/hune-media/test/huneMedia.test.ts";
import { runAllTests as huneSpaceTheme } from "../browser-features/chrome/common/hune-space-theme/test/huneSpaceTheme.test.ts";

Deno.test("hune-pages: hune:// to about:", hunePages);
Deno.test("hune-theme: day groups, modes, locale", huneTheme);
Deno.test("hune-launcher: Ctrl+T, untouched tab", huneLauncher);
Deno.test("hune-tabs: folders that sleep", huneTabs);
Deno.test("hune-split: panes left after one leaves", huneSplit);
Deno.test("hune-menus: hidden menu items", huneMenus);
Deno.test("hune-spaces: snapshots", huneSpaces);
Deno.test("hune-privacy: site to forget", hunePrivacy);
Deno.test("hune-zoom: levels, point kept under the pointer", huneZoom);
Deno.test("hune-copy: copyable, cleaner link", huneCopy);
Deno.test("hune-media: videos paused when a space is left", huneMedia);
Deno.test("hune-spaces: looks (icon, colour, purpose)", huneSpacesLooks);
Deno.test("hune-site: permission rows", huneSite);
Deno.test("hune-space-theme: presets, contrast, variables", huneSpaceTheme);
