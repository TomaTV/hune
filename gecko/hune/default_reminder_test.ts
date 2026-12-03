// SPDX-License-Identifier: MPL-2.0
//
// Tests of the default browser reminder's decision
// (hune/chrome/modules/HuneDefaultReminder.sys.mjs, the very file Hune loads).
//
//   deno test -A hune/default_reminder_test.ts

import { assertEquals } from "@std/assert";
import {
  decide,
  REMIND_ON_LAUNCH,
  textFor,
} from "./chrome/modules/HuneDefaultReminder.sys.mjs";

const base = {
  enabled: true,
  launches: REMIND_ON_LAUNCH,
  done: false,
  hasWindow: true,
  isDefault: () => false,
  canMakeDefault: () => true,
};

Deno.test("shown on the 3rd launch only", () => {
  const shown = [1, 2, 3, 4, 5, 10].map((launches) =>
    decide({ ...base, launches }).show
  );
  assertEquals(shown, [false, false, true, false, false, false]);
});

Deno.test("shown once: done is stored as soon as it shows", () => {
  assertEquals(decide(base), { show: true, done: true });
  assertEquals(decide({ ...base, done: true }).show, false);
});

Deno.test("the pref turns it off, and nothing is stored", () => {
  assertEquals(decide({ ...base, enabled: false }), {
    show: false,
    done: false,
  });
});

Deno.test("already the default: never shown, done for good", () => {
  assertEquals(decide({ ...base, isDefault: () => true }), {
    show: false,
    done: true,
  });
});

Deno.test("a copy that cannot be made default waits without using up the reminder", () => {
  assertEquals(decide({ ...base, canMakeDefault: () => false }), {
    show: false,
    done: false,
  });
});

Deno.test("the default check only runs on the 3rd launch", () => {
  let calls = 0;
  const isDefault = () => {
    calls++;
    return false;
  };
  decide({ ...base, launches: 2, isDefault });
  decide({ ...base, launches: 4, isDefault });
  decide({ ...base, done: true, isDefault });
  assertEquals(calls, 0);
});

Deno.test("texts: English and French written, other languages present, unknown falls back", () => {
  assertEquals(textFor("fr-FR")[1], "Choisir par défaut");
  assertEquals(textFor("en-US")[2], "Not now");
  for (
    const l of ["es", "de", "it", "pt", "ru", "zh", "ja", "ko", "hi", "ar"]
  ) {
    assertEquals(textFor(l).length, 3);
    assertEquals(textFor(l).every((s: string) => s.length > 0), true);
  }
  assertEquals(textFor("nl"), textFor("en"));
  assertEquals(textFor("constructor"), textFor("en"));
});

Deno.test("no normal window (none yet, or only private ones): not shown, not used up", () => {
  assertEquals(decide({ ...base, hasWindow: false }), {
    show: false,
    done: false,
  });
  assertEquals(decide({ ...base, hasWindow: false, isDefault: () => true }), {
    show: false,
    done: false,
  });
});
