// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import { pausesOnSpaceLeave } from "../../../../../hune/chrome/actors/HuneMediaCore.mjs";
import { pausesSpaceTab } from "../policy.ts";
import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

function testElements(): void {
  const video = {
    localName: "video",
    paused: false,
    ended: false,
    videoWidth: 640,
  };
  assert(pausesOnSpaceLeave(video), "a playing video pauses");
  assertEquals(pausesOnSpaceLeave({ ...video, paused: true }), false, "paused");
  assertEquals(pausesOnSpaceLeave({ ...video, ended: true }), false, "ended");
  assertEquals(
    pausesOnSpaceLeave({ ...video, localName: "audio", videoWidth: 0 }),
    false,
    "music (<audio>) keeps playing",
  );
  assertEquals(
    pausesOnSpaceLeave({ ...video, videoWidth: 0 }),
    false,
    "a <video> with sound and no picture keeps playing",
  );
  assertEquals(pausesOnSpaceLeave(null), false, "nothing");
}

function testTabs(): void {
  const tab = { enabled: true, inLeftSpace: true, pictureInPicture: false };
  assert(pausesSpaceTab(tab), "a tab of the space left pauses its videos");
  assertEquals(
    pausesSpaceTab({ ...tab, enabled: false }),
    false,
    "the setting off keeps them playing",
  );
  assertEquals(
    pausesSpaceTab({ ...tab, inLeftSpace: false }),
    false,
    "tabs of other spaces are not touched",
  );
  assertEquals(
    pausesSpaceTab({ ...tab, pictureInPicture: true }),
    false,
    "picture-in-picture keeps playing",
  );
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "media elements that pause", fn: testElements },
    { name: "tabs that pause", fn: testTabs },
  ];
  await runTests("huneMedia.test.ts", tests);
}
