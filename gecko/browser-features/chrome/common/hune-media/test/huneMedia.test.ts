// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { pausesOnLeave } from "../../../../../hune/chrome/actors/HuneMediaCore.mjs";
import { pausesTab } from "../policy.ts";
import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testElements(): void {
  const playing = { paused: false, ended: false, muted: false, volume: 1 };
  assert(pausesOnLeave(playing), "playing with sound: paused");
  assertEquals(pausesOnLeave({ ...playing, paused: true }), false, "paused");
  assertEquals(pausesOnLeave({ ...playing, ended: true }), false, "ended");
  assertEquals(
    pausesOnLeave({ ...playing, muted: true }),
    false,
    "a muted loop (a site's decoration) keeps playing",
  );
  assertEquals(pausesOnLeave({ ...playing, volume: 0 }), false, "volume 0");
  assertEquals(pausesOnLeave(null), false, "nothing");
}

function testTabs(): void {
  const left = {
    keepPlaying: false,
    pictureInPicture: false,
    stillShown: false,
    gone: false,
  };
  assert(pausesTab(left), "a tab left behind pauses");
  assertEquals(
    pausesTab({ ...left, keepPlaying: true }),
    false,
    "the setting keeps it playing",
  );
  assertEquals(
    pausesTab({ ...left, pictureInPicture: true }),
    false,
    "picture-in-picture keeps playing",
  );
  assertEquals(
    pausesTab({ ...left, stillShown: true }),
    false,
    "a split view pane still on screen keeps playing",
  );
  assertEquals(pausesTab({ ...left, gone: true }), false, "closed tab");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "media elements that pause", fn: testElements },
    { name: "tabs that pause", fn: testTabs },
  ];
  await runTests("huneMedia.test.ts", tests);
}
