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

Deno.test("hune-pages: hune:// to about:", hunePages);
Deno.test("hune-theme: day groups, modes, locale", huneTheme);
